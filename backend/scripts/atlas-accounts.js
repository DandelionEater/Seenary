require('../env');
const { parseArgs } = require('node:util');
const { connectStaging, reportError } = require('../atlas/connection');
const { createRecoveryService } = require('../atlas/recovery');
const { setupAccounts, collections, createAccountService } = require('../atlas/accounts');
const { importAccounts, readSqliteAccounts } = require('../atlas/importAccounts');
const { createStagingServer } = require('../atlas/stagingServer');
const { markAtlasStartup, timeAtlasStartup } = require('./atlas-startup-timing');

async function prepareServingSchemas(db) {
  // These setup functions change separate collections. Let in-flight work settle
  // before the caller closes the shared MongoDB connection on a failure.
  return timeAtlasStartup('schema-setup', async () => {
    const results = await Promise.allSettled([
      timeAtlasStartup('accounts-schema', () => setupAccounts(db)),
      timeAtlasStartup('providers-schema', () => require('../atlas/providerSchema').setupProviders(db)),
      timeAtlasStartup('analytics-schema', () => require('../atlas/analytics').setupAnalytics(db)),
      timeAtlasStartup('media-schema', () => require('../atlas/media').setupMedia(db)),
      timeAtlasStartup('library-schema', () => require('../atlas/librarySchema').setupLibrary(db, '', { concurrent: true })),
      timeAtlasStartup('metadata-schema', () => require('../atlas/metadata').setupMetadata(db)),
      timeAtlasStartup('recommendations-schema', () => require('../atlas/sinceYouLiked').setupSinceYouLiked(db)),
    ]);
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    const [accounts, providers, analytics, media, library, metadata, recommendations] = results.map(result => result.value);
    return { accounts, providers, analytics, media, library, metadata, recommendations };
  });
}

async function main() {
  const { values, positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: {
    source: { type: 'string' }, sqlite: { type: 'string' }, apply: { type: 'boolean', default: false },
  } });
  const command = positionals[0];
  if (positionals.length !== 1 || !['setup', 'serve', 'import', 'create'].includes(command)) {
    throw new Error('Use setup, serve, import --sqlite PATH --source NAME [--apply], or create.');
  }
  if (command !== 'import' && Object.keys(values).some((key) => key !== 'apply') || command !== 'import' && values.apply) {
    throw new Error('Import options require the import command.');
  }
  if (command === 'import' && (!values.sqlite || !values.source)) throw new Error('Import requires --sqlite and --source.');
  const rows = command === 'import' ? readSqliteAccounts(values.sqlite) : null;
  const connection = await timeAtlasStartup('mongodb-connect', connectStaging);
  let server;
  try {
    if (command === 'setup') {
      await setupAccounts(connection.db);
      console.log('Staging account/session schemas and indexes are ready.');
    } else if (command === 'import') {
      // Dry run makes no Atlas writes. Run setup explicitly before apply.
      if (values.apply) await setupAccounts(connection.db);
      const report = await importAccounts(collections(connection.db), rows, values.source, values.apply);
      console.log(JSON.stringify(report, null, 2));
      if (report.conflicts.length) process.exitCode = 1;
    } else {
      const schemas = command === 'serve' ? await prepareServingSchemas(connection.db) : null;
      const repo = schemas?.accounts ?? await timeAtlasStartup('accounts-schema', () => setupAccounts(connection.db));
      const service = await timeAtlasStartup('account-service', () => createAccountService(repo));
      Object.assign(service, createRecoveryService(repo, service));
      if (command === 'create') {
        // Credentials are deliberately not accepted as CLI arguments (shell history).
        const password = process.env.ATLAS_ACCOUNT_PASSWORD;
        const username = process.env.ATLAS_ACCOUNT_USERNAME;
        delete process.env.ATLAS_ACCOUNT_PASSWORD;
        const result = await service.register(username, password);
        if (result.token) await service.logout(result.token);
        if (!result.ok) { console.error(result.message); process.exitCode = 1; }
        else console.log(`Staging account created. Seenary ID: ${result.user.id}`);
      } else {
        const { createProviderService } = require('../atlas/providers');
        const { createTokenCipher } = require('../atlas/tokenCipher');
        const { createProviderAdapters } = require('../atlas/providerAdapters');
        const providerRepo = Object.assign(schemas.providers, schemas.analytics);
        const providers = createProviderService({ client: connection.client,
          repo: providerRepo, accounts: service,
          cipher: createTokenCipher(process.env.TOKEN_ENCRYPTION_KEY), adapters: createProviderAdapters() });
        const { createMediaService } = require('../atlas/media');
        const mediaRepo = schemas.media;
        const media = createMediaService(connection.client, mediaRepo);
        const { createLibraryService } = require('../atlas/library');
        const library = createLibraryService({ client: connection.client, repo: schemas.library, accounts: service, media });
        const { createMetadataService } = require('../atlas/metadata');
        const { createAniListMetadataProvider } = require('../atlas/anilistMetadataProvider');
        const { createMalMetadataCache } = require('../atlas/malMetadataCache');
        const queries = schemas.metadata;
        const malCache = createMalMetadataCache({ media, repo: mediaRepo, queries,
          provider: { details: require('../mal').getPublicMediaDetails } });
        const { createMalMappingResolver } = require('../atlas/malMapping');
        const { createMalImportService } = require('../atlas/malImport');
        const malMapping = createMalMappingResolver({ media, queries,
          provider: { lookup: (type, id) => require('../anilist').getMediaByMalIds([id], type) } });
        const malImport = createMalImportService({ media, repo: mediaRepo,
          provider: { collection: (type, username) => type === 'ANIME' ? require('../mal').getUserAnimeList(username) : require('../mal').getUserMangaList(username) } });
        const metadata = createMetadataService({ media, repo: mediaRepo, queries, provider: createAniListMetadataProvider(), malCache, malMapping, malImport });
        const analytics = require('../atlas/analytics').createAnalyticsService({ repo: { ...providerRepo, ...repo }, accounts: service });
        const { createSinceYouLikedService } = require('../atlas/sinceYouLiked');
        const recommendations = createSinceYouLikedService({ repo: schemas.recommendations, accounts: service });
        markAtlasStartup('services-configured');
        server = createStagingServer(service, providers, media, library, metadata, analytics, { recommendations });
        const port = Number(process.env.ATLAS_STAGING_PORT || 3001);
        await timeAtlasStartup('http-listen', () => new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(port, '127.0.0.1', resolve);
        }));
        markAtlasStartup('http-listening', { port: server.address().port });
        console.log(`Atlas account staging API: http://127.0.0.1:${server.address().port}/rpc`);
        await new Promise((resolve) => {
          const stop = () => { process.off('SIGINT', stop); process.off('SIGTERM', stop); server.close(resolve); server.closeIdleConnections(); };
          process.on('SIGINT', stop); process.on('SIGTERM', stop);
        });
      }
    }
  } finally {
    if (server?.listening) server.close();
    await connection.close();
  }
}

if (require.main === module) {
  main().catch((error) => { reportError(error); process.exitCode = 1; });
}

module.exports = main;
