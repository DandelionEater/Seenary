import { completedProviderProgress, providerProgress, type PullStatus } from '../utils/providerProgress';
import { localStore } from '../localStore';
import { createDetailCache } from '../utils/detailCache';
import type { AnimeMedia, AnimeThemeMusicItem, PersonDetails, SaveListEntryPayload } from '../types/domain';
import { LibraryClient, defaults, fields } from './libraryClient';
import type { Entry, Fields, Media, Reply, State } from './libraryClient';
import { accountLock, browserStorage } from './browserStorage';
import { atlasEndpoint } from './config';
import { clearDiagnosticErrors, recordDiagnosticError } from '../utils/diagnostics';
import type { RecommendationPreferencesReply, CommunityRecommendationReply, RecommendationStateReply } from '../types/sinceYouLiked';

type Api = typeof window.api;
const endpoint = atlasEndpoint;
const storage = browserStorage(endpoint);
const sessionKey = `seenary-atlas-renderer-session:${endpoint}`;
const PENDING_UPLOAD_DELAY_MS = 10_000;
type SessionUser = { id: string; username: string; [key: string]: unknown };
type AccountReply = Omit<Reply, 'user'> & {
  localCredentialsConfirmed?: boolean;
  pendingCode?: boolean; resendAt?: string;
  email?: string | null; pendingEmail?: string | null; configured?: boolean;
  profilePicture?: string | null;
  recentProfilePictures?: string[];
  user?: SessionUser;
  authorizationUrl?: string;
  pollToken?: string;
  pending?: boolean;
  account?: { provider: 'anilist' | 'mal'; providerUserId: string; username: string; updatedAt: string; lastImportAt?: string | null; needsReauthorization?: boolean } | null;
  settings?: { autoSyncEnabled: boolean; analyticsConsentDecided?: boolean; analyticsEnabled?: boolean };
  requestedAt?: string;
  alreadyQueued?: boolean;
  cancelled?: boolean;
  isFirstSync?: boolean;
  sync?: {
    running: boolean;
    requestedAt: string | null;
    lastSuccessAt: string | null;
    lastOutcome: string | null;
    lastErrorCode?: string | null;
    lastErrorStatus?: number | null;
    lastErrorPhase?: string | null;
    nextAttemptAt?: string | null;
    attempts?: number;
    counts: { applied?: number; skipped?: number; review?: number } | null;
    progress?: PullStatus['progress'];
  } | null;
};
type ImportItem = SaveListEntryPayload & { animeId: number; mangaId?: number; mediaType?: 'ANIME' | 'MANGA'; media?: AnimeMedia; title?: AnimeMedia['title']; isRepeating?: boolean };
type ImportPreview = { ok: boolean; username?: string; message?: string; preview: { totalFound?: number; groups: { status: string; mediaType?: 'ANIME' | 'MANGA'; items: ImportItem[] }[] } };
type RendererSessionUser = { id: number; cloudUserId: string; username: string; [key: string]: unknown };
type ProviderAuthResult = Omit<AccountReply, 'user'> & { user?: SessionUser | RendererSessionUser };
type ProviderLoginResult = ProviderAuthResult & { needsUsername?: boolean; signupToken?: string; providerUsername?: string };

export function installAtlasRenderer(legacy: Api) {
  let user: SessionUser | null = null;
  let preferenceId: number | null = null;
  let refreshNeeded = true;
  let lastLibraryRefresh = 0;
  let libraryRefreshPromise: Promise<State> | null = null;
  let libraryRefreshTimer: number | null = null;
  const seenRevisions = new Map<string, number>();
  const listeners = new Set<(result: AutoSyncCompleteEvent) => void>();
  const progressListeners = new Set<(result: unknown) => void>();
  const savedProgress = new Map<string, Record<string, unknown>>();
  function emitProgress(progress: Record<string, unknown>) {
    const operation = String(progress.operation);
    savedProgress.set(operation, progress);
    progressListeners.forEach(listener => listener(progress));
    if (progress.stage === 'complete' || progress.stage === 'cancelled') window.setTimeout(() => {
      if (savedProgress.get(operation) === progress) savedProgress.delete(operation);
    }, 6000);
  }
  let syncRunning = false;
  let pendingUploadTimer: number | null = null;
  let lastRequest = 0;
  const importPreviews = new Map<string, ImportPreview>();
  const notify = (detail?: { ok: boolean; provider: string; message: string }) => window.dispatchEvent(
    detail
      ? new CustomEvent('seenary:local-library-updated', { detail })
      : new Event('seenary:local-library-updated')
  );
  function cancelPendingUpload() {
    if (pendingUploadTimer === null) return;
    window.clearTimeout(pendingUploadTimer);
    pendingUploadTimer = null;
  }
  function schedulePendingUpload() {
    cancelPendingUpload();
    pendingUploadTimer = window.setTimeout(() => {
      pendingUploadTimer = null;
      void tick();
    }, PENDING_UPLOAD_DELAY_MS);
  }
  async function rpc(method: string, args: unknown[] = [], expectedUserId?: string): Promise<AccountReply> {
    if (window.desktopLaunchTiming?.waitForApi) await window.desktopLaunchTiming.waitForApi();
    const wait = Math.max(0, lastRequest + 650 - Date.now()); lastRequest = Date.now() + wait;
    await new Promise(resolve => setTimeout(resolve, wait));
    let response: Response;
    try { response = await fetch(`${endpoint}/rpc`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Seenary-Version': __APP_VERSION__ },
      body: JSON.stringify({ method, args, ...(expectedUserId ? { expectedUserId } : {}) }), signal: AbortSignal.timeout(['previewAniListImport', 'previewMalImport', 'previewTextImport', 'previewPdfImport'].includes(method) ? 180000 : 30000) });
    } catch (error) { recordDiagnosticError(method, 'TRANSPORT_FAILED'); throw error; }
    const result = await response.json();
    if (!response.ok || result.ok === false) recordDiagnosticError(method, result.code, response.status);
    if (response.status === 409 && result.code === 'ACCOUNT_CHANGED' && expectedUserId && user?.id === expectedUserId) {
      await activate(null);
      window.dispatchEvent(new Event('seenary:session-invalidated'));
    }
    if (method === 'getProviderSyncStatus' && result.sync?.lastOutcome === 'retry') recordDiagnosticError(`pull:${args[0]}`, result.sync.lastErrorCode, result.sync.lastErrorStatus ?? undefined, result.sync.lastErrorPhase);
    if (!response.ok) throw Object.assign(new Error(result.code || result.message || 'Atlas is unavailable.'), { status: response.status });
    return result;
  }
  async function providerAuthorization(provider: 'anilist' | 'mal', mode: 'login' | 'link', signal?: AbortSignal): Promise<ProviderLoginResult> {
    const cancelled = () => ({ ok: false, message: 'Sign-in cancelled.' });
    if (signal?.aborted) return cancelled();
    const isDesktop = Boolean(window.desktopExternal || window.desktopUpdater || window.desktopEnvironment);
    if (isDesktop) {
      const started = await rpc(mode === 'link' ? 'beginProviderLink' : 'beginProviderLogin', [provider, undefined, 'poll'], user?.id);
      if (signal?.aborted) return cancelled();
      if (!started.ok || !started.authorizationUrl || !started.pollToken) {
        return { ok: false, message: started.message || 'Unable to start provider authorization.' };
      }
      if (window.desktopExternal) {
        const opened = await window.desktopExternal.open(started.authorizationUrl);
        if (!opened.ok) return { ok: false, message: 'Unable to open the authorization page in your browser.' };
      } else {
        // Older desktop preloads do not expose desktopExternal. Electron still
        // hands window.open URLs to the system browser and deliberately returns
        // no WindowProxy, so a null result is expected here rather than a
        // popup-blocking failure.
        window.open(started.authorizationUrl, '_blank');
      }
      const deadline = Date.now() + 10 * 60000;
      while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 750));
        if (signal?.aborted) return cancelled();
        const result = await rpc('pollProviderAuthorization', [provider, started.pollToken], user?.id) as ProviderLoginResult & { pending?: boolean };
        if (signal?.aborted) return cancelled();
        if (result.pending) continue;
        if (result.ok && result.user) result.user = await activate(result.user as SessionUser) as RendererSessionUser;
        return result;
      }
      return { ok: false, message: 'Authorization timed out. Start again when you are ready.' };
    }
    const url = new URL(`${endpoint}/auth/${provider}/start`);
    url.searchParams.set('mode', mode);
    const popup = window.open(url.toString(), `seenary-${provider}-${mode}`, 'width=560,height=720,popup=yes');
    if (!popup) return { ok: false, message: 'Allow popups for Seenary, then try again.' };

    return await new Promise((resolve) => {
      let finished = false;
      const finish = async (result: ProviderAuthResult) => {
        if (finished) return;
        finished = true;
        window.clearInterval(closedTimer);
        window.clearTimeout(timeout);
        window.removeEventListener('message', receive);
        signal?.removeEventListener('abort', abort);
        if (result.ok && result.user) result.user = await activate(result.user as SessionUser) as RendererSessionUser;
        resolve(result);
      };
      const abort = () => {
        try { popup.close(); } catch { /* The popup may already be gone. */ }
        void finish(cancelled());
      };
      const receive = (event: MessageEvent) => {
        if (event.origin !== new URL(endpoint).origin || event.source !== popup || event.data?.type !== 'seenary:provider-auth-complete' || event.data?.provider !== provider) return;
        void finish(event.data.result as ProviderAuthResult);
      };
      const closedTimer = window.setInterval(() => {
        if (popup.closed) void finish({ ok: false, message: 'Authorization was cancelled before it finished.' });
      }, 500);
      const timeout = window.setTimeout(() => {
        try { popup.close(); } catch { /* The popup may already be gone. */ }
        void finish({ ok: false, message: 'Authorization timed out. Start again when you are ready.' });
      }, 10 * 60 * 1000);
      window.addEventListener('message', receive);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      popup.focus();
    });
  }
  async function activate(value: SessionUser | null) {
    const accountChanged = value?.id !== user?.id;
    if (accountChanged) {
      cancelPendingUpload();
      openedDetails.clear(); refreshNeeded = true; lastLibraryRefresh = 0; libraryRefreshPromise = null;
      if (libraryRefreshTimer !== null) window.clearTimeout(libraryRefreshTimer);
      libraryRefreshTimer = null; savedProgress.clear(); clearDiagnosticErrors(); seenRevisions.clear(); importPreviews.clear();
    }
    user = value;
    preferenceId = null;
    if (!value) {
      cancelPendingUpload();
      localStorage.removeItem(sessionKey);
      localStorage.removeItem(`seenary-cloud-user:${endpoint}`);
      notify();
      return null;
    }
    localStorage.setItem(sessionKey, JSON.stringify(value));
    localStorage.setItem(`seenary-cloud-user:${endpoint}`, JSON.stringify(value));
    // A local UI/preference alias only. Cloud authorization and storage always use the UUID.
    // Reserve negative IDs so existing positive legacy account data is never opened implicitly.
    preferenceId = await navigator.locks.request('seenary-atlas-preference-aliases', () => {
      const key = 'seenary-atlas-preference-aliases';
      const aliases: Record<string, number> = JSON.parse(localStorage.getItem(key) || '{}');
      const identity = `${endpoint}:${value.id}`;
      if (!aliases[identity]) { aliases[identity] = Math.min(0, ...Object.values(aliases)) - 1; localStorage.setItem(key, JSON.stringify(aliases)); }
      return aliases[identity];
    });
    notify();
    if (accountChanged && user?.id === value.id) void tick();
    return { ...value, id: preferenceId, cloudUserId: value.id };
  }
  async function operate<T>(task: (client: LibraryClient) => Promise<T>): Promise<T> {
    const id = user?.id;
    if (!id) throw new Error('Sign in to your Atlas account.');
    return accountLock(endpoint, id, async () => {
      const result = await task(new LibraryClient(id, storage, rpc));
      if (user?.id !== id) throw new Error('The active account changed.');
      return result;
    });
  }
  function refreshLibrary(refreshMedia = false): Promise<State> {
    if (libraryRefreshPromise) return libraryRefreshPromise;
    const accountId = user?.id;
    const request = operate(async client => {
      await client.refresh({ refreshMedia });
      if (user?.id === accountId) { refreshNeeded = false; lastLibraryRefresh = Date.now(); }
      return client.read();
    });
    libraryRefreshPromise = request;
    void request.finally(() => { if (libraryRefreshPromise === request) libraryRefreshPromise = null; }).catch(() => {});
    return request;
  }
  async function load(refreshMedia = false) {
    const accountId = user?.id;
    if (!accountId) throw new Error('Sign in to your Atlas account.');
    const state = await storage.read(accountId) ?? { entries: {}, media: {}, pending: [], candidates: [] };
    if (user?.id !== accountId) throw new Error('The active account changed.');
    const usable = Boolean(state.cursor) && Object.values(state.entries).every(entry => entry.deleted || Boolean(state.media[entry.mediaId]));
    if (refreshMedia || !usable) return refreshLibrary(refreshMedia);
    if ((refreshNeeded || Date.now() - lastLibraryRefresh > 60000) && libraryRefreshTimer === null && !libraryRefreshPromise) {
      const accountId = user?.id;
      // Defer until parallel anime/manga reads have both returned their snapshot.
      libraryRefreshTimer = window.setTimeout(() => {
        libraryRefreshTimer = null;
        if (user?.id !== accountId) return;
        void refreshLibrary().then(() => { if (user?.id === accountId) notify(); }).catch(() => {
          if (user?.id === accountId) {
            lastLibraryRefresh = Date.now(); refreshNeeded = false;
            recordDiagnosticError('library-refresh', 'LIBRARY_REFRESH_FAILED');
          }
        });
      }, 0);
    }
    return state;
  }
  const numericId = (media: Media) => media.anilistId ?? -(media.malId!);
  const normalizedScore = (score: number | null) =>
    score != null && score > 10 ? Math.round(score) / 10 : score;
  function row(entry: Entry, state: State, pending = state.pending.find(item => item.request.mediaId === entry.mediaId)) {
    const media = state.media[entry.mediaId];
    if (!media) throw new Error('Title identity is not cached yet. Reconnect to finish loading your library.');
    // Shared library cards and the entry editor use anime_id for either media
    // type; manga_id remains the canonical manga field for manga-specific views.
    return { ...media.metadata, anime_id: numericId(media), ...(entry.type === 'MANGA' ? { manga_id: numericId(media) } : {}), seenary_id: entry.mediaId,
      media_type: entry.type, anime_status: entry.type === 'MANGA' ? media.metadata.manga_status ?? media.metadata.anime_status : media.metadata.anime_status,
      status: entry.status, is_favorite: entry.isFavorite, progress: entry.progress, volume_progress: entry.volumeProgress,
      score: normalizedScore(entry.score), notes: entry.notes, started_at: entry.startedAt, completed_at: entry.completedAt,
      active_rewatch_started_at: entry.activeRewatchStartedAt ?? null,
      rewatch_started_at: entry.rewatchStartedAt ?? null, rewatch_completed_at: entry.rewatchCompletedAt ?? null,
      repeat_count: entry.repeatCount, is_rewatching: entry.isRepeating, is_rereading: entry.isRepeating,
      created_at: entry.createdAt ?? null, updated_at: pending?.queuedAt ?? entry.updatedAt ?? null,
      local_updated_at: pending?.queuedAt ?? entry.localUpdatedAt ?? null,
      provider_updated_at: entry.providerUpdatedAt ?? null,
      recommendations: media.metadata.recommendations ?? media.sources?.anilist?.details?.recommendations?.nodes ?? [],
      title_preferred: media.metadata.title_preferred || media.metadata.title_english || media.metadata.title_romaji || `${media.anilistId ? 'AniList' : 'MAL'} #${Math.abs(numericId(media))}`,
      external_ids: { anilist: media.anilistId ?? null, mal: media.malId ?? null },
      cloud_pending: Boolean(pending), cloud_conflict: pending?.error ?? null, cloud_operation_id: pending?.request.operationId ?? null,
      cloud_action: pending?.request.action ?? null, cloud_current: pending?.current };
  }
  function overlay(state: State) {
    const entries = { ...state.entries };
    for (const item of state.pending) {
      const id = item.request.mediaId;
      entries[id] = { ...(entries[id] ?? { ...defaults, mediaId: id, type: state.media[id]?.type ?? 'ANIME', revision: 0 }), ...item.request.patch, deleted: item.request.action === 'delete' };
    }
    return entries;
  }
  async function list(type: Entry['type']) {
    const state = await load();
    return { ok: true, entries: Object.values(overlay(state)).filter(entry => {
      const pending = state.pending.find(item => item.request.mediaId === entry.mediaId);
      return entry.type === type && (!entry.deleted || Boolean(pending?.error));
    }).map(entry => row(entry, state)) };
  }
  async function entry(type: Entry['type'], id: number) {
    const state = await load();
    const media = Object.values(state.media).find(media => media.type === type && numericId(media) === id);
    const found = media && overlay(state)[media._id];
    seenRevisions.set(`${type}:${id}`, found?.revision ?? 0);
    const hasConflict = media && state.pending.some(item => item.request.mediaId === media._id && item.error);
    return { ok: true, entry: found && (!found.deleted || hasConflict) ? row(found, state) : null };
  }
  async function resolveConflict(type: Entry['type'], id: number, choice: 'cloud' | 'device') {
    try {
      return await operate(async client => {
        const state = await client.read();
        const media = Object.values(state.media).find(item => item.type === type && numericId(item) === id);
        if (!media) return { ok: false, message: 'This title could not be found on this device.' };
        const pending = state.pending.find(item => item.request.mediaId === media._id && item.error);
        if (!pending) {
          const found = overlay(state)[media._id];
          return { ok: true, message: 'This title no longer has a cloud conflict.',
            entry: found && !found.deleted ? row(found, state) : null };
        }
        let retryId: string | undefined;
        try {
          retryId = await client.resolve(pending.request.operationId, choice);
        } catch (error) {
          const updated = await client.read();
          return { ok: false, message: error instanceof Error ? error.message : 'Conflict resolution failed.',
            entry: row(overlay(updated)[media._id], updated) };
        }
        if (retryId) {
          try { await client.flush(retryId); } catch { schedulePendingUpload(); }
        }
        seenRevisions.delete(`${type}:${id}`);
        refreshNeeded = true; notify();
        const updated = await client.read(); const found = overlay(updated)[media._id];
        const retry = updated.pending.find(item => item.request.operationId === retryId);
        if (retry?.error) return { ok: false, message: 'Atlas did not accept the edit. Review the versions and try again.',
          entry: row(found, updated) };
        if (retry) return { ok: true, message: 'Your edit is saved on this device and waiting for Atlas.',
          entry: found && !found.deleted ? row(found, updated) : null };
        return { ok: true, message: choice === 'device' ? 'Your edit was applied to the latest cloud version.' : 'The cloud version was kept.',
          entry: found && !found.deleted ? row(found, updated) : null };
      });
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : 'Conflict resolution failed.' }; }
  }
  async function save(type: Entry['type'], id: number, data: Record<string, unknown>, action: 'upsert' | 'delete' = 'upsert') {
    try {
      return await operate(async client => {
        const state = await client.read();
        let media = Object.values(state.media).find(media => media.type === type && numericId(media) === id);
        if (!media) {
          const reply = await rpc('ensureLibraryMedia', [type, id > 0 ? 'anilist' : 'mal', Math.abs(id)], client.userId);
          if (!reply.ok) throw new Error(reply.code || 'Unable to resolve title.');
          media = reply.media as Media;
          state.media[media._id] = media; await storage.write(client.userId, state);
        }
        const pending = state.pending.find(item => item.request.mediaId === media._id);
        if (pending) return { ok: false, message: pending.error
          ? 'Review the earlier Atlas edit before saving this title.'
          : 'An earlier edit is waiting for Atlas. Try again after it syncs.',
          entry: row(overlay(state)[media._id], state) };
        const patch = fields(data as Partial<Fields>);
        if (data.isRewatching !== undefined || data.isRereading !== undefined) patch.isRepeating = Boolean(data.isRewatching ?? data.isRereading);
        if (data.score === '') patch.score = null;
        else if (data.score !== undefined && data.score !== null) patch.score = Number(data.score);
        await client.queue(media._id, patch, action, false, seenRevisions.get(`${type}:${id}`));
        seenRevisions.delete(`${type}:${id}`);
        notify();
        schedulePendingUpload();
        const updated = await client.read();
        return { ok: true, message: 'Saved on this device; queued for Atlas.', entry: row(overlay(updated)[media._id], updated) };
      });
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : 'Save failed.' }; }
  }
  async function syncLibrary(client: LibraryClient, before: State) {
    const state = await client.flush();
    await client.refresh(); refreshNeeded = false; notify();
    if (!state.pending.length) cancelPendingUpload();
    return { ok: true, synced: before.pending.length - state.pending.length, pending: state.pending.length, failed: state.pending.filter(item => item.error).length,
      message: state.pending.length ? 'Some cloud edits need review. Open Cloud saves.' : 'Library saved in Atlas. Provider delivery runs separately.' };
  }
  async function sync() {
    return operate(async client => syncLibrary(client, await client.read()));
  }
  async function clear(type?: Entry['type'], options: { queueProviderDeletion?: boolean } = {}) {
    if (options.queueProviderDeletion === false) return { ok: false, message: 'Atlas lists are shared across devices. Device-only clearing is unavailable; use Cloud saves to review cloud deletions.' };
    try {
      return await operate(async client => {
        const state = await client.read();
        const entries = Object.values(state.entries).filter(item => !item.deleted && (!type || item.type === type));
        if (state.pending.some(item => entries.some(entry => entry.mediaId === item.request.mediaId))) throw new Error('Sync or review pending edits before clearing this list.');
        for (const item of entries) state.pending.push({ request: { operationId: crypto.randomUUID(), mediaId: item.mediaId, expectedRevision: item.revision, action: 'delete' } });
        await storage.write(client.userId, state); notify();
        schedulePendingUpload();
        return { ok: true, removedCount: entries.length, message: 'Deletions queued for Atlas.' };
      });
    } catch (error) { return { ok: false, message: String(error) }; }
  }
  const openedDetails = createDetailCache<AnimeMedia>(async key => {
    const [type, id] = key.split(':');
    return fetchDetails(type as Entry['type'], Number(id));
  });
  async function details(type: Entry['type'], id: number) {
    return openedDetails.get(`${type}:${id}`);
  }
  async function fetchDetails(type: Entry['type'], id: number): Promise<AnimeMedia> {
    if (Number.isSafeInteger(id) && id !== 0) {
      try {
        const result = await rpc('getMediaDetails', [type, id], user?.id) as unknown as AnimeMedia;
        if ((result?.id === id || id < 0 && result?.idMal === -id) && result?.title) {
          // Details and library cards must share the latest public metadata.
          // A local cache failure must not prevent an otherwise valid page loading.
          await cacheMinimal(type, { ...result, id }, true).catch(() => undefined);
          return result;
        }
      } catch { /* The cached canonical title remains usable during provider outages. */ }
    }
    const state = await load();
    const cached = Object.values(state.media).find(media => media.type === type && numericId(media) === id);
    if (!cached) throw new Error('Title details are unavailable. Try again when the metadata service is reachable.');
    const meta = cached.metadata;
    return { ...meta, id, type, title: { userPreferred: meta.title_preferred || meta.title_english || meta.title_romaji || `MAL #${Math.abs(id)}`, english: meta.title_english, romaji: meta.title_romaji, native: meta.title_native },
      coverImage: { large: meta.cover_image_large ?? '' }, bannerImage: meta.banner_image, seasonYear: meta.season_year,
      averageScore: meta.average_score, meanScore: meta.mean_score, isAdult: Boolean(meta.is_adult),
      status: meta.anime_status ?? meta.manga_status, recommendations: { nodes: meta.recommendations ?? cached.sources?.anilist?.details?.recommendations?.nodes ?? [] } } as AnimeMedia;
  }
  async function cacheMinimal(type: Entry['type'], incoming: AnimeMedia, existingOnly = false) {
    return operate(async client => {
      const state = await client.read();
      let media = Object.values(state.media).find(media => media.type === type && numericId(media) === incoming.id);
      if (!media) {
        if (existingOnly) return { ok: true };
        const reply = await rpc('ensureLibraryMedia', [type, incoming.id > 0 ? 'anilist' : 'mal', Math.abs(incoming.id)], client.userId);
        if (!reply.ok) return reply;
        media = reply.media as Media;
      }
      const metadata = { ...media.metadata };
      const values = { title_preferred: incoming.title?.userPreferred, title_english: incoming.title?.english, title_romaji: incoming.title?.romaji, title_native: incoming.title?.native,
        cover_image_large: incoming.coverImage?.large, banner_image: incoming.bannerImage, episodes: incoming.episodes, chapters: incoming.chapters, volumes: incoming.volumes,
        is_adult: incoming.isAdult, duration: incoming.duration, genres: incoming.genres, recommendations: incoming.recommendations?.nodes,
        [type === 'ANIME' ? 'anime_status' : 'manga_status']: incoming.status,
        format: incoming.format, season: incoming.season, season_year: incoming.seasonYear,
        start_date: incoming.startDate, end_date: incoming.endDate,
        average_score: incoming.averageScore, mean_score: incoming.meanScore };
      for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== null) metadata[key] = value;
      if (Object.hasOwn(incoming, 'nextAiringEpisode')) {
        metadata.next_airing_episode = incoming.nextAiringEpisode?.episode ?? null;
        metadata.next_airing_at = incoming.nextAiringEpisode?.airingAt ?? null;
      }
      state.media[media._id] = { ...media, metadata };
      await storage.write(client.userId, state);
      notify();
      return { ok: true };
    });
  }
  async function linkStatus(provider: 'anilist' | 'mal') {
    const result = await rpc('getProviderAccount', [provider], user?.id);
    const link = result.account ?? null;
    return { ok: result.ok, localCredentialsConfirmed: result.localCredentialsConfirmed, linked: Boolean(link), account: link ? {
      ...(provider === 'anilist' ? { anilistUserId: Number(link.providerUserId), anilistUsername: link.username, originalAniListUsername: link.username } : { malUserId: Number(link.providerUserId), malUsername: link.username, originalMalUsername: link.username }),
      lastImportAt: link.lastImportAt ?? null, updatedAt: link.updatedAt, needsReauthorization: link.needsReauthorization } : null,
      message: link?.needsReauthorization ? `Reconnect ${provider === 'anilist' ? 'AniList' : 'MyAnimeList'} to continue syncing.` : undefined };
  }
  async function syncStatus() {
    const result = await rpc('getAccountSettings', [], user?.id);
    const [anilist, mal] = await Promise.all([rpc('getProviderAccount', ['anilist'], user?.id), rpc('getProviderAccount', ['mal'], user?.id)]);
    const lastSuccessfulPulls: Partial<Record<'anilist' | 'mal', string>> = {};
    for (const link of [anilist.account, mal.account]) {
      if (!link) continue;
      try {
        const accountId = user?.id;
        const pull = await rpc('getProviderSyncStatus', [link.provider], accountId);
        if (user?.id === accountId && pull.sync?.lastSuccessAt) {
          lastSuccessfulPulls[link.provider as 'anilist' | 'mal'] = pull.sync.lastSuccessAt;
        }
        if (user?.id !== accountId || watchedProviderPulls.has(`${accountId}:${link.provider}`)) continue;
        const progress = pull.sync && providerProgress(link.provider, pull.sync);
        if (progress && progress.stage !== 'cancelled') emitProgress(progress);
        if (progress?.stage !== 'complete' && (pull.sync?.requestedAt || pull.sync?.running)) {
          const at = pull.sync.requestedAt ? Date.parse(pull.sync.requestedAt) : Date.now();
          if (Number.isFinite(at)) void watchProviderPull(link.provider, at);
        }
      } catch { recordDiagnosticError('sync-status', 'SYNC_STATUS_UNAVAILABLE'); }
    }
    const primary = anilist.account ?? mal.account;
    const labels = [anilist.account && 'AniList', mal.account && 'MyAnimeList'].filter(Boolean);
    const linkedProviders = [anilist.account?.provider, mal.account?.provider].filter(Boolean) as Array<'anilist' | 'mal'>;
    return { ok: result.ok && anilist.ok && mal.ok, linked: Boolean(primary), linkedProviders, provider: primary?.provider ?? null,
      providerLabel: primary?.provider === 'mal' ? 'MyAnimeList' : primary ? 'AniList' : null,
      syncTargetsLabel: labels.join(' and ') || null,
      autoSyncEnabled: result.settings?.autoSyncEnabled ?? false, pendingCount: (await load()).pending.length,
      lastSuccessfulPulls, message: 'Cloud edits are queued separately from provider delivery.' };
  }
  const watchedProviderPulls = new Map<string, symbol>();
  async function watchProviderPull(provider: 'anilist' | 'mal', requestedAt: number) {
    const accountId = user?.id;
    if (!accountId) return;
    const watchKey = `${accountId}:${provider}`;
    if (watchedProviderPulls.has(watchKey)) return;
    const watcher = Symbol();
    watchedProviderPulls.set(watchKey, watcher);
    const isCurrent = () => user?.id === accountId && watchedProviderPulls.get(watchKey) === watcher;
    const operation = provider === 'anilist' ? 'pull-anilist' : 'pull-mal';
    try {
      let pollInterval = 3000;
      while (isCurrent()) {
        await new Promise(resolve => setTimeout(resolve, pollInterval));
        if (!isCurrent()) return;
        const status = await rpc('getProviderSyncStatus', [provider], accountId);
        if (!isCurrent()) return;
        if (!status.ok || !status.sync) {
          emitProgress({ operation, stage: 'failed', label: status.message || 'The update is no longer queued. Try starting it again.' });
          return;
        }
        const complete = completedProviderProgress(provider, status.sync, requestedAt);
        if (complete) {
          refreshNeeded = true;
          const label = provider === 'anilist' ? 'AniList' : 'MyAnimeList';
          emitProgress(complete);
          void load(true).then(() => {
            if (user?.id === accountId) notify({ ok: true, provider: label, message: complete.label });
          }).catch(() => {
            if (user?.id !== accountId) return;
            recordDiagnosticError('library-refresh', 'LIBRARY_REFRESH_FAILED');
            emitProgress({ ...complete, label: `${complete.label} The library on this device could not refresh yet.` });
            notify();
          });
          return;
        }
        const progress = providerProgress(provider, status.sync);
        if (progress) emitProgress(progress);
        const nextAttempt = Date.parse(String(status.sync.nextAttemptAt || ''));
        pollInterval = status.sync.running ? 3000 : Number.isFinite(nextAttempt) ? Math.max(3000, Math.min(30000, nextAttempt - Date.now())) : 5000;
        if (progress?.stage === 'failed' || progress?.stage === 'cancelled') return;
        if (!status.sync.running && !status.sync.requestedAt && !progress) {
          emitProgress({ operation, stage: 'failed', label: 'The update ended before completing. Try starting it again.' });
          return;
        }
      }
    } catch {
      if (isCurrent()) emitProgress({ operation, stage: 'failed', label: 'Could not check the update. Retry when connected.' });
    }
    finally { if (watchedProviderPulls.get(watchKey) === watcher) watchedProviderPulls.delete(watchKey); }
  }
  async function pullProvider(provider: 'anilist' | 'mal') {
    const accountId = user?.id;
    const queued = await rpc('requestProviderSync', [provider], accountId);
    if (user?.id !== accountId) return { ok: false, message: 'The active account changed.' };
    if (!queued.ok) return queued;
    const requestedAt = Date.parse(String(queued.requestedAt));
    if (!Number.isFinite(requestedAt)) return { ok: false, message: 'Could not confirm the queued update. Check sync status before trying again.' };
    if (!queued.alreadyQueued) {
      const progress = providerProgress(provider, { requestedAt: String(queued.requestedAt) });
      if (progress) emitProgress(progress);
    }
    void watchProviderPull(provider, requestedAt);
    const label = provider === 'anilist' ? 'AniList' : 'MyAnimeList';
    return { ok: true, queued: true, message: queued.alreadyQueued
      ? `${label} update is already running in the background.`
      : queued.isFirstSync
        ? `${label} update started in the background. The first reconciliation may take several minutes.`
        : `${label} update started in the background.` };
  }
  async function cancelProviderPull(provider: 'anilist' | 'mal') {
    const accountId = user?.id;
    const result = await rpc('cancelProviderSync', [provider], accountId);
    if (user?.id !== accountId) return { ok: false, message: 'The active account changed.' };
    if (result.ok && result.cancelled) {
      watchedProviderPulls.delete(`${accountId}:${provider}`);
      const progress = providerProgress(provider, { lastOutcome: 'cancelled' });
      if (progress) emitProgress(progress);
      refreshNeeded = true;
      void load(true).then(() => { if (user?.id === accountId) notify(); }).catch(() => {
        if (user?.id === accountId) recordDiagnosticError('library-refresh', 'LIBRARY_REFRESH_FAILED');
      });
    }
    return { ok: result.ok, cancelled: result.cancelled, message: result.message };
  }
  async function previewImport(username: string, provider: 'anilist' | 'mal' = 'anilist') {
    const id = user?.id;
    if (!id) throw new Error('Sign in before importing.');
    const reply = await rpc(provider === 'mal' ? 'previewMalImport' : 'previewAniListImport', [username], id) as unknown as ImportPreview;
    if (user?.id !== id) throw new Error('The active account changed.');
    if (reply.ok) { importPreviews.clear(); importPreviews.set(`${provider}:${username.trim().toLowerCase()}`, reply); }
    return reply;
  }
  async function importProvider(username: string, statuses: string[] = [], keys: string[] = [], options: { signal?: AbortSignal } = {}, provider: 'anilist' | 'mal' = 'anilist') {
    const id = user?.id;
    if (!id) throw new Error('Sign in before importing.');
    if (options.signal?.aborted) return { ok: false, cancelled: true, message: 'Import cancelled.' };
    const preview = importPreviews.get(`${provider}:${username.trim().toLowerCase()}`) ?? await previewImport(username, provider);
    if (options.signal?.aborted) return { ok: false, cancelled: true, message: 'Import cancelled.' };
    if (!preview.ok) return preview;
    if (id !== user?.id) throw new Error('The active account changed.');
    const data: Record<string, Record<string, unknown>> = { entries: {}, mangaEntries: {}, anime: {}, manga: {} };
    let count = 0;
    for (const group of preview.preview.groups) for (const item of group.items) {
      if (statuses.length && !statuses.includes(group.status) || keys.length && !keys.includes(`${item.mediaType}:${item.animeId}`)) continue;
      const isAnime = (item.mediaType ?? group.mediaType ?? 'ANIME') === 'ANIME';
      const providerId = Number(isAnime ? item.animeId : item.mangaId ?? item.animeId);
      const entry: Record<string, unknown> = { [isAnime ? 'anime_id' : 'manga_id']: providerId, status: item.status };
      const mapping = { progress: 'progress', score: 'score', notes: 'notes', startedAt: 'started_at', completedAt: 'completed_at', repeatCount: 'repeat_count', isRepeating: isAnime ? 'is_rewatching' : 'is_rereading', ...(!isAnime ? { volumeProgress: 'volume_progress' } : {}) };
      for (const [field, column] of Object.entries(mapping)) {
        const value = item[field as keyof ImportItem];
        if (value !== undefined) entry[column] = value;
      }
      // Provider imports never clear Seenary favorites.
      const media = item.media;
      const title = media?.title ?? item.title ?? {};
      data[isAnime ? 'entries' : 'mangaEntries'][String(providerId)] = entry;
      data[isAnime ? 'anime' : 'manga'][String(providerId)] = { title_preferred: title.userPreferred, title_english: title.english, title_romaji: title.romaji,
        external_ids: { anilist: provider === 'anilist' ? providerId : media?.id && media.id > 0 ? media.id : null,
          mal: provider === 'mal' ? media?.idMal ?? Math.abs(providerId) : media?.idMal ?? null } };
      count++;
    }
    await operate(async client => {
      if (client.userId !== id) throw new Error('The active account changed.');
      await client.stageImport({ format: 'seenary.local-backup', version: 4, username, data });
    });
    return { ok: true, message: `${count} entries prepared. Open Cloud saves to review and upload them.`, summary: { imported: 0, prepared: count, sourceUsername: username } };
  }
  async function importText(entries: ImportItem[], keys: string[] = [], options: { signal?: AbortSignal } = {}) {
    const id = user?.id;
    if (!id) throw new Error('Sign in before importing.');
    if (options.signal?.aborted) return { ok: false, cancelled: true, message: 'Import cancelled.' };
    const selected = new Set(keys);
    const groups = new Map<string, { status: string; mediaType: 'ANIME' | 'MANGA'; items: ImportItem[] }>();
    for (const item of entries) {
      const type = item.mediaType === 'MANGA' ? 'MANGA' : 'ANIME';
      const providerId = Number(type === 'MANGA' ? item.mangaId ?? item.animeId : item.animeId);
      if (selected.size && !selected.has(`${type}:${providerId}`)) continue;
      const status = item.status ?? 'completed';
      const key = `${type}:${status}`;
      const group: { status: string; mediaType: 'ANIME' | 'MANGA'; items: ImportItem[] } = groups.get(key) ?? { status, mediaType: type, items: [] };
      group.items.push({ ...item, animeId: providerId, mediaType: type, status }); groups.set(key, group);
    }
    const preview: ImportPreview = { ok: true, username: 'Text file', preview: { totalFound: entries.length, groups: [...groups.values()] } };
    importPreviews.set('anilist:text file', preview);
    return importProvider('Text file', [], [], options, 'anilist');
  }
  async function getAnalyticsConsent(accountId: string) {
    try {
      const account = await rpc('getAccountSettings', [], accountId);
      if (user?.id !== accountId || !account.ok) return null;
      return {
        analyticsConsentDecided: account.settings?.analyticsConsentDecided === true,
        shareAnonymousUsageStatistics: account.settings?.analyticsEnabled === true,
      };
    } catch { return null; }
  }

  const handlers: Record<string, (...args: never[]) => unknown> = {};
  // The facade translates the existing renderer contract at one boundary.
  const methods = {
    getSession: async () => {
      try { const reply = await rpc('getSession'); return { ...reply, user: await activate(reply.user as SessionUser ?? null) }; }
      catch (error) {
        if (error instanceof Error && 'status' in error) throw error;
        const cached = JSON.parse(localStorage.getItem(sessionKey) || 'null') as SessionUser | null;
        if (!cached?.id) throw error;
        return { authenticated: true, offline: true, user: await activate(cached) };
      }
    },
    login: async (name: string, password: string) => { const reply = await rpc('login', [name, password]); return { ...reply, message: reply.message || reply.code || '', user: reply.user ? await activate(reply.user as SessionUser) : undefined }; },
    register: async (name: string, password: string) => { const reply = await rpc('register', [name, password]); return { ...reply, message: reply.message || reply.code || '', user: reply.user ? await activate(reply.user as SessionUser) : undefined }; },
    startAniListLogin: (_username?: string, options?: { signal?: AbortSignal }) => providerAuthorization('anilist', 'login', options?.signal),
    completeAniListLogin: async (username: string, signupToken?: string) => {
      if (!signupToken) return providerAuthorization('anilist', 'login');
      const reply = await rpc('completeProviderSignup', ['anilist', signupToken, username]);
      return { ...reply, user: reply.user ? await activate(reply.user as SessionUser) : undefined };
    },
    startMalLogin: (_username?: string, options?: { signal?: AbortSignal }) => providerAuthorization('mal', 'login', options?.signal),
    completeMalLogin: async (username: string, signupToken?: string) => {
      if (!signupToken) return providerAuthorization('mal', 'login');
      const reply = await rpc('completeProviderSignup', ['mal', signupToken, username]);
      return { ...reply, user: reply.user ? await activate(reply.user as SessionUser) : undefined };
    },
    logout: async () => {
      try {
        const reply = await rpc('logout', [], user?.id);
        if (reply.ok) await activate(null);
        return reply;
      } catch (error) {
        // A stale account must not prevent leaving the local signed-in screen.
        // Do not retry without the identity guard: that could log out another account.
        if (!(error instanceof Error) || error.message !== 'ACCOUNT_CHANGED') throw error;
        return { ok: true };
      }
    },
    getMyList: () => list('ANIME'), getMyMangaList: () => list('MANGA'),
    getMyListEntry: (id: number) => entry('ANIME', id), getMyMangaListEntry: (id: number) => entry('MANGA', id),
    saveMyListEntry: (id: number, data: Record<string, unknown>) => save('ANIME', id, data),
    saveMyMangaListEntry: (id: number, data: Record<string, unknown>) => save('MANGA', id, data),
    removeMyListEntry: (id: number) => save('ANIME', id, {}, 'delete'), removeMyMangaListEntry: (id: number) => save('MANGA', id, {}, 'delete'),
    resolveMyListConflict: (id: number, choice: 'cloud' | 'device') => resolveConflict('ANIME', id, choice),
    resolveMyMangaListConflict: (id: number, choice: 'cloud' | 'device') => resolveConflict('MANGA', id, choice),
    clearMyList: (options?: { queueProviderDeletion?: boolean }) => clear('ANIME', options), clearMyMangaList: (options?: { queueProviderDeletion?: boolean }) => clear('MANGA', options), clearAllMediaLists: (options?: { queueProviderDeletion?: boolean }) => clear(undefined, options),
    getMediaPeople: (type: Entry['type'], id: number, kind: 'character' | 'staff', page = 1) => rpc('getMediaPeople', [type, id, kind, page], user?.id),
    getAnimeDetails: (id: number) => details('ANIME', id), getMediaDetails: (type: Entry['type'], id: number) => details(type, id),
    getAnimeFranchiseStartDate: (id: number) => rpc('getAnimeFranchiseStartDate', [id], user?.id),
    searchMedia: (text: string, hideAdultContent = true) => rpc('searchMedia', [text, hideAdultContent], user?.id),
    getDiscoverMedia: (hideAdultContent = true, mediaType?: Entry['type']) => rpc('getDiscoverMedia', [hideAdultContent, mediaType], user?.id),
    getDiscoverTags: (safe = true) => rpc('getDiscoverTags', [safe], user?.id) as unknown as Promise<string[]>,
    getDiscoverGenres: (safe = true) => rpc('getDiscoverGenres', [safe], user?.id) as unknown as Promise<string[]>,
    getDiscoverShelfAnime: (shelfId: string, page = 1, hideAdultContent = true, mediaType = 'ANIME') => rpc('getDiscoverShelfAnime', [shelfId, page, hideAdultContent, mediaType], user?.id),
    getReleaseCalendar: (start: number, end: number, hideAdultContent = true, mediaType = 'ANIME', page?: number) => rpc('getReleaseCalendar', [start, end, hideAdultContent, mediaType, page], user?.id),
    getStudioMedia: (id: number, page = 1, hideAdultContent = true) => rpc('getStudioMedia', [id, page, hideAdultContent], user?.id),
    getArtistMedia: (slug: string, page = 1, hideAdultContent = true) => rpc('getArtistMedia', [slug, page, hideAdultContent], user?.id),
    getAnimeThemeMusic: async (id: number, titles: string[] = []) => await rpc('getAnimeThemeMusic', [id, titles], user?.id) as unknown as AnimeThemeMusicItem[],
    getCharacterDetails: async (id: number) => await rpc('getCharacterDetails', [id], user?.id) as unknown as PersonDetails,
    getStaffDetails: async (id: number) => await rpc('getStaffDetails', [id], user?.id) as unknown as PersonDetails,
    previewAniListImport: (username: string) => previewImport(username),
    previewMalImport: (username: string) => previewImport(username, 'mal'),
    previewTextImport: (text: string, hideAdultContent = true, mediaType = 'ANIME') => rpc('previewTextImport', [text, hideAdultContent, mediaType], user?.id),
    previewPdfImport: (pdfBase64: string, hideAdultContent = true, mediaType = 'ANIME') => rpc('previewPdfImport', [pdfBase64, hideAdultContent, mediaType], user?.id),
    importAniList: importProvider,
    importMal: (username: string, statuses: string[] = [], keys: string[] = [], options: { signal?: AbortSignal } = {}) => importProvider(username, statuses, keys, options, 'mal'),
    importTextList: importText,
    cacheMinimalAnime: (media: AnimeMedia) => cacheMinimal('ANIME', media), cacheMinimalManga: (media: AnimeMedia) => cacheMinimal('MANGA', media),
    getRecommendationPreferences: async (request: Parameters<Api['getRecommendationPreferences']>[0]) => await rpc('getRecommendationPreferences', [request], user?.id) as unknown as RecommendationPreferencesReply,
    getCommunityRecommendations: async (request: Parameters<Api['getCommunityRecommendations']>[0]) => await rpc('getCommunityRecommendations', [request], user?.id) as unknown as CommunityRecommendationReply,
    getSinceYouLikedState: async (request: Parameters<Api['getSinceYouLikedState']>[0]) =>
      await rpc('getSinceYouLikedState', [request], user?.id) as unknown as RecommendationStateReply,
    setSinceYouLikedFeedback: (request: Parameters<Api['setSinceYouLikedFeedback']>[0]) => rpc('setSinceYouLikedFeedback', [request], user?.id),
    setSinceYouLikedHidden: (request: Parameters<Api['setSinceYouLikedHidden']>[0]) => rpc('setSinceYouLikedHidden', [request], user?.id),
    getSettings: async () => {
      const local = await localStore.getSettings(preferenceId ?? 0);
      const consent = user ? await getAnalyticsConsent(user.id) : null;
      return { ...local, ...consent };
    },
    getStartupSettings: () => {
      const accountId = user?.id;
      return {
        local: localStore.getSettings(preferenceId ?? 0),
        analyticsConsent: accountId ? getAnalyticsConsent(accountId) : Promise.resolve(null),
      };
    },
    updateSettings: async (settings: Parameters<Api['updateSettings']>[0]) => {
      if (!preferenceId || !user?.id) throw new Error('Sign in first.');
      if (settings.analyticsConsentDecided === true && typeof settings.shareAnonymousUsageStatistics === 'boolean') {
        const result = await rpc('setAnalyticsConsent', [settings.shareAnonymousUsageStatistics], user.id);
        if (!result.ok) throw new Error('Unable to save the analytics choice.');
      }
      return localStore.updateSettings(preferenceId, settings);
    },
    getSyncStatus: syncStatus,
    setAutoSync: async (enabled: boolean) => { const result = await rpc('setAccountSettings', [{ autoSyncEnabled: enabled }], user?.id); return result.ok ? syncStatus() : result; },
    runSyncNow: sync,
    pullFromAniList: () => pullProvider('anilist'),
    pullFromMal: () => pullProvider('mal'),
    cancelProviderPull,
    onAutoSyncComplete: (callback: (result: AutoSyncCompleteEvent) => void) => { listeners.add(callback); return () => listeners.delete(callback); },
    onSyncProgress: (callback: (result: unknown) => void) => { progressListeners.add(callback); const timer = window.setTimeout(() => { for (const progress of savedProgress.values()) if (progressListeners.has(callback)) callback(progress); }, 0); return () => { window.clearTimeout(timer); progressListeners.delete(callback); }; },
    getSyncActivity: () => rpc('getSyncActivity', [], user?.id),
    excludeSyncEntry: (payload: { id?: string | number }) => rpc('excludeSyncEntry', [payload], user?.id),
    restoreSyncExclusion: (payload: { id?: string | number }) => rpc('restoreSyncExclusion', [payload], user?.id),
    getAniListLinkStatus: () => linkStatus('anilist'), getMalLinkStatus: () => linkStatus('mal'),
    linkAniListAccount: () => providerAuthorization('anilist', 'link'),
    linkMalAccount: () => providerAuthorization('mal', 'link'),
    resolveAniListLinkConflict: async () => ({ ok: false, message: 'Provider accounts cannot be transferred or merged. Sign in to the owning Seenary account.' }),
    resolveMalLinkConflict: async () => ({ ok: false, message: 'Provider accounts cannot be transferred or merged. Sign in to the owning Seenary account.' }),
    getRecoveryEmail: () => rpc('getRecoveryEmail', [], user?.id),
    getProfilePicture: (includeHistory = false) => rpc('getProfilePicture', includeHistory ? [true] : [], user?.id),
    setProfilePicture: (picture: string | null) => rpc('setProfilePicture', [picture], user?.id),
    removeRecentProfilePicture: (picture: string) => rpc('removeRecentProfilePicture', [picture], user?.id),
    setRecoveryEmail: (email: string, password: string) => rpc('setRecoveryEmail', [email, password], user?.id),
    verifyRecoveryEmailCode: (code: string) => rpc('verifyRecoveryEmailCode', [code], user?.id),
    resendRecoveryEmailCode: () => rpc('resendRecoveryEmailCode', [], user?.id),
    verifyRecoveryEmail: (token: string) => rpc('verifyRecoveryEmail', [token]),
    requestPasswordReset: (email: string) => rpc('requestPasswordReset', [email]),
    resetPassword: (token: string, password: string) => rpc('resetPassword', [token, password]),
    changePassword: (currentPassword: string, newPassword: string) => rpc('changePassword', [currentPassword, newPassword], user?.id),
    setPasswordAndUnlink: (provider: 'anilist' | 'mal', password: string) => rpc('unlinkProvider', [provider, password, true], user?.id),
    setLocalPassword: (password: string) => rpc('setLocalPassword', [password], user?.id),
    unlinkAniListAccount: (password: string) => rpc('unlinkProvider', ['anilist', password], user?.id),
    unlinkMalAccount: (password: string) => rpc('unlinkProvider', ['mal', password], user?.id),
    recordEngagement: (payload: Parameters<Api['recordEngagement']>[0]) => rpc('recordEngagement', [payload], user?.id),
    exportAccountData: () => rpc('exportAccountData', [], user?.id),
    deleteAccount: async (username: string, password: string) => {
      const id = user?.id;
      if (!id) return { ok: false, message: 'Sign in before deleting your account.' };
      const result = await rpc('deleteAccount', [username, password], id);
      if (result.ok) {
        await storage.remove?.(id);
        if (preferenceId) {
          await localStore.deleteUserData(preferenceId);
          await window.desktopConfig?.deleteLayoutOrders(preferenceId).catch(() => undefined);
        }
        await activate(null);
      }
      return result;
    },
    exportLocalBackup: async (preferences: Record<string, unknown> = {}) => ({ format: 'seenary.cloud-backup', version: 1, userId: user?.id, exportedAt: new Date().toISOString(), state: await load(),
      data: { ...preferences, settings: await localStore.getSettings(preferenceId ?? 0) } }),
    importLocalBackup: async (backup: unknown) => {
      const candidate = backup as { format?: string; state?: unknown; data?: Record<string, unknown> };
      if (candidate.format === 'seenary.cloud-backup' && !candidate.state) {
        // A preferences-only restore deliberately has no library state.
      } else {
        await operate(client => client.stageImport(backup));
      }
      const data = (backup as { data?: Record<string, unknown> }).data;
      const settings = data?.settings && preferenceId ? await localStore.updateSettings(preferenceId, data.settings as Parameters<Api['updateSettings']>[0]) : undefined;
      return { ok: true, imported: 0, message: 'Backup staged. Open Cloud saves to review entries before uploading.', settings,
        portablePreferences: data?.portablePreferences, desktopPreferences: data?.desktopPreferences };
    },
    repairCachedData: async () => {
      const id = user?.id;
      if (!id) throw new Error('Sign in before repairing cached data.');
      let removedMedia = 0;
      await accountLock(endpoint, id, async () => {
        const client = new LibraryClient(id, storage, rpc);
        const state = await client.read();
        removedMedia = Object.keys(state.media).length;
        state.media = {};
        await storage.write(id, state);
        await client.refresh();
      });
      const desktopResult = window.desktopMaintenance ? await window.desktopMaintenance.repairCaches() : { ok: true, clearedWebCache: false };
      if (!desktopResult.ok) return { ok: false, message: desktopResult.message || 'Seenary could not clear the desktop web cache.', removedDetails: removedMedia, removedMedia };
      openedDetails.clear(); refreshNeeded = true; notify();
      return { ok: true, message: 'Cached title data was rebuilt from Atlas. Your library, pending edits, import review, and settings were preserved.',
        removedDetails: removedMedia, removedMedia, clearedWebCache: desktopResult.clearedWebCache, restartRecommended: true };
    },
    setTutorialDismissed: async (dismissed: boolean) => {
      const reply = await rpc('setTutorialDismissed', [dismissed], user?.id);
      return { ...reply, user: reply.user ? await activate(reply.user) : undefined };
    },
  };
  Object.assign(handlers, methods);
  const publicReads = new Set(['searchMedia', 'getDiscoverMedia', 'getDiscoverShelfAnime', 'getDiscoverGenres', 'getDiscoverTags', 'getReleaseCalendar', 'getStudioMedia', 'getArtistMedia']);
  // Electron contextBridge objects are frozen and expose non-configurable
  // properties. A fresh target lets Atlas override those method names while
  // still delegating explicitly supported native reads to the legacy bridge.
  window.api = new Proxy({} as Api, { get(_target, property) {
    const name = String(property);
    if (handlers[name]) return handlers[name];
    if (publicReads.has(name)) return Reflect.get(legacy, property);
    return async () => { throw new Error(`Unsupported Seenary API method: ${name}`); };
  } });
  async function tick() {
    if (!user) return;
    if (syncRunning) {
      schedulePendingUpload();
      return;
    }
    syncRunning = true;
    try {
      const result = await operate(async client => {
        const before = await client.read();
        if (!before.pending.some(item => !item.error)) return;
        const existingFailures = before.pending.filter(item => item.error).length;
        const result = await syncLibrary(client, before);
        const failed = result.failed - existingFailures;
        if (result.synced > 0 || failed > 0) {
          return { ...result, scope: 'cloud-library' as const, ok: failed === 0, failed };
        }
      });
      if (result) {
        listeners.forEach(listener => listener(result));
      }
    }
    catch { /* Pending requests remain durable; the Cloud saves panel exposes their status. */ }
    finally { syncRunning = false; }
  }
  window.addEventListener('online', () => void tick());
  window.setInterval(() => void tick(), 60000);
  let lastSessionRenewal = -Infinity;
  let renewingSession = false;
  const renewFromInput = (event: Event) => {
    if (!event.isTrusted || document.visibilityState !== 'visible' || !document.hasFocus() || !user) return;
    const now = performance.now();
    if (renewingSession || now - lastSessionRenewal < 60 * 60 * 1000) return;
    lastSessionRenewal = now;
    renewingSession = true;
    void rpc('renewSession', [], user.id).catch(() => {
      // Retry on later input, without creating a background renewal timer.
      lastSessionRenewal = performance.now() - 60 * 60 * 1000 + 60000;
    }).finally(() => { renewingSession = false; });
  };
  for (const event of ['pointerdown', 'keydown', 'wheel']) {
    window.addEventListener(event, renewFromInput, { passive: true });
  }
}
