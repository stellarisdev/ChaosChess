// Apply the saved (or system) theme before first paint to avoid a flash.
// (A separate file so the Electron build can enforce a strict script-src 'self' CSP.)
try {
  let mode = null;
  let s = null;
  try {
    if (window.chaosWindow && typeof window.chaosWindow.readSettings === 'function') {
      const str = window.chaosWindow.readSettings();
      if (typeof str === 'string' && str) s = JSON.parse(str);
    }
  } catch (e) { s = null; }
  if (!s) {
    try { s = JSON.parse(localStorage.getItem('chaos-settings') || 'null'); } catch (e) { s = null; }
  }
  try {
    if (s && (s.themeMode === 'light' || s.themeMode === 'dark' || s.themeMode === 'system')) mode = s.themeMode;
  } catch (e) {}
  if (!mode) {
    const old = localStorage.getItem('chaos-theme');
    mode = (old === 'light' || old === 'dark') ? old : 'system';
  }
  const theme = mode === 'system'
    ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
    : mode;
  document.documentElement.dataset.theme = theme;
} catch (e) {}
