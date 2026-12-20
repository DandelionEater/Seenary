const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { attachWindowState, getInitialWindowOptions } = require('./windowState');

function createWindow(timing, waitForDevAtlas) {
  const debugWindow = !app.isPackaged && process.env.ELECTRON_DEBUG_WINDOW === '1';
  const iconPath = path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  timing?.mark('window', 'window-state-read-started');
  const initialWindowOptions = getInitialWindowOptions();
  timing?.mark('window', 'window-state-read-finished');
  const win = new BrowserWindow({
    ...initialWindowOptions,

    minWidth: 900,
    minHeight: 600,

    frame: debugWindow,
    transparent: !debugWindow,
    backgroundColor: debugWindow ? '#111111' : '#00000000',

    resizable: true,
    hasShadow: true,
    icon: iconPath,

    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [
        ...(timing ? ['--seenary-record-launch'] : []),
        ...(waitForDevAtlas ? ['--seenary-wait-for-dev-atlas'] : []),
      ],
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  timing?.mark('window', 'browser-window-created');
  attachWindowState(win);
  timing?.mark('window', 'window-state-attached');

  if (app.isPackaged) {
    win.loadFile(path.join(__dirname, 'frontend-dist', 'index.html'));
  } else {
    const rendererUrl = process.env.ELECTRON_RENDERER_URL || 'http://localhost:5173';
    timing?.observeWindow(win, ipcMain, rendererUrl);
    timing?.mark('navigation', 'navigation-requested');
    const navigation = win.loadURL(rendererUrl);
    if (timing) navigation.catch(timing.navigationRejected);
  }

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedUrl) => {
    console.error(`Renderer failed to load ${validatedUrl}: ${errorCode} ${errorDescription}`);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer process gone:', details);
  });

  win.webContents.on('did-create-window', (childWindow) => {
    childWindow.setIcon(iconPath);
  });


  return win;
}

module.exports = { createWindow };
