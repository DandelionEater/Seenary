const { performance } = require('node:perf_hooks');

function markAtlasStartup(event, details, epochMs = performance.timeOrigin + performance.now()) {
  if (!process.connected || !process.send) return;
  process.send({ type: 'atlas-startup-timing', event, details, epochMs }, () => {});
}

async function timeAtlasStartup(phase, operation) {
  markAtlasStartup(`${phase}-started`);
  try {
    const result = await operation();
    markAtlasStartup(`${phase}-finished`);
    return result;
  } catch (error) {
    markAtlasStartup(`${phase}-failed`);
    throw error;
  }
}

module.exports = { markAtlasStartup, timeAtlasStartup };
