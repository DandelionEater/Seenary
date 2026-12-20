const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  DEV_TIMING_ENV, createDevLaunchTiming, markDevLaunch, finishDevLaunch,
} = require('../devLaunchTiming');

const backendDir = path.resolve(__dirname, '..');
const frontendDir = path.resolve(backendDir, '..', 'frontend');
const children = new Map();
let stopping = false;
let shutdownCode = 0;
let shutdownTimeout;
let electronLauncher;
let timingHandedOff = false;
const timing = createDevLaunchTiming();
markDevLaunch(timing, 'dev-command', 'dev-atlas-process-started', undefined, timing.origin);

function portIsOpen(port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const finish = value => { socket.destroy(); resolve(value); };
    socket.setTimeout(500);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function waitForPort(port, label, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (!stopping && Date.now() < deadline) {
    if (await portIsOpen(port)) return;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!stopping) throw new Error(`${label} did not open port ${port} within ${timeoutMs / 1000} seconds.`);
}

function start(label, command, args, cwd, { extraEnv, ipc = false, closeStackOnExit = false } = {}) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: ipc ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit',
    windowsHide: false,
  });
  children.set(child, label);
  child.once('error', error => {
    if (!stopping) stop(1, `${label} failed to start: ${error.message}`);
  });
  child.once('close', (code, signal) => {
    children.delete(child);
    if (stopping) {
      finishShutdown();
    } else if (closeStackOnExit && code === 0 && !signal) {
      stop(0, 'Seenary closed. Stopping the Atlas development stack...');
    } else {
      stop(code || 1, `${label} stopped unexpectedly${signal ? ` (${signal})` : ''}.`);
    }
  });
  return child;
}

function waitForAtlasApi(api, port) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      api.off('message', onMessage);
      reject(new Error(`Atlas API did not open port ${port} within 45 seconds.`));
    }, 45000);
    timeout.unref();

    function onMessage(message) {
      if (message?.type !== 'atlas-startup-timing') return;
      const { event, details, epochMs } = message;
      markDevLaunch(timing, 'atlas-api', event, details, epochMs);
      if (event === 'http-listening') {
        clearTimeout(timeout);
        api.off('message', onMessage);
        if (details.port === port) resolve();
        else reject(new Error(`Atlas API opened port ${details.port}. Expected port ${port}.`));
      }
    }

    api.on('message', onMessage);
  });
}

function stop(code = 0, message = '') {
  if (stopping) return;
  stopping = true;
  shutdownCode = code;
  if (!timingHandedOff) finishDevLaunch(timing, code ? 'dev-stack-startup-failed' : 'dev-stack-stopped');
  if (message) console.error(message);
  for (const child of [...children.keys()].reverse()) {
    if (child === electronLauncher && child.connected) {
      child.send({ type: 'dev-atlas-stop' }, (error) => {
        if (error && !child.killed) child.kill('SIGTERM');
      });
    } else if (!child.killed) child.kill('SIGTERM');
  }
  if (children.size) {
    shutdownTimeout = setTimeout(() => {
      console.error(`Still waiting for these processes to exit: ${Array.from(children.values()).join(', ')}.`);
      process.exit(shutdownCode || 1);
    }, 5000);
  }
  finishShutdown();
}

function finishShutdown() {
  if (children.size) return;
  clearTimeout(shutdownTimeout);
  if (shutdownCode === 0) console.log('Atlas development stack stopped.');
  process.exit(shutdownCode);
}

async function main() {
  markDevLaunch(timing, 'dev-command', 'port-check-started');
  if (await portIsOpen(3001) || await portIsOpen(5173)) {
    throw new Error('Ports 3001 or 5173 are already in use. Stop the old Atlas/Vite terminals, then retry.');
  }
  markDevLaunch(timing, 'dev-command', 'ports-available');

  console.log('Starting the local Atlas API…');
  markDevLaunch(timing, 'atlas-api', 'start-requested');
  const api = start('Atlas API', process.execPath, [path.join(__dirname, 'start-atlas-local.js')], backendDir, { ipc: true });
  api.once('spawn', () => markDevLaunch(timing, 'atlas-api', 'process-spawned'));
  const apiReady = waitForAtlasApi(api, 3001).then(() => {
    if (stopping) return;
    markDevLaunch(timing, 'atlas-api', 'port-ready', { port: 3001 });

    console.log('Starting the Atlas sync worker...');
    markDevLaunch(timing, 'atlas-worker', 'start-requested');
    const worker = start('Atlas sync worker', process.execPath, [path.join(__dirname, 'start-atlas-local.js'), '--worker'], backendDir);
    return new Promise((resolve, reject) => {
      worker.once('spawn', () => {
        markDevLaunch(timing, 'atlas-worker', 'process-spawned');
        resolve();
      });
      worker.once('error', reject);
    });
  });
  apiReady.catch(error => stop(1, error.message));

  console.log('Starting the Atlas frontend…');
  markDevLaunch(timing, 'vite', 'start-requested');
  const vite = start('Vite frontend', process.execPath, [path.join(frontendDir, 'scripts', 'dev-atlas.mjs')], frontendDir);
  vite.once('spawn', () => markDevLaunch(timing, 'vite', 'process-spawned'));
  const viteReady = waitForPort(5173, 'Vite frontend').then(() => {
    if (!stopping) markDevLaunch(timing, 'vite', 'port-ready', { port: 5173 });
  });

  await viteReady;
  if (stopping) return;

  console.log('Opening Seenary in Electron…');
  markDevLaunch(timing, 'electron-launcher', 'start-requested');
  electronLauncher = start('Electron', process.execPath, [path.join(__dirname, 'start-electron.js'), '--atlas'], backendDir, {
    extraEnv: { [DEV_TIMING_ENV]: JSON.stringify(timing) },
    ipc: true,
    closeStackOnExit: true,
  });
  await apiReady;
  if (stopping) return;
  await new Promise((resolve, reject) => {
    electronLauncher.send({ type: 'dev-atlas-ready', timing }, error => error ? reject(error) : resolve());
  });
  if (stopping) return;
  timingHandedOff = true;
  console.log('Seenary Atlas development stack is ready. Press Ctrl+C once to stop everything.');
}

process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
main().catch(error => stop(1, error.message));
