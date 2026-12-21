'use strict';
// =====================================================================
//  Chaos Chess — Electron entry point
//  Opens the bundled static app (index.html) in a single native window.
//  No Node APIs are exposed to the page: it's the same plain web app that
//  runs in a browser, just hosted by the bundled Chromium.
// =====================================================================
const path = require('path');
const { app, BrowserWindow, Menu, screen, session, shell } = require('electron');
const { registerScheme, serveAppFiles, BASE_URL } = require('./protocol');
const { registerWindowControls } = require('./window-controls');

const APP_TITLE = 'Chaos Chess';
const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'assets', 'icons', 'icon.png');
const PRELOAD = path.join(__dirname, 'preload.js');
const IS_MAC = process.platform === 'darwin';

let win = null;

function createWindow() {
  // Open big enough for the whole board + panel to fit without scrolling,
  // but never larger than the display's work area.
  const wa = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    useContentSize: true,
    width: Math.min(1440, wa.width),
    height: Math.min(1000, wa.height),
    minWidth: 380,
    minHeight: 600,
    center: true,
    title: APP_TITLE,
    icon: ICON,
    show: false,                 // shown once the page has painted (no white flash)
    backgroundColor: '#10140f',
    // Custom app-styled title bar: frameless on Windows/Linux with our own
    // window buttons; macOS keeps its native traffic lights over our bar.
    ...(IS_MAC
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 13 } }
      : { frame: false }),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL(BASE_URL);
  win.on('closed', () => { win = null; });

  // Keep the renderer's maximize/restore button in sync however the window
  // state changes (our button, double-clicking the title bar, OS shortcuts).
  const sendMaximized = () => {
    if (win && !win.isDestroyed()) win.webContents.send('window:maximized-changed', win.isMaximized());
  };
  win.on('maximize', sendMaximized);
  win.on('unmaximize', sendMaximized);
  win.on('restore', sendMaximized);

  // The game has no external links, but never let the window navigate away
  // from the local app or open popups; any web link goes to the real browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault();
  });
}

function buildMenu() {
  if (process.platform === 'darwin') {
    // Minimal macOS menu (About / Hide / Quit). On Windows & Linux there is
    // no menu bar at all — it's a game, not a document editor.
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
}

// Only the clipboard-write permission the "Copy code" buttons need is granted;
// every other web permission (camera, mic, geolocation, notifications, …) is denied.
function lockDownSession() {
  const ses = session.defaultSession;
  const allowed = new Set(['clipboard-sanitized-write']);
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.has(permission)));
  ses.setPermissionCheckHandler((wc, permission) => allowed.has(permission));
}

registerScheme();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.on('web-contents-created', (e, contents) => {
    contents.on('will-attach-webview', ev => ev.preventDefault());
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.chaoschess.app');
    lockDownSession();
    serveAppFiles(ROOT);
    buildMenu();
    registerWindowControls(path.join(app.getPath('userData'), 'settings.json'));
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
