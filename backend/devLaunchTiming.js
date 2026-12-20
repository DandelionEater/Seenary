const { performance } = require('node:perf_hooks');
const path = require('node:path');
const { appendLaunchRecord, formatLaunchEvent } = require('./launchTiming');
const { version } = require('./package.json');

const DEV_TIMING_ENV = 'SEENARY_DEV_LAUNCH_TIMING';
const devProfile = path.join(__dirname, '.electron-user-data');

function createDevLaunchTiming() {
  return { origin: performance.timeOrigin, steps: {} };
}

function readDevLaunchTiming(value) {
  if (!value) return null;
  try {
    const timing = JSON.parse(value);
    if (Number.isFinite(timing?.origin) && timing.origin > 0 && timing.origin <= Date.now() &&
        timing.steps && typeof timing.steps === 'object' &&
        Object.values(timing.steps).every(events => Array.isArray(events) &&
          events.every(entry => typeof entry?.event === 'string' &&
            Number.isFinite(entry.epochMs) && entry.epochMs >= timing.origin && entry.epochMs <= Date.now() + 100))) {
      return timing;
    }
  } catch {
    // The Electron launch can still be timed independently.
  }
  return null;
}

function markDevLaunch(timing, step, event, details, epochMs = performance.timeOrigin + performance.now()) {
  if (!timing) return;
  const events = timing.steps[step] ??= [];
  events.push({ event, epochMs, details });
}

function finishDevLaunch(timing, outcome) {
  markDevLaunch(timing, 'result', 'capture-finished', { outcome });
  appendLaunchRecord(devProfile, {
    startedAt: new Date(timing.origin).toISOString(),
    appVersion: version,
    packaged: false,
    hidden: false,
    outcome,
    screen: null,
    steps: Object.entries(timing.steps).map(([name, events]) => ({
      name,
      events: events.map(({ event, epochMs, details }) => formatLaunchEvent(timing.origin, event, epochMs, details)),
    })),
  });
}

module.exports = {
  DEV_TIMING_ENV,
  createDevLaunchTiming,
  readDevLaunchTiming,
  markDevLaunch,
  finishDevLaunch,
};
