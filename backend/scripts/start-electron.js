const path = require('path');
const fs = require('fs');
const { spawn, spawnSync } = require('child_process');
const electron = require('electron');
const { performance } = require('node:perf_hooks');
const { DEV_TIMING_ENV, readDevLaunchTiming, markDevLaunch, finishDevLaunch } = require('../devLaunchTiming');

const packageRoot = path.resolve(__dirname, '..');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const isUpdatePreview = process.argv.includes('--preview-update');
const isAtlasRenderer = process.argv.includes('--atlas');
const timing = isAtlasRenderer ? readDevLaunchTiming(env[DEV_TIMING_ENV]) : null;
const waitForAtlas = isAtlasRenderer && process.connected;
if (waitForAtlas) env.SEENARY_WAIT_FOR_DEV_ATLAS = '1';
let timingHandedOff = false;
if (timing) {
  markDevLaunch(timing, 'electron-launcher', 'launcher-process-started', undefined, performance.timeOrigin);
  process.once('exit', () => {
    if (!waitForAtlas && !timingHandedOff) finishDevLaunch(timing, 'electron-launcher-failed');
  });
}
if (isUpdatePreview) {
  env.SEENARY_PREVIEW_UPDATE_DIALOG = '1';
  env.SEENARY_USE_BUNDLED_FRONTEND = '1';
}
if (isAtlasRenderer) env.SEENARY_ATLAS_RENDERER = '1';

const userDataDir = path.join(
  packageRoot,
  isUpdatePreview ? '.electron-update-preview' : '.electron-user-data',
);
const logPath = path.join(userDataDir, 'electron-dev.log');
const mainPath = path.join(packageRoot, 'scripts', 'electron-main-wrapper.js');
const nativeModuleProbe = "const Database = require('better-sqlite3'); const db = new Database(':memory:'); db.prepare('SELECT 1').get(); db.close(); process.stdout.write('ok')";
const args = [
  '--disable-crash-reporter',
  '--disable-gpu',
  '--disable-software-rasterizer',
  '--no-sandbox',
  `--user-data-dir=${userDataDir}`,
  mainPath,
];

function probeElectronNativeModules() {
  markDevLaunch(timing, 'electron-launcher', 'native-module-check-started');
  const result = spawnSync(electron, ['-e', nativeModuleProbe], {
    cwd: packageRoot,
    env: {
      ...env,
      ELECTRON_RUN_AS_NODE: '1',
    },
    encoding: 'utf8',
    windowsHide: true,
  });
  markDevLaunch(timing, 'electron-launcher', 'native-module-check-finished', { ok: result.status === 0 });
  return result;
}

function ensureElectronNativeModules() {
  const initialProbe = probeElectronNativeModules();
  if (initialProbe.status === 0) {
    return;
  }

  console.log('Native modules do not match Electron; rebuilding them now...');
  markDevLaunch(timing, 'electron-launcher', 'native-module-rebuild-started');
  const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const rebuild = spawnSync(npmCommand, ['run', 'rebuild:electron'], {
    cwd: packageRoot,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    windowsHide: true,
  });
  markDevLaunch(timing, 'electron-launcher', 'native-module-rebuild-finished', { ok: rebuild.status === 0 });

  if (rebuild.status !== 0 || rebuild.error) {
    console.error(
      rebuild.error?.message ||
        `Electron native-module rebuild failed with status ${rebuild.status ?? 'unknown'}.`,
    );
    process.exit(rebuild.status || 1);
  }

  const rebuiltProbe = probeElectronNativeModules();
  if (rebuiltProbe.status !== 0) {
    process.stderr.write(rebuiltProbe.stderr || 'Electron could not load the rebuilt modules.\n');
    process.exit(rebuiltProbe.status || 1);
  }
}

ensureElectronNativeModules();
fs.mkdirSync(userDataDir, { recursive: true });
const logStream = fs.createWriteStream(logPath, { flags: 'a' });

if (timing) {
  markDevLaunch(timing, 'electron-launcher', 'electron-spawn-requested');
  env[DEV_TIMING_ENV] = JSON.stringify(timing);
}
const child = spawn(electron, args, {
  cwd: packageRoot,
  env,
  stdio: waitForAtlas ? ['inherit', 'inherit', 'pipe', 'ipc'] : ['inherit', 'inherit', 'pipe'],
  windowsHide: false,
});
child.once('spawn', () => { timingHandedOff = true; });

const stopChild = () => {
  if (!child.killed) child.kill('SIGTERM');
};
if (waitForAtlas) {
  process.on('message', (message) => {
    if (message?.type === 'dev-atlas-stop') stopChild();
    if (message?.type === 'dev-atlas-ready' && child.connected) child.send(message, () => {});
  });
  process.once('disconnect', stopChild);
}
process.once('SIGINT', stopChild);
process.once('SIGTERM', stopChild);

child.stderr.pipe(logStream);

child.on('exit', (code, signal) => {
  logStream.end();

  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
