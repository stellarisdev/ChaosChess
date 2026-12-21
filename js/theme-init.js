// Apply the saved (or system) theme before first paint to avoid a flash.
// (A separate file so the Electron build can enforce a strict script-src 'self' CSP.)
try {
  let mode = null;
  try {
    const s = JSON.parse(localStorage.getItem('chaos-settings') || 'null');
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
