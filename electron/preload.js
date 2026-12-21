'use strict';
// =====================================================================
//  Preload: the only bridge between the sandboxed page and Electron.
//
//  Exposes a tiny, fixed API for the custom window title bar. No Node
//  APIs, no filesystem, no arbitrary IPC channels reach the page.
// =====================================================================
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chaosWindow', {
  platform: process.platform,
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizedChange: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, maximized) => callback(!!maximized);
    ipcRenderer.on('window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('window:maximized-changed', listener);
  },
});
