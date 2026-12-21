'use strict';
// =====================================================================
//  Window-control IPC for the custom title bar
//
//  The sandboxed preload script (electron/preload.js) exposes only these
//  four actions to the page: minimize, toggle maximize/restore, close and
//  query/observe the maximized state. Everything here is allow-listed and
//  only accepts messages from the app's own top-level window.
// =====================================================================
const fs = require('fs');
const path = require('path');
const { BrowserWindow, ipcMain } = require('electron');

let registered = false;

// settingsFile: path to a JSON file where the renderer's display settings are
// mirrored (in addition to localStorage), so they survive app restarts.
function registerWindowControls(settingsFile = null) {
  if (registered) return;
  registered = true;
  let storeFile = settingsFile || null;

  const readStore = () => {
    if (!storeFile) return null;
    try { return fs.readFileSync(storeFile, 'utf8'); } catch (e) { return null; }
  };
  const writeStore = json => {
    if (!storeFile) return;
    try { fs.mkdirSync(path.dirname(storeFile), { recursive: true }); } catch (e) {}
    try {
      const tmp = storeFile + '.tmp';
      fs.writeFileSync(tmp, json, 'utf8');
      fs.renameSync(tmp, storeFile);
    } catch (e) {
      // Fallback (e.g. rename quirks on some filesystems): write in place.
      try { fs.writeFileSync(storeFile, json, 'utf8'); } catch (e2) {}
    }
  };

  const windowFor = event => {
    if (!event || !event.sender) return null;
    // Ignore messages from sub-frames; only the top-level app page may drive
    // the window chrome.
    if (event.senderFrame && event.senderFrame !== event.sender.mainFrame) return null;
    const w = BrowserWindow.fromWebContents(event.sender);
    if (!w || w.isDestroyed()) return null;
    try {
      if (!String(w.webContents.getURL()).startsWith('app://chaos/')) return null;
    } catch (e) { return null; }
    return w;
  };

  ipcMain.on('window:minimize', event => {
    const w = windowFor(event);
    if (w) w.minimize();
  });

  ipcMain.on('window:close', event => {
    const w = windowFor(event);
    if (w) w.close();
  });

  ipcMain.handle('window:is-maximized', event => {
    const w = windowFor(event);
    return !!(w && w.isMaximized());
  });

  ipcMain.handle('window:toggle-maximize', event => {
    const w = windowFor(event);
    if (!w) return false;
    if (w.isMaximized()) w.unmaximize(); else w.maximize();
    return w.isMaximized();
  });

  // Synchronous read at startup (theme-init needs it before first paint) and
  // a tiny validated write for every settings change.
  ipcMain.on('settings:read', event => {
    const w = windowFor(event);
    event.returnValue = w ? readStore() : null;
  });
  ipcMain.on('settings:write', (event, json) => {
    const w = windowFor(event);
    if (!w || typeof json !== 'string' || json.length > 100000) return;
    try {
      const obj = JSON.parse(json);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    } catch (e) { return; }
    writeStore(json);
  });
}

module.exports = { registerWindowControls };
