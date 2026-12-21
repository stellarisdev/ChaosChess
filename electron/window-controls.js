'use strict';
// =====================================================================
//  Window-control IPC for the custom title bar
//
//  The sandboxed preload script (electron/preload.js) exposes only these
//  four actions to the page: minimize, toggle maximize/restore, close and
//  query/observe the maximized state. Everything here is allow-listed and
//  only accepts messages from the app's own top-level window.
// =====================================================================
const { BrowserWindow, ipcMain } = require('electron');

let registered = false;

function registerWindowControls() {
  if (registered) return;
  registered = true;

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
}

module.exports = { registerWindowControls };
