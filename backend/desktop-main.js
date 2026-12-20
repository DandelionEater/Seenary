const { performance } = require('node:perf_hooks');
const desktopEntryElapsedMs = performance.now();
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { createLaunchTiming } = require('./launchTiming');
const { setupBundledFrontend } = require('./bundledFrontend');
const { setupTray } = require('./tray');
const {
  getGamingModeEnabled,
  registerShortcuts,
  registerShortcutIpc,
  setGamingModeEnabled,
} = require('./shortcuts');
const { registerStartupIpc } = require('./startup');
const {
  setupAutoUpdates,
  checkForUpdates,
  isAutoUpdateAvailable,
  stopAutoUpdates,
} = require('./updater');
const { registerSystemLocaleIpc } = require('./systemLocale');
const { registerAppLifecycleIpc } = require('./appLifecycle');
const { registerLayoutConfigIpc } = require('./layoutConfig');
const {
  getDesktopEnvironmentInfo,
  registerDesktopEnvironmentIpc,
} = require('./desktopEnvironment');
const {
  attachWindowState,
  getInitialWindowOptions,
  registerWindowStateIpc,
} = require('./windowState');
const desktopImportsElapsedMs = performance.now();

const APP_URL = process.env.SEENARY_APP_URL || 'https://web.seenary.app';
const APP_USER_MODEL_ID = 'app.seenary.desktop';
const shouldStartHidden =
  process.platform === 'linux' && process.argv.includes('--hidden');
let mainWindow = null;

app.setAppUserModelId(APP_USER_MODEL_ID);
app.setName('Seenary');

ipcMain.handle('external:open', async (_event, value) => {
  const url = new URL(String(value));
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !localHttp) throw new Error('Unsupported external URL.');
  await shell.openExternal(url.toString());
  return { ok: true };
});

const singleInstanceLock = app.requestSingleInstanceLock();

if (!singleInstanceLock) {
  app.quit();
  return;
}

const launchTiming = createLaunchTiming(app, {
  entryElapsedMs: desktopEntryElapsedMs,
  hidden: shouldStartHidden,
});
const markLaunch = launchTiming.mark;
markLaunch('process', 'desktop-dependencies-loaded', undefined, desktopImportsElapsedMs);
markLaunch('process', 'single-instance-lock-acquired');

app.on('second-instance', () => {
  if (!mainWindow) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  mainWindow.show();
  mainWindow.focus();
});

registerSystemLocaleIpc();
markLaunch('process', 'system-locale-ipc-registered');
registerDesktopEnvironmentIpc();
markLaunch('process', 'desktop-environment-ipc-registered');

function getTrayOptions(win) {
  return {
    isGamingModeEnabled: getGamingModeEnabled,
    onToggleGamingMode: (enabled) => setGamingModeEnabled(win, enabled),
    onCheckForUpdates:
      app.isPackaged && isAutoUpdateAvailable()
        ? () => checkForUpdates(win, { manual: true })
        : null,
  };
}

function createWindow(timing) {
  timing?.mark('window', 'window-state-read-started');
  const initialWindowOptions = getInitialWindowOptions();
  timing?.mark('window', 'window-state-read-finished');
  const win = new BrowserWindow({
    ...initialWindowOptions,
    show: !shouldStartHidden,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: true,
    hasShadow: true,
    icon: path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'desktop-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  timing?.mark('window', 'browser-window-created');
  timing?.observeWindow(win, ipcMain, APP_URL);
  attachWindowState(win);
  timing?.mark('window', 'window-state-attached');

  win.setMenuBarVisibility(false);
  timing?.mark('navigation', 'navigation-requested');
  const navigation = win.loadURL(APP_URL);
  if (timing) navigation.catch(timing.navigationRejected);

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

app.whenReady().then(async () => {
  markLaunch('process', 'electron-ready');
  markLaunch('frontend-source', 'frontend-setup-started');
  const bundledFrontend = await setupBundledFrontend((event) => markLaunch('frontend-source', event));
  markLaunch('frontend-source', 'frontend-setup-finished', { bundled: bundledFrontend.enabled });
  console.log('Seenary desktop frontend:', bundledFrontend);
  console.log('Seenary desktop environment:', getDesktopEnvironmentInfo());

  registerAppLifecycleIpc();
  markLaunch('desktop-services', 'app-lifecycle-ipc-registered');
  const win = createWindow(launchTiming);
  mainWindow = win;

  setupTray(win, getTrayOptions(win));
  markLaunch('desktop-services', 'tray-setup-finished');
  registerShortcuts(win);
  markLaunch('desktop-services', 'shortcuts-registered');
  registerShortcutIpc(() => mainWindow);
  markLaunch('desktop-services', 'shortcut-ipc-registered');
  registerStartupIpc();
  markLaunch('desktop-services', 'startup-ipc-registered');
  registerWindowStateIpc(() => mainWindow);
  markLaunch('desktop-services', 'window-state-ipc-registered');
  registerLayoutConfigIpc();
  markLaunch('desktop-services', 'layout-config-ipc-registered');
  require('./releaseNotifications').registerReleaseNotificationIpc(() => mainWindow);
  markLaunch('desktop-services', 'release-notification-ipc-registered');
  setupAutoUpdates(win);
  markLaunch('desktop-services', 'updater-setup-finished');

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const nextWin = createWindow();
      mainWindow = nextWin;
      setupTray(nextWin, getTrayOptions(nextWin));
      registerShortcuts(nextWin);
    }
  });
  launchTiming.desktopReady();
}).catch((error) => {
  launchTiming.finish('desktop-initialization-failed');
  throw error;
});

app.on('window-all-closed', () => {
  mainWindow = null;

  if (process.platform !== 'darwin') {
    stopAutoUpdates();
    app.quit();
  }
});
