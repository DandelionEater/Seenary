const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const rendererMilestones = new Map([
  ['preload-started', 'renderer'],
  ['preload-ready', 'renderer'],
  ['first-paint', 'renderer'],
  ['first-contentful-paint', 'renderer'],
  ['frontend-entry', 'frontend'],
  ['api-client-installed', 'frontend'],
  ['atlas-adapter-loading', 'frontend'],
  ['atlas-adapter-installed', 'frontend'],
  ['react-render-requested', 'frontend'],
  ['waiting-for-atlas-api', 'session'],
  ['atlas-api-available', 'session'],
  ['session-check-started', 'session'],
  ['session-signed-in', 'session'],
  ['session-signed-out', 'session'],
  ['settings-load-started', 'session'],
  ['settings-load-completed', 'session'],
  ['analytics-consent-load-started', 'session'],
  ['analytics-consent-load-completed', 'session'],
  ['analytics-consent-load-unavailable', 'session'],
  ['session-restore-failed', 'session'],
  ['session-check-finished', 'session'],
  ['library-hydration-started', 'session'],
  ['loading-screen-committed', 'screen'],
  ['sign-in-screen-committed', 'screen'],
  ['home-screen-committed', 'screen'],
  ['library-screen-committed', 'screen'],
  ['recovery-screen-committed', 'screen'],
  ['atlas-review-screen-committed', 'screen'],
]);

function appendLaunchRecord(directory, record) {
  try {
    fs.mkdirSync(directory, { recursive: true });
    const line = JSON.stringify({ schemaVersion: 1, platform: process.platform, ...record });
    fs.appendFileSync(path.join(directory, 'launch-timing.jsonl'), line + '\n');
  } catch (error) {
    console.warn('Seenary could not append launch timing:', error.code);
  }
}

function formatLaunchEvent(origin, event, epochMs, details) {
  return {
    event,
    timestamp: new Date(epochMs).toISOString(),
    elapsedMs: Math.round((epochMs - origin) * 1000) / 1000,
    ...(details && { details }),
  };
}

function createLaunchTiming(app, { hidden, entryElapsedMs, developmentTiming, waitForAtlas }) {
  const origin = developmentTiming?.origin ?? performance.timeOrigin;
  const steps = new Map();
  const rendererEvents = new Set();
  const importedCounts = new Map();
  let finished = false;
  let screen;
  let pageLoaded = false;
  let desktopReady = false;
  let devAtlasReady = !waitForAtlas;
  let removeRendererListener;
  const timeout = setTimeout(() => finish(screenReady() ? 'completed' : 'timed-out'), waitForAtlas ? 60_000 : 30_000);
  timeout.unref();

  function mark(step, event, details, elapsedMs = performance.now()) {
    markAt(step, event, details, performance.timeOrigin + elapsedMs);
  }

  function markAt(step, event, details, epochMs) {
    if (finished) return;
    if (!steps.has(step)) steps.set(step, []);
    steps.get(step).push(formatLaunchEvent(origin, event, epochMs, details));
  }

  function finish(outcome) {
    if (finished) return;
    mark('result', 'capture-finished', { outcome });
    finished = true;
    clearTimeout(timeout);
    app.removeListener('will-quit', onQuit);
    removeRendererListener?.();
    if (!devAtlasReady) return;
    appendLaunchRecord(app.getPath('userData'), {
      startedAt: new Date(origin).toISOString(),
      appVersion: app.getVersion(),
      packaged: app.isPackaged,
      hidden,
      outcome,
      screen: screen ?? null,
      steps: Array.from(steps, ([name, events]) => ({
        name,
        events: events.sort((left, right) => left.elapsedMs - right.elapsedMs),
      })),
    });
  }

  function onQuit() {
    finish('quit-during-launch');
  }

  function screenReady() {
    return screen && pageLoaded && desktopReady &&
      (hidden || rendererEvents.has('first-contentful-paint'));
  }

  function checkComplete() {
    const waitingForConsent = rendererEvents.has('analytics-consent-load-started') &&
      !rendererEvents.has('analytics-consent-load-completed') &&
      !rendererEvents.has('analytics-consent-load-unavailable') &&
      !rendererEvents.has('session-restore-failed');
    if (screenReady() && !waitingForConsent) finish('completed');
  }

  app.once('will-quit', onQuit);
  function mergeDevelopmentTiming(update) {
    if (!update || update.origin !== origin) return;
    for (const [step, events] of Object.entries(update.steps)) {
      const previousCount = importedCounts.get(step) ?? 0;
      for (const { event, epochMs, details } of events.slice(previousCount)) markAt(step, event, details, epochMs);
      importedCounts.set(step, Math.max(previousCount, events.length));
    }
  }
  mergeDevelopmentTiming(developmentTiming);
  mark('process', 'process-started', undefined, 0);
  mark('process', 'desktop-entry', undefined, entryElapsedMs);

  const timing = {
    mark,
    finish,
    completeDevAtlasStartup(update) {
      mergeDevelopmentTiming(update);
      devAtlasReady = true;
    },
    desktopReady() {
      desktopReady = true;
      checkComplete();
    },
    pageLoaded() {
      pageLoaded = true;
      checkComplete();
    },
    observeWindow(win, ipcMain, rendererUrl) {
      const origin = URL.parse(rendererUrl)?.origin;
      const onRendererMark = (event, name, epochMs) => {
        const frame = event.senderFrame;
        if (!origin || event.sender !== win.webContents || !frame ||
            frame !== event.sender.mainFrame || URL.parse(frame.url)?.origin !== origin) return;
        timing.rendererMark(name, epochMs);
      };
      ipcMain.on('launch-timing:mark', onRendererMark);
      removeRendererListener = () => ipcMain.removeListener('launch-timing:mark', onRendererMark);
      win.once('ready-to-show', () => mark('window', 'ready-to-show'));
      win.webContents.once('dom-ready', () => mark('navigation', 'dom-ready'));
      win.webContents.once('did-finish-load', () => {
        mark('navigation', 'document-load-finished');
        timing.pageLoaded();
      });
      win.webContents.once('preload-error', () => mark('renderer', 'preload-error'));
      win.webContents.once('render-process-gone', (_event, { reason }) => {
        mark('renderer', 'renderer-process-gone', { reason });
        finish('renderer-exited');
      });
      win.once('closed', () => finish('window-closed-during-launch'));
    },
    navigationRejected(error) {
      mark('navigation', 'navigation-load-rejected', { code: error.code });
      if (error.code !== 'ERR_ABORTED') finish('navigation-failed');
    },
    rendererMark(event, epochMs) {
      const step = rendererMilestones.get(event);
      if (finished || !step || rendererEvents.has(event) || !Number.isFinite(epochMs)) return;
      const elapsedMs = epochMs - performance.timeOrigin;
      if (elapsedMs < 0 || elapsedMs > performance.now() + 5) return;
      rendererEvents.add(event);
      mark(step, event, undefined, elapsedMs);
      if (step === 'screen' && event !== 'loading-screen-committed' && !screen) {
        screen = event.replace('-screen-committed', '');
      }
      checkComplete();
    },
  };
  return timing;
}

module.exports = { appendLaunchRecord, createLaunchTiming, formatLaunchEvent };
