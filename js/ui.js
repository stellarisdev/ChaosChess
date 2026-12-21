'use strict';
// =====================================================================
//  UI: rendering, click/drag input, panel tabs, theme, dice, items & toasts
// =====================================================================

let game, flipped = false, selected = null, drag = null, pendingPromo = null, busy = false;
let activeDialog = null; // { close } of the open dialog, if any
const chaosSettings = { enabled: true, pace: 'normal' };
const ui = { tab: 'moves', theme: 'dark' };

// ----- Modes & match state ---------------------------------------------
// mode: 'local' (hot-seat, the default), 'bot' (single-player) or 'online'.
// `menuOpen` is true while the start screen / online lobby covers the game.
let mode = 'local';
let menuOpen = false;
let net = null;               // ONLINE.Net instance during an online lobby/match
let hostColor = 'w';          // host's colour in an online match
let guestColor = 'b';         // guest's colour in an online match
let hostSideChoice = 'w';     // colour the host picked in the lobby
let lobbyKind = 'host';       // 'host' | 'join' — which lobby panel is showing
const botCfg = { level: 'medium', humanColor: 'w', botColor: 'b' };
const botStats = { sf: 0, builtin: 0 }; // moves chosen by Stockfish vs the built-in engine (debug/tests)
let guestChaosOn = null;          // online guest: host's Chaos mode setting (from the full sync)
let matchPermanentRoll = undefined; // host: 'none' | modifier id rolled for this match (undefined = none rolled)

// =====================================================================
//  SETTINGS (display) — stored in localStorage, applied live
// =====================================================================
const SETTINGS_KEY = 'chaos-settings';
const DEFAULT_SETTINGS = {
  themeMode: 'system',     // 'light' | 'dark' | 'system'
  accent: 'default',       // 'default' (the original green) or a '#rrggbb' seed
  boardTheme: 'green',
  layout: 'classic',       // 'classic' | 'left' | 'stacked' | 'focus'
  boardScale: 100,         // 60..100 (%)
  coordinates: true,
  moveHints: true,
  reduceMotion: false,
  // Gameplay & input
  highlights: true,        // last-move tint + king-in-check tint
  showCaptured: true,      // captured-piece trays & material count
  autoQueen: false,        // always promote to a queen (skip the picker)
  clickOnly: false,        // disable drag-and-drop
  autoFlipLocal: false,    // local hot-seat: board rotates for the side to move
  confirmActions: false,   // ask before New Game / Menu interrupts a game
  rememberSetup: false,    // restore last game setup on the start screen
  // Sound & planning marks
  sound: true,
  volume: 100,             // 0..100
  colorArrows: false,      // Shift/Ctrl/Alt draw green/red/blue arrows & marks
  // Permanent modifiers rolled at the start of a match
  permanentPool: ['double-trouble'], // modifier ids eligible to be permanent
};
// [settings key, checkbox id] for the switch rows in the Settings screen.
const SETTING_TOGGLES = [
  ['highlights', 'setHighlights'], ['showCaptured', 'setCaptured'], ['autoQueen', 'setAutoQueen'],
  ['clickOnly', 'setClickOnly'], ['autoFlipLocal', 'setAutoFlipLocal'], ['confirmActions', 'setConfirmActions'],
  ['rememberSetup', 'setRememberSetup'], ['sound', 'setSound'], ['colorArrows', 'setColorArrows'],
];
let settings = { ...DEFAULT_SETTINGS, permanentPool: [...DEFAULT_SETTINGS.permanentPool] };
let settingsOpen = false;

const BOARD_THEMES = {
  green:  { name: 'Green',  light: '#e9ead0', dark: '#7a9c5b', coordLight: '#4a5a3a', coordDark: '#f4f6e8' },
  blue:   { name: 'Blue',   light: '#e3e8f0', dark: '#6d8fb3', coordLight: '#3e5068', coordDark: '#f2f6fb' },
  brown:  { name: 'Walnut', light: '#f0d9b5', dark: '#b58863', coordLight: '#7a5a3a', coordDark: '#f8efe0' },
  slate:  { name: 'Slate',  light: '#e6e6e2', dark: '#8f918c', coordLight: '#4f524d', coordDark: '#f5f5f1' },
  purple: { name: 'Purple', light: '#e8e0f2', dark: '#7d6aa3', coordLight: '#4d3f68', coordDark: '#f3eefb' },
  sand:   { name: 'Sand',   light: '#f1e7cf', dark: '#c9b184', coordLight: '#6f5d3c', coordDark: '#fbf5e8' },
};
const LAYOUTS = {
  classic: { name: 'Classic',     icon: 'view_sidebar', desc: 'Board on the left, control panel on the right (the default).' },
  left:    { name: 'Panel left',  icon: 'flip',         desc: 'Board on the right, control panel on the left.' },
  stacked: { name: 'Stacked',     icon: 'view_agenda',  desc: 'Single column: board on top, panel underneath.' },
  focus:   { name: 'Board focus', icon: 'fullscreen',   desc: 'Board centred and larger; the panel hides behind a Controls button.' },
};
// Accent presets. 'default' keeps the hand-tuned original green palette;
// every other swatch is a seed colour turned into light + dark schemes below.
const ACCENT_PRESETS = [
  { id: 'default', name: 'Green (default)', seed: null, dark: '#8bd17c', light: '#386a20' },
  { id: '#3f7fd6', name: 'Blue',   seed: '#3f7fd6' },
  { id: '#7c5cd6', name: 'Violet', seed: '#7c5cd6' },
  { id: '#d15a8a', name: 'Rose',   seed: '#d15a8a' },
  { id: '#d68a2e', name: 'Amber',  seed: '#d68a2e' },
  { id: '#1f9d94', name: 'Teal',   seed: '#1f9d94' },
  { id: '#d65050', name: 'Red',    seed: '#d65050' },
];
const ACCENT_VARS = {
  primary: '--primary', onPrimary: '--on-primary', primaryContainer: '--primary-container', onPrimaryContainer: '--on-primary-container',
  inversePrimary: '--inverse-primary', primaryHover: '--primary-hover', primaryState: '--primary-state',
  secondary: '--secondary', onSecondary: '--on-secondary', secondaryContainer: '--secondary-container', onSecondaryContainer: '--on-secondary-container',
  tertiary: '--tertiary', onTertiary: '--on-tertiary', tertiaryContainer: '--tertiary-container', onTertiaryContainer: '--on-tertiary-container',
  chaosTint: '--chaos-tint', background: '--background', onBackground: '--on-background', surface: '--surface', onSurface: '--on-surface',
  surfaceVariant: '--surface-variant', onSurfaceVariant: '--on-surface-variant', outline: '--outline', outlineVariant: '--outline-variant',
  surfaceDim: '--surface-dim', surfaceBright: '--surface-bright', surfaceLowest: '--surface-container-lowest', surfaceLow: '--surface-container-low',
  surfaceContainer: '--surface-container', surfaceHigh: '--surface-container-high', surfaceHighest: '--surface-container-highest',
  inverseSurface: '--inverse-surface', inverseOnSurface: '--inverse-on-surface',
  state4: '--state-4', state6: '--state-6', state8: '--state-8', state10: '--state-10', divider: '--divider', btnHover: '--btn-hover',
};

// ----- Colour maths: seed colour → Material-style light & dark schemes -----
function clampNum(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function hexToHsl(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return [140, 50, 50];
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
}
function hslc(h, s, l, a) {
  h = ((h % 360) + 360) % 360; s = clampNum(s, 0, 100); l = clampNum(l, 0, 100);
  if (a == null || a >= 1) return `hsl(${h.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%)`;
  return `hsla(${h.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%, ${a})`;
}
// Builds the accent roles for both themes from one seed colour. In dark mode
// the accent is a lighter pastel; in light mode a deeper, richer tone.
function accentPalette(seed) {
  const [h, s] = hexToHsl(seed);
  const S = Math.max(s, 38);
  const dark = {
    primary: hslc(h, clampNum(S, 42, 85), 72),
    onPrimary: hslc(h, 70, 12),
    primaryContainer: hslc(h, clampNum(S - 6, 35, 70), 26),
    onPrimaryContainer: hslc(h, 55, 86),
    inversePrimary: hslc(h, clampNum(S, 40, 62), 38),
    primaryHover: hslc(h, clampNum(S, 42, 85), 78),
    primaryState: hslc(h, clampNum(S, 42, 85), 72, 0.16),
    secondary: hslc(h, 18, 76),
    onSecondary: hslc(h, 25, 16),
    secondaryContainer: hslc(h, 22, 27),
    onSecondaryContainer: hslc(h, 30, 86),
    tertiary: hslc(h + 55, 45, 72),
    onTertiary: hslc(h + 55, 60, 12),
    tertiaryContainer: hslc(h + 55, 35, 26),
    onTertiaryContainer: hslc(h + 55, 45, 86),
    chaosTint: hslc(h + 55, 45, 70, 0.08),
    background: hslc(h, 12, 6.5), onBackground: hslc(h, 12, 88), surface: hslc(h, 12, 6.5), onSurface: hslc(h, 12, 88),
    surfaceVariant: hslc(h, 10, 26), onSurfaceVariant: hslc(h, 10, 77),
    outline: hslc(h, 8, 56), outlineVariant: hslc(h, 8, 26),
    surfaceDim: hslc(h, 12, 6.5), surfaceBright: hslc(h, 10, 22),
    surfaceLowest: hslc(h, 14, 4.5), surfaceLow: hslc(h, 12, 9.5), surfaceContainer: hslc(h, 12, 11.5),
    surfaceHigh: hslc(h, 11, 15), surfaceHighest: hslc(h, 10, 19),
    inverseSurface: hslc(h, 10, 88), inverseOnSurface: hslc(h, 10, 18),
    state4: 'rgba(255,255,255,.04)', state6: 'rgba(255,255,255,.06)', state8: 'rgba(255,255,255,.08)', state10: 'rgba(255,255,255,.1)',
    divider: 'rgba(255,255,255,.09)', btnHover: hslc(h, 10, 25),
  };
  const light = {
    primary: hslc(h, clampNum(S, 45, 75), 32),
    onPrimary: '#ffffff',
    primaryContainer: hslc(h, clampNum(S, 45, 70), 82),
    onPrimaryContainer: hslc(h, 60, 10),
    inversePrimary: hslc(h, clampNum(S, 40, 62), 68),
    primaryHover: hslc(h, clampNum(S, 45, 75), 25),
    primaryState: hslc(h, clampNum(S, 45, 75), 32, 0.10),
    secondary: hslc(h, 14, 34), onSecondary: '#ffffff',
    secondaryContainer: hslc(h, 24, 86), onSecondaryContainer: hslc(h, 25, 12),
    tertiary: hslc(h + 55, 35, 32), onTertiary: '#ffffff',
    tertiaryContainer: hslc(h + 55, 45, 84), onTertiaryContainer: hslc(h + 55, 45, 10),
    chaosTint: hslc(h + 55, 40, 32, 0.07),
    background: hslc(h, 30, 97.5), onBackground: hslc(h, 10, 10), surface: hslc(h, 30, 97.5), onSurface: hslc(h, 10, 10),
    surfaceVariant: hslc(h, 15, 87), onSurfaceVariant: hslc(h, 8, 28),
    outline: hslc(h, 6, 46), outlineVariant: hslc(h, 10, 77),
    surfaceDim: hslc(h, 10, 86), surfaceBright: hslc(h, 30, 97.5),
    surfaceLowest: '#ffffff', surfaceLow: hslc(h, 25, 95), surfaceContainer: hslc(h, 22, 93),
    surfaceHigh: hslc(h, 20, 90), surfaceHighest: hslc(h, 18, 87),
    inverseSurface: hslc(h, 8, 19), inverseOnSurface: hslc(h, 20, 94),
    state4: hslc(h, 10, 10, 0.04), state6: hslc(h, 10, 10, 0.06), state8: hslc(h, 10, 10, 0.08), state10: hslc(h, 10, 10, 0.10),
    divider: hslc(h, 10, 10, 0.10), btnHover: hslc(h, 15, 83),
  };
  return { dark, light, hue: h };
}

let accentStyleEl = null;
// Applies the accent: 'default' clears the override (stylesheet's green),
// otherwise a generated stylesheet supplies both themes' roles at once.
function applyAccent(accent) {
  if (!accentStyleEl) {
    accentStyleEl = document.createElement('style');
    accentStyleEl.id = 'accentStyle';
    document.head.appendChild(accentStyleEl);
  }
  if (!accent || accent === 'default' || !/^#[0-9a-f]{6}$/i.test(accent)) {
    accentStyleEl.textContent = '';
    return;
  }
  const p = accentPalette(accent);
  const block = pal => Object.keys(ACCENT_VARS).map(k => `${ACCENT_VARS[k]}: ${pal[k]};`).join(' ');
  // Planning arrows keep their fixed yellow regardless of the accent.
  accentStyleEl.textContent =
    `:root { ${block(p.dark)} }\n` +
    `html[data-theme="light"] { ${block(p.light)} }\n` +
    `#board { --sq-last: hsla(${p.hue.toFixed(1)}, 55%, 72%, .7); --sq-sel: hsla(${p.hue.toFixed(1)}, 50%, 64%, .82); }\n`;
}

function applyBoardTheme() {
  const t = BOARD_THEMES[settings.boardTheme] || BOARD_THEMES.green;
  const b = $('board');
  if (!b) return;
  b.style.setProperty('--sq-light', t.light);
  b.style.setProperty('--sq-dark', t.dark);
  b.style.setProperty('--coord-light', t.coordLight);
  b.style.setProperty('--coord-dark', t.coordDark);
}

// ----- Loading / saving -------------------------------------------------
function loadSettings() {
  settings = { ...DEFAULT_SETTINGS, permanentPool: [...DEFAULT_SETTINGS.permanentPool] };
  let raw = null;
  // Desktop app: prefer the JSON file in userData (survives restarts even if
  // the web storage is cleared); browser: localStorage.
  const api = typeof window !== 'undefined' ? window.chaosWindow : null;
  if (api && typeof api.readSettings === 'function') {
    try {
      const str = api.readSettings();
      if (typeof str === 'string' && str) raw = JSON.parse(str);
    } catch (e) { raw = null; }
  }
  if (!raw || typeof raw !== 'object') {
    try { raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) { raw = null; }
  }
  if (raw && typeof raw === 'object') {
    if (['light', 'dark', 'system'].includes(raw.themeMode)) settings.themeMode = raw.themeMode;
    if (typeof raw.accent === 'string' && (raw.accent === 'default' || /^#[0-9a-f]{6}$/i.test(raw.accent))) settings.accent = raw.accent.toLowerCase();
    if (raw.boardTheme && BOARD_THEMES[raw.boardTheme]) settings.boardTheme = raw.boardTheme;
    if (raw.layout && LAYOUTS[raw.layout]) settings.layout = raw.layout;
    if (Number.isFinite(raw.boardScale)) settings.boardScale = clampNum(Math.round(raw.boardScale / 5) * 5, 60, 100);
    if (Number.isFinite(raw.volume)) settings.volume = clampNum(Math.round(raw.volume / 5) * 5, 0, 100);
    if (Array.isArray(raw.permanentPool)) {
      settings.permanentPool = raw.permanentPool.filter((id, i, arr) =>
        typeof id === 'string' && MODIFIERS[id] && MODIFIERS[id].kind === 'rule' && arr.indexOf(id) === i);
    }
    for (const k of ['coordinates', 'moveHints', 'reduceMotion']) if (typeof raw[k] === 'boolean') settings[k] = raw[k];
    for (const [k] of SETTING_TOGGLES) if (typeof raw[k] === 'boolean') settings[k] = raw[k];
  } else {
    // migrate the old 'chaos-theme' key from before the Settings page existed
    try {
      const t = localStorage.getItem('chaos-theme');
      if (t === 'light' || t === 'dark') settings.themeMode = t;
    } catch (e) {}
  }
  // Keep both stores in sync (also migrates old localStorage-only settings
  // into the desktop app's file on first launch).
  saveSettings();
}
function saveSettings() {
  const json = JSON.stringify(settings);
  try { localStorage.setItem(SETTINGS_KEY, json); } catch (e) {}
  const api = typeof window !== 'undefined' ? window.chaosWindow : null;
  if (api && typeof api.writeSettings === 'function') {
    try { api.writeSettings(json); } catch (e) {}
  }
}

// ----- Theme (Light / Dark / System) --------------------------------------
function resolvedTheme() {
  if (settings.themeMode === 'light' || settings.themeMode === 'dark') return settings.themeMode;
  try { return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (e) { return 'dark'; }
}
function syncThemeSettingUI() {
  for (const b of document.querySelectorAll('#setTheme button')) b.classList.toggle('sel', b.dataset.mode === settings.themeMode);
}
function applyTheme() {
  const t = resolvedTheme();
  ui.theme = t;
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('chaos-theme', t); } catch (e) {}
  if (settingsOpen) syncThemeSettingUI();
}
function setThemeMode(mode) {
  settings.themeMode = (mode === 'light' || mode === 'dark' || mode === 'system') ? mode : 'system';
  saveSettings();
  applyTheme();
}
// Older helper: sets an explicit light or dark theme.
function setTheme(theme) { setThemeMode(theme === 'light' ? 'light' : 'dark'); }

// Applies everything from `settings` to the page (and re-renders the board).
function applySettings() {
  applyTheme();
  applyAccent(settings.accent);
  applyBoardTheme();
  const de = document.documentElement;
  de.dataset.layout = settings.layout;
  de.dataset.coords = settings.coordinates ? 'on' : 'off';
  de.dataset.reduceMotion = settings.reduceMotion ? 'on' : 'off';
  de.dataset.highlights = settings.highlights ? 'on' : 'off';
  if (settings.layout !== 'focus') de.classList.remove('focus-panel-open');
  applySoundSettings();
  if (mode === 'local' && !menuOpen && settings.autoFlipLocal && game && game.state)
    flipped = game.state.turn === 'b';
  if (game) render();
}
function applySoundSettings() {
  const vol = clampNum(Number(settings.volume) || 0, 0, 100) / 100;
  for (const name of Object.keys(sfx)) {
    const a = sfx[name];
    if (!a) continue;
    try {
      a.volume = vol;
      if (!settings.sound || vol <= 0) a.pause();
    } catch (e) {}
  }
}
function setFocusPanel(open) {
  if (settings.layout !== 'focus' || !open) document.documentElement.classList.remove('focus-panel-open');
  else document.documentElement.classList.add('focus-panel-open');
}

// ----- Custom window title bar (Electron desktop app) -------------------
// In the desktop app the system title bar is replaced by an app-styled one.
// In a browser (or the test harness) window.chaosWindow doesn't exist, so
// the title bar stays hidden and the regular in-app header is used.
function syncTitlebar() {
  const tools = $('titlebarTools');
  if (tools && document.documentElement.dataset.titlebar === 'on') tools.hidden = menuOpen || settingsOpen;
}
function initTitlebar() {
  const api = typeof window !== 'undefined' ? window.chaosWindow : null;
  if (!api) return;
  const de = document.documentElement;
  de.dataset.titlebar = 'on';
  de.dataset.platform = api.platform || 'linux';
  // The in-app header's mode pill and settings button move into the title bar.
  const tools = $('titlebarTools');
  if (tools) tools.append($('modePill'), $('settingsBtn'));
  const controls = $('titlebarControls');
  if (controls && api.platform === 'darwin') {
    // macOS keeps its native traffic lights (titleBarStyle: hiddenInset).
    controls.hidden = true;
  } else if (controls) {
    const maxIcon = $('tbMaxIcon'), maxBtn = $('tbMax');
    const setMax = max => {
      if (!maxIcon || !maxBtn) return;
      maxIcon.textContent = max ? 'filter_none' : 'crop_square';
      maxBtn.title = max ? 'Restore' : 'Maximize';
      maxBtn.setAttribute('aria-label', max ? 'Restore' : 'Maximize');
    };
    $('tbMin').addEventListener('click', () => api.minimize());
    maxBtn.addEventListener('click', () => { Promise.resolve(api.toggleMaximize()).then(setMax).catch(() => {}); });
    $('tbClose').addEventListener('click', () => api.close());
    Promise.resolve(api.isMaximized()).then(setMax).catch(() => {});
    if (typeof api.onMaximizedChange === 'function') api.onMaximizedChange(setMax);
  }
  syncTitlebar();
}

// ----- Settings screen ----------------------------------------------------
function openSettings() {
  settingsOpen = true;
  syncTitlebar();
  renderPermSplash();
  renderSettings();
  $('settingsScreen').hidden = false;
}
function closeSettings() {
  settingsOpen = false;
  $('settingsScreen').hidden = true;
  syncTitlebar();
  renderPermSplash();
}

function renderSettings() {
  syncThemeSettingUI();
  // Accent colour swatches
  const row = $('accentRow');
  row.innerHTML = '';
  const swatchFill = (opt) => {
    const pal = opt.seed ? accentPalette(opt.seed) : null;
    const dk = pal ? pal.dark.primary : opt.dark;
    const lt = pal ? pal.light.primary : opt.light;
    return `linear-gradient(135deg, ${lt} 0 50%, ${dk} 50% 100%)`;
  };
  for (const opt of ACCENT_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'accent-swatch' + (settings.accent === opt.id ? ' sel' : '');
    b.title = opt.name;
    b.setAttribute('aria-label', opt.name + ' accent');
    b.innerHTML = `<span class="swatch-fill" style="background: ${swatchFill(opt)}"></span><span class="ms swatch-check">check</span>`;
    b.addEventListener('click', () => { settings.accent = opt.id; saveSettings(); applyAccent(settings.accent); renderSettings(); });
    row.appendChild(b);
  }
  // Custom colour swatch (native colour picker underneath)
  const isPreset = ACCENT_PRESETS.some(o => o.id === settings.accent);
  const custom = document.createElement('label');
  custom.className = 'accent-swatch custom' + (!isPreset ? ' sel' : '');
  custom.title = 'Custom colour…';
  const seedHex = /^#[0-9a-f]{6}$/i.test(settings.accent) ? settings.accent : '#4c8a35';
  const cpal = accentPalette(seedHex);
  custom.innerHTML = `<span class="swatch-fill" style="background: linear-gradient(135deg, ${cpal.light.primary} 0 50%, ${cpal.dark.primary} 50% 100%)"></span><span class="ms swatch-plus">palette</span>`;
  const input = document.createElement('input');
  input.type = 'color';
  input.value = seedHex;
  input.setAttribute('aria-label', 'Custom accent colour');
  input.addEventListener('input', () => {
    settings.accent = input.value.toLowerCase();
    saveSettings();
    applyAccent(settings.accent);
    for (const sw of row.querySelectorAll('.accent-swatch')) sw.classList.remove('sel');
    custom.classList.add('sel');
    const cp = accentPalette(settings.accent);
    custom.querySelector('.swatch-fill').style.background = `linear-gradient(135deg, ${cp.light.primary} 0 50%, ${cp.dark.primary} 50% 100%)`;
  });
  custom.appendChild(input);
  row.appendChild(custom);

  // Layout choices
  const lg = $('layoutChoices');
  lg.innerHTML = '';
  for (const id of Object.keys(LAYOUTS)) {
    const info = LAYOUTS[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'choice' + (settings.layout === id ? ' sel' : '');
    b.title = info.desc;
    b.innerHTML = `<span class="ms">${info.icon}</span><span class="choice-name">${info.name}</span><span class="choice-check ms">check_circle</span>`;
    b.addEventListener('click', () => { settings.layout = id; saveSettings(); applySettings(); renderSettings(); });
    lg.appendChild(b);
  }

  // Board colour swatches
  const br = $('boardThemeRow');
  br.innerHTML = '';
  for (const id of Object.keys(BOARD_THEMES)) {
    const t = BOARD_THEMES[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'board-swatch' + (settings.boardTheme === id ? ' sel' : '');
    b.title = t.name + ' board';
    b.setAttribute('aria-label', t.name + ' board');
    b.innerHTML = `<span class="bs-grid" style="background: conic-gradient(${t.light} 0 25%, ${t.dark} 0 50%, ${t.light} 0 75%, ${t.dark} 0 100%)"></span><span class="bs-name">${t.name}</span>`;
    b.addEventListener('click', () => { settings.boardTheme = id; saveSettings(); applyBoardTheme(); renderSettings(); });
    br.appendChild(b);
  }

  // Toggles & sliders
  $('setCoords').checked = settings.coordinates;
  $('setHints').checked = settings.moveHints;
  $('setReduceMotion').checked = settings.reduceMotion;
  $('setBoardScale').value = settings.boardScale;
  $('setBoardScaleVal').textContent = settings.boardScale + '%';
  for (const [key, id] of SETTING_TOGGLES) $(id).checked = !!settings[key];
  $('setVolume').value = settings.volume;
  $('setVolumeVal').textContent = settings.volume + '%';
  $('setVolume').disabled = !settings.sound;

  // Permanent modifier pool: one switch per rule modifier
  const poolEl = $('permPoolList');
  poolEl.innerHTML = '';
  for (const def of Object.values(MODIFIERS).filter(d => d.kind === 'rule')) {
    const row = el('div', 'perm-row');
    const ic = el('div', 'mod-icon');
    ic.appendChild(icon(def.icon || 'extension'));
    const text = el('div', 'mod-text');
    const title = el('div', 'mod-name');
    title.appendChild(el('span', null, def.name));
    if (def.permanent || def.id === 'double-trouble') title.appendChild(el('span', 'origin', 'Permanent only'));
    text.append(title, el('div', 'mod-desc', def.description));
    const label = el('label', 'm3-switch');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = settings.permanentPool.includes(def.id);
    input.setAttribute('aria-label', def.name + ' in permanent pool');
    input.addEventListener('change', () => {
      if (input.checked) { if (!settings.permanentPool.includes(def.id)) settings.permanentPool = [...settings.permanentPool, def.id]; }
      else settings.permanentPool = settings.permanentPool.filter(x => x !== def.id);
      saveSettings();
    });
    label.append(input, el('span', 'track'), el('span', 'thumb'));
    row.append(ic, text, label);
    poolEl.appendChild(row);
  }
}

function initSettingsUI() {
  for (const b of document.querySelectorAll('#setTheme button'))
    b.addEventListener('click', () => setThemeMode(b.dataset.mode));
  $('settingsBtn').addEventListener('click', openSettings);
  $('menuSettingsBtn').addEventListener('click', openSettings);
  $('settingsBack').addEventListener('click', closeSettings);
  $('settingsReset').addEventListener('click', () => {
    settings = { ...DEFAULT_SETTINGS, permanentPool: [...DEFAULT_SETTINGS.permanentPool] };
    saveSettings(); applySettings(); renderSettings();
  });
  $('setCoords').addEventListener('change', e => { settings.coordinates = e.target.checked; saveSettings(); applySettings(); });
  $('setHints').addEventListener('change', e => { settings.moveHints = e.target.checked; saveSettings(); applySettings(); });
  $('setReduceMotion').addEventListener('change', e => { settings.reduceMotion = e.target.checked; saveSettings(); applySettings(); });
  for (const [key, id] of SETTING_TOGGLES) $(id).addEventListener('change', e => {
    settings[key] = e.target.checked;
    saveSettings();
    if (key === 'rememberSetup' && settings.rememberSetup) applyLastSetupToMenu();
    applySettings();
    if (key === 'sound') $('setVolume').disabled = !settings.sound;
  });
  const vol = $('setVolume');
  vol.addEventListener('input', () => {
    settings.volume = clampNum(Math.round(Number(vol.value) / 5) * 5, 0, 100);
    $('setVolumeVal').textContent = settings.volume + '%';
    saveSettings();
    applySoundSettings();
  });
  const sc = $('setBoardScale');
  sc.addEventListener('input', () => {
    settings.boardScale = clampNum(Math.round(Number(sc.value) / 5) * 5, 60, 100);
    $('setBoardScaleVal').textContent = settings.boardScale + '%';
    saveSettings();
    if (game) render();
  });
  // Board-focus layout: slide-in controls panel
  $('focusPanelBtn').addEventListener('click', () => setFocusPanel(true));
  $('panelScrim').addEventListener('click', () => setFocusPanel(false));
  $('panelCloseBtn').addEventListener('click', () => setFocusPanel(false));
  try {
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      if (settings.themeMode === 'system') applyTheme();
    });
  } catch (e) {}
}

const $ = id => document.getElementById(id);
const boardEl = $('board');
const statusEl = $('status');

// ----- Tiny DOM helpers -----------------------------------------------
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function icon(name, cls = '') {
  const i = el('span', 'ms ' + cls);
  i.textContent = name;
  return i;
}

// ----- Sound effects --------------------------------------------------
// Audio files live in assets/audio/ next to the page. Resolve the folder from
// this script's URL so it also works in pages opened from other directories.
const ASSET_BASE = (
  typeof document !== 'undefined' && document.currentScript && document.currentScript.src
    ? document.currentScript.src.replace(/js\/ui\.js(?:\?.*)?$/, '')
    : ''
);
const SFX_FILES = {
  // item sounds
  roulette: 'item-roulette.wav', decide: 'item-decide.wav',
  // chess.com's board sounds, from chess.com/bundles/web/sounds/ (bundled
  // locally so the app still works offline)
  move: 'chess/move.mp3',            // move-self.mp3
  capture: 'chess/capture.mp3',
  castle: 'chess/castle.mp3',
  check: 'chess/check.mp3',          // move-check.mp3
  promote: 'chess/promote.mp3',
  illegal: 'chess/illegal.mp3',
  gameEnd: 'chess/game-end.mp3',
};
const sfx = {};
function sfxEl(name) {
  if (!sfx[name] && typeof Audio !== 'undefined') {
    const a = new Audio(ASSET_BASE + 'assets/audio/' + SFX_FILES[name]);
    a.preload = 'auto';
    try { a.volume = clampNum(Number(settings.volume), 0, 100) / 100; } catch (e) {}
    sfx[name] = a;
  }
  return sfx[name] || null;
}
// Plays a sound effect and returns its length in ms if the browser already
// knows it (null otherwise, so callers fall back to their own timing).
function playSfx(name) {
  if (!settings.sound || !(Number(settings.volume) > 0)) return null; // muted
  const a = sfxEl(name);
  if (!a) return null;
  try {
    a.volume = clampNum(Number(settings.volume), 0, 100) / 100;
    a.currentTime = 0;
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
  return isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : null;
}

// Exact lengths of the bundled sound files. The roulette spins for as long as
// its sound lasts; ITEM_ROULETTE_MS is the fallback for when the audio
// metadata hasn't loaded yet (so the roll always matches the audio's length).
const ITEM_ROULETTE_MS = 3743.844;
const ITEM_DECIDE_MS = 672.719;
// The decide sound starts this many ms before the roulette sound ends, so the
// two overlap a little and the hand-over doesn't feel abrupt. The reels
// accordingly spin for (roulette length − overlap).
const ITEM_DECIDE_OVERLAP_MS = 100;

// ----- Permanent modifiers (rolled at the start of a match) -------------
// "None" is exclusive to the permanent-modifier roulette (never in the
// modifier library or the pool): landing on it means no permanent modifier.
const PERM_NONE = { id: 'none', name: 'None', icon: 'celebration', description: 'You got lucky.' };
const PERM_NONE_CHANCE = { calm: 0.8, normal: 0.5, wild: 0.15 };
let permReveal = null, permRevealEpoch = 0;
let permRevealActive = false;   // true while the permanent roulette is playing (hides the banner)
function cancelPermanentReveal() {
  permRevealEpoch++;
  permRevealActive = false;
  if (permReveal) { const r = permReveal; permReveal = null; r.cancel(); }
}
function permanentPoolIds() {
  const pool = Array.isArray(settings.permanentPool) ? settings.permanentPool : [];
  return pool.filter(id => MODIFIERS[id] && MODIFIERS[id].kind === 'rule');
}
function permanentModifierDef(id) { return id ? (MODIFIERS[id] || null) : PERM_NONE; }
// Rolls the permanent-modifier roulette result for a new match.
// Returns { roll: false } when Chaos mode is off (no roulette at all), else
// { roll: true, id } where id === null means the "None" face.
// None probability: Calm 80%, Normal 50%, Wild 15%; otherwise uniform in pool.
function rollPermanentModifier() {
  if (!chaosSettings.enabled) return { roll: false, id: null };
  const noneChance = PERM_NONE_CHANCE[chaosSettings.pace] ?? PERM_NONE_CHANCE.normal;
  const pool = permanentPoolIds();
  if (!pool.length || Math.random() < noneChance) return { roll: true, id: null };
  return { roll: true, id: randomChoice(pool) };
}
function permanentModifierInState(st) {
  if (!st || !Array.isArray(st.modifiers)) return null;
  const inst = st.modifiers.find(m => m.expiresAt == null && MODIFIERS[m.id] && MODIFIERS[m.id].kind === 'rule');
  return inst ? inst.id : null;
}
const hasDoubleTrouble = st => !!(st && Array.isArray(st.modifiers) && st.modifiers.some(m => m.id === 'double-trouble'));

// Applies the permanent modifier the roulette just selected. The match starts
// on a normal board; Double Trouble (and any other permanent rule) only takes
// effect when the roulette actually lands on it.
function applyPermanentSelection(id) {
  if (!id) return;                       // None
  const def = MODIFIERS[id];
  if (!def || def.kind !== 'rule' || !game || !game.state) return;
  if (game.state.modifiers.some(m => m.id === id)) return;
  const dt = id === 'double-trouble';
  const oldRect = dt ? boardEl.getBoundingClientRect() : null;
  const next = activateModifier(game.state, id, { duration: null });
  if (!next) return;
  game.state = next;
  game.legal = legalMoves(next);
  game.keys = [positionKey(next, game.legal)];
  computeResult();
  render();
  if (dt) animateBoardExpansion(oldRect);
  if (mode === 'online' && net && net.role === 'host') netSendStateOnly();
}

// FLIP-style expansion when Double Trouble turns the 8×8 board into 16×8:
// the board background grows from the old rect to the new one while every
// square/piece glides & scales into its new spot and the duplicated right-half
// pieces fly outward from their left-half counterparts.
function animateBoardExpansion(oldRect) {
  if (!oldRect || oldRect.width < 20 || typeof boardEl.animate !== 'function') return;
  const newRect = boardEl.getBoundingClientRect();
  if (newRect.width < 20) return;
  const rows = game.state.rows, cols = game.state.cols;
  const oldCols = cols / 2;
  const oldW = oldRect.width / oldCols, oldH = oldRect.height / rows;
  const newW = newRect.width / cols, newH = newRect.height / rows;
  const cs = getComputedStyle(boardEl);
  const light = cs.getPropertyValue('--sq-light').trim() || '#e9ead0';
  const dark = cs.getPropertyValue('--sq-dark').trim() || '#7a9c5b';
  const reduce = document.documentElement.dataset.reduceMotion === 'on';
  const dur = reduce ? 1 : 950;

  const overlay = el('div', 'board-expand-bg');
  overlay.style.cssText = `position:fixed;left:${oldRect.left}px;top:${oldRect.top}px;width:${oldRect.width}px;height:${oldRect.height}px;` +
    `z-index:1;border-radius:${cs.borderRadius};box-shadow:${cs.boxShadow};overflow:hidden;pointer-events:none;` +
    `background-image:conic-gradient(${light} 0 25%, ${dark} 0 50%, ${light} 0 75%, ${dark} 0 100%);` +
    `background-size:${oldW * 2}px ${oldW * 2}px;`;
  boardEl.parentElement.insertBefore(overlay, boardEl);
  boardEl.classList.add('board-expanding');
  const prev = { background: boardEl.style.background, boxShadow: boardEl.style.boxShadow, overflow: boardEl.style.overflow, zIndex: boardEl.style.zIndex };
  boardEl.style.background = 'transparent';
  boardEl.style.boxShadow = 'none';
  boardEl.style.overflow = 'visible';
  boardEl.style.zIndex = '2';

  const anims = [];
  for (const sq of boardEl.querySelectorAll('.sq')) {
    const r = +sq.dataset.r, c = +sq.dataset.c;
    if (!Number.isFinite(r) || !Number.isFinite(c)) continue;
    const dr = flipped ? rows - 1 - r : r;
    const finalDc = flipped ? cols - 1 - c : c;
    const srcC = c % oldCols;
    const oldDc = flipped ? oldCols - 1 - srcC : srcC;
    const oldLeft = oldRect.left + oldDc * oldW, oldTop = oldRect.top + dr * oldH;
    const finLeft = newRect.left + finalDc * newW, finTop = newRect.top + dr * newH;
    const dx = oldLeft - finLeft, dy = oldTop - finTop;
    const sx = oldW / newW, sy = oldH / newH;
    const from = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    sq.style.transformOrigin = 'top left';
    const delay = (reduce || c < oldCols) ? 0 : (c - oldCols) * 18;
    const a = sq.animate([{ transform: from }, { transform: 'translate(0px, 0px) scale(1, 1)' }],
      { duration: dur, delay, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'both' });
    anims.push({ a, sq });
  }
  const bgAnim = overlay.animate([
    { left: oldRect.left + 'px', top: oldRect.top + 'px', width: oldRect.width + 'px', height: oldRect.height + 'px', backgroundSize: `${oldW * 2}px ${oldW * 2}px` },
    { left: newRect.left + 'px', top: newRect.top + 'px', width: newRect.width + 'px', height: newRect.height + 'px', backgroundSize: `${newW * 2}px ${newW * 2}px` },
  ], { duration: dur, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'both' });

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const { a, sq } of anims) { try { a.cancel(); } catch (e) {} sq.style.transformOrigin = ''; sq.style.transform = ''; }
    try { bgAnim.cancel(); } catch (e) {}
    overlay.remove();
    boardEl.classList.remove('board-expanding');
    boardEl.style.background = prev.background;
    boardEl.style.boxShadow = prev.boxShadow;
    boardEl.style.overflow = prev.overflow;
    boardEl.style.zIndex = prev.zIndex;
  };
  try { bgAnim.finished.then(cleanup).catch(cleanup); } catch (e) { cleanup(); }
  setTimeout(cleanup, dur + 1200);
}
// Chaos mode for the current match (online guests follow the host's setting).
function chaosOnForMatch() {
  if (mode === 'online' && net && net.role === 'guest' && guestChaosOn !== null) return guestChaosOn;
  return chaosSettings.enabled;
}
// Plays the (flashy) permanent-modifier roulette for `id` (null = None),
// then releases the busy state and shows a toast. Caller set busy = true.
function playPermanentReveal(id) {
  const def = permanentModifierDef(id);
  if (!def) { busy = false; permRevealActive = false; render(); return; }
  const token = ++permRevealEpoch;
  permRevealActive = true;
  const isGuest = mode === 'online' && net && net.role === 'guest';
  const rev = showPermanentRoulette(id, selectedId => {
    if (token !== permRevealEpoch) return;
    if (!isGuest) applyPermanentSelection(selectedId);
  });
  permReveal = rev;
  rev.promise.then(() => {
    if (token !== permRevealEpoch) return;
    permReveal = null;
    permRevealActive = false;
    busy = false;
    const toast = { text: id ? `Permanent modifier: ${def.name} — ${def.description}` : 'No permanent modifier — You got lucky.', kind: 'chaos', icon: def.icon || 'auto_awesome' };
    if (id) toast.modifier = id;
    showToasts([toast]);
    render();
    scheduleBot();
  });
}

// ----- Game flow ------------------------------------------------------
function newGame({ reveal = true, permanent = true } = {}) {
  if (mode === 'online' && net && net.role === 'guest') return; // only the host restarts an online match
  if (activeDialog) activeDialog.close();
  cancelPermanentReveal();
  busy = false;
  if (mode === 'bot') botEpoch++;
  resetReview(); marks.clear(); guestStates = [];
  const roll = permanent ? rollPermanentModifier() : { roll: false, id: null };
  const wanted = roll.roll && roll.id && MODIFIERS[roll.id] && MODIFIERS[roll.id].kind === 'rule' ? roll.id : null;
  const showReveal = roll.roll && reveal;
  matchPermanentRoll = roll.roll ? (wanted || 'none') : undefined;
  // Start from a normal board: the permanent modifier is applied only when
  // the roulette actually lands on it (unless there is no roulette to show).
  let st = createState();
  if (wanted && !showReveal) { const next = activateModifier(st, wanted, { duration: null }); if (next) st = next; }
  const legal = legalMoves(st);
  game = { state: st, legal, history: [], keys: [positionKey(st, legal)], result: null };
  selected = null; pendingPromo = null;
  computeResult();
  if (mode === 'local' && settings.autoFlipLocal) flipped = false;
  ui.tab = 'moves';          // always open on the Moves tab for a new game
  permRevealActive = showReveal;
  if (showReveal) busy = true;
  render();
  // Host: share the fresh game with the guest. (Bot scheduling happens in render.)
  if (mode === 'online' && net && net.role === 'host') netSendFullSync();
  if (showReveal) playPermanentReveal(wanted || null);
}

// Which colour the local human controls (null = both, local hot-seat).
function myColor() {
  if (mode === 'bot') return botCfg.humanColor;
  if (mode === 'online' && net) return net.role === 'host' ? hostColor : guestColor;
  return null;
}
// Whether the local player may edit rules/events/chaos settings right now
// (online: host only — the host's app runs the game).
function canEditGame() {
  if (mode === 'online' && net && net.role !== 'host') return false;
  if (mode === 'bot' && game && game.state && game.state.turn !== botCfg.humanColor && !game.result) return false;
  return true;
}

function computeResult() {
  const key = game.keys[game.keys.length - 1];
  game.result = gameResult(game.state, game.legal, { repetitions: game.keys.filter(k => k === key).length });
}

// Push a new state onto the history. entry: { move?, san?, color?, capturedType?, events }
// `keyed` remembers whether this commit added a position key (only real moves
// do — using an item or firing an event doesn't create a new chess position).
function commit(next, entry) {
  const keyed = !!entry.move;
  const stored = { state: game.state, legal: game.legal, events: next.log, keyed, ...entry };
  game.history.push(stored);
  game.state = next;
  game.legal = legalMoves(next);
  if (mode === 'local' && settings.autoFlipLocal) flipped = next.turn === 'b';
  if (keyed) game.keys.push(positionKey(next, game.legal));
  selected = null; pendingPromo = null;
  reviewIndex = null;          // a new move always returns to the live position
  computeResult();
  // Host: push the new authoritative state to the guest right away.
  if (mode === 'online' && net && net.role === 'host') netSendSync(stored);
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Dice rolls decide whether a move succeeds, so they play BEFORE the move is
// committed (online: the guest plays them too, before the sync arrives).
async function resolveDiceEvents(next, events) {
  let guestDone = null;
  if (mode === 'online' && net && net.role === 'host') {
    guestDone = net.sendResolve(
      { w: next.inventory.w, b: next.inventory.b },
      events.map(e => ({ dice: e.dice })),
    );
  }
  render();
  busy = true;
  try {
    for (const e of events) await showDice(e.dice);
    if (guestDone) await guestDone;
  } finally { busy = false; }
}

// The Item Roulette only changes inventories, so it plays AFTER the move is
// committed and shown on the board (e.g. after Black's 5th move).
async function resolveItemEvents(next, events) {
  let guestDone = null;
  if (mode === 'online' && net && net.role === 'host') {
    guestDone = net.sendResolve(
      { w: next.inventory.w, b: next.inventory.b },
      events.map(e => ({ itemRoll: { w: e.itemRoll.w, b: e.itemRoll.b } })),
    );
  }
  render();
  busy = true;
  try {
    for (const e of events) await resolveItemRoll(next, e, guestDone);
    if (guestDone) await guestDone;
  } finally { busy = false; }
  // Host: sync the updated inventories and the resolved log text to the guest.
  if (mode === 'online' && net && net.role === 'host') netSendStateOnly(next.log);
  render();
  showToasts(events.filter(e => e.kind === 'item' && !e.dice));
  scheduleBot();
}

async function makeMove(m, promoType) {
  let san = moveSAN(game.state, m, promoType, game.legal);
  const mover = game.state.turn;
  const next = playMove(game.state, m, promoType, { chaos: chaosSettings });
  const failed = !!next.lastMove?.failed;
  if (failed) san += ' ✗';
  selected = null; pendingPromo = null;

  // Work out the move's sound before chaos or popups alter anything: did the
  // move itself deliver check? (checked on the plain post-move board)
  const after = failed ? null : applyMove(game.state, m, promoType);
  const givesCheck = !!after && inCheck(after, after.turn);

  const diceEvents = next.log.filter(e => e.dice);
  const itemEvents = next.log.filter(e => e.itemRoll);
  if (diceEvents.length) await resolveDiceEvents(next, diceEvents);
  // dice can make a capture fail, so only count it if the move happened
  const capturedType = m.captured && !failed ? m.captured.type : null;
  const capturedColor = m.captured && !failed ? m.captured.color : null;
  // Work out the board sound(s) & whether the game now ends BEFORE committing,
  // so the same data can ride along in the online sync message to the guest.
  const nextLegal = legalMoves(next);
  const nextKey = positionKey(next, nextLegal);
  const over = !!gameResult(next, nextLegal, { repetitions: game.keys.filter(k => k === nextKey).length + 1 });
  const sounds = moveSoundList(m, failed, givesCheck, over);
  // Hold the bot / board input while the post-move Item Roulette is pending.
  if (itemEvents.length) busy = true;
  commit(next, { move: m, san, color: mover, capturedType, capturedColor, num: game.state.full, sounds });
  for (const s of sounds) playSfx(s);
  render();
  showToasts(next.log.filter(e => !e.dice && !e.itemRoll));
  if (game.result) showResults();
  if (itemEvents.length) {
    // Let the move appear on the board first, then transition into the roulette.
    await delay(300);
    await resolveItemEvents(next, itemEvents);
  }
}

// Board sound names for a move, like on chess.com: one sound per move, in
// priority order: checkmate (check + game-end) → check → promotion → castle →
// capture → move. A move cancelled by a failed dice roll buzzes like an
// illegal attempt. `over` = the move ends the game (mate, draw, king taken).
function moveSoundList(m, failed, givesCheck, over) {
  if (failed) return ['illegal'];
  if (givesCheck) return over ? ['check', 'gameEnd'] : ['check'];
  const primary = m.promo ? 'promote' : m.castle ? 'castle' : m.captured ? 'capture' : 'move';
  return over ? [primary, 'gameEnd'] : [primary];
}

function undo() {
  if (menuOpen || busy || settingsOpen) return;
  if (mode === 'online') return;              // no undo in online matches
  if (!game.history.length) return;
  if (activeDialog) activeDialog.close();
  if (reviewIndex !== null) reviewIndex = null;
  if (mode === 'bot') {
    // Single-player: undo takes back the bot's reply along with your move, so
    // one Undo returns the game to your turn.
    botEpoch++; cancelBotTimer();
    while (game.history.length) {
      const h = game.history.pop();
      game.state = h.state;
      game.legal = h.legal;
      if (h.keyed) game.keys.pop();
      selected = null; pendingPromo = null;
      computeResult();
      if (game.state.turn === botCfg.humanColor && !game.result) break;
    }
    render();
    return;
  }
  const h = game.history.pop();
  game.state = h.state;
  game.legal = h.legal;
  if (h.keyed) game.keys.pop();
  selected = null; pendingPromo = null;
  computeResult();
  if (settings.autoFlipLocal) flipped = game.state.turn === 'b';
  render();
}

function tryMove(m) {
  if (menuOpen || isReviewing()) return;
  if (myColor() !== null && game.state.turn !== myColor()) return;
  if (m.promo && !settings.autoQueen) { pendingPromo = m; selected = null; render(); }
  else submitMove(m, m.promo ? 'q' : undefined);
}

// Play / send a chosen move. Online guests don't run the engine: they send
// the move to the host, who validates it, plays it and syncs the new state.
function submitMove(m, promoType) {
  if (menuOpen || isReviewing()) return;
  pendingPromo = null; selected = null;
  if (mode === 'online' && net && net.role === 'guest') {
    if (!net.sendAction({ t: 'action', a: 'move', fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, promo: m.promo ? (promoType || 'q') : null })) {
      showToasts([{ text: 'The connection is not ready.', kind: 'warn' }]);
      render();
      return;
    }
    busy = true;
    render();
    return;
  }
  makeMove(m, promoType);
}

const findMove = (from, to) =>
  game.legal.find(m => m.fr === from[0] && m.fc === from[1] && m.tr === to[0] && m.tc === to[1]);

// display (row,col) <-> board (row,col); the mapping is its own inverse
const mapSq = (r, c) => (flipped ? [game.state.rows - 1 - r, game.state.cols - 1 - c] : [r, c]);

function squareFromPoint(x, y) {
  const rect = boardEl.getBoundingClientRect();
  if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return null;
  const { rows, cols } = game.state;
  const dc = Math.floor((x - rect.left) / rect.width * cols);
  const dr = Math.floor((y - rect.top) / rect.height * rows);
  return mapSq(dr, dc);
}

function pieceEl(type, color) {
  const el = document.createElement('div');
  el.className = 'piece';
  el.innerHTML = pieceMarkup(type, color);
  return el;
}


// =====================================================================
//  MOVE REVIEW (bot & online games) + PLANNING MARKS (right-click)
// =====================================================================
// reviewIndex: null = live, otherwise the position after this many history
// entries. Local hot-seat games don't use review (Undo covers that).
let reviewIndex = null;
let guestStates = [];      // online guest: local snapshot per history index (index-aligned)
const marks = new Map();   // position index → { arrows: [{fr,fc,tr,tc}], squares: [{r,c}] } (private, never sent online)
let arrowDrag = null;      // { from: [r,c] } while the right button is held on the board

function reviewEnabled() { return mode === 'bot' || (mode === 'online' && !!net); }
function isReviewing() { return reviewIndex !== null && reviewIndex < game.history.length; }
function stateAtIndex(p) {
  if (p >= game.history.length) return game.state;
  if (mode === 'online' && net && net.role === 'guest') return guestStates[p] || null;
  const e = game.history[p];
  return e && e.state ? e.state : null;
}
function viewState() { return isReviewing() ? (stateAtIndex(reviewIndex) || game.state) : game.state; }
function resetReview() { reviewIndex = null; arrowDrag = null; }
function goReview(p) {
  if (!reviewEnabled()) return;
  const n = game.history.length;
  if (p == null || p >= n) reviewIndex = null;
  else reviewIndex = Math.max(0, p);
  if (reviewIndex !== null && !stateAtIndex(reviewIndex)) reviewIndex = null;
  selected = null; pendingPromo = null; endDrag();
  render();
}
function stepReview(d) {
  if (!reviewEnabled()) return;
  const n = game.history.length;
  if (reviewIndex === null) { if (d < 0 && n > 0) goReview(n - 1); return; }
  goReview(reviewIndex + d);
}
function exitReview() { if (reviewIndex !== null) goReview(null); }

// ----- Planning marks: arrows & square highlights (right mouse button) -----
function marksIndex() { return isReviewing() ? reviewIndex : game.history.length; }
function getMarks(idx) {
  let m = marks.get(idx);
  if (!m) { m = { arrows: [], squares: [] }; marks.set(idx, m); }
  return m;
}
function pruneMarks() { while (marks.size > 400) marks.delete(marks.keys().next().value); }
// `color` is null (the accent colour) or 'g' / 'r' / 'b' from Shift / Ctrl / Alt.
// Drawing an existing arrow again removes it; drawing it with a different
// modifier recolours it instead (like Chess.com's arrows).
function toggleArrow(idx, a, b, color) {
  const m = getMarks(idx);
  const c = color || null;
  const i = m.arrows.findIndex(x => x.fr === a[0] && x.fc === a[1] && x.tr === b[0] && x.tc === b[1]);
  if (i >= 0) {
    if ((m.arrows[i].k || null) === c) m.arrows.splice(i, 1);
    else if (c) m.arrows[i].k = c;
    else delete m.arrows[i].k;
  } else {
    const ar = { fr: a[0], fc: a[1], tr: b[0], tc: b[1] };
    if (c) ar.k = c;
    m.arrows.push(ar);
  }
  if (!m.arrows.length && !m.squares.length) marks.delete(idx); else pruneMarks();
}
function toggleSquareMark(idx, a, color) {
  const m = getMarks(idx);
  const c = color || null;
  const i = m.squares.findIndex(x => x.r === a[0] && x.c === a[1]);
  if (i >= 0) {
    if ((m.squares[i].k || null) === c) m.squares.splice(i, 1);
    else if (c) m.squares[i].k = c;
    else delete m.squares[i].k;
  } else {
    const q = { r: a[0], c: a[1] };
    if (c) q.k = c;
    m.squares.push(q);
  }
  if (!m.arrows.length && !m.squares.length) marks.delete(idx); else pruneMarks();
}
function clearMarksAt(idx) { return marks.delete(idx); }

// A knight's move (one square one way, two the other) is drawn as an "L":
// first the two-square leg, then the one-square leg with the arrowhead
// pointing into the target square. Every other move is a straight arrow.
function arrowWaypoints(x1, y1, x2, y2) {
  const ax = Math.abs(x2 - x1), ay = Math.abs(y2 - y1);
  if (Math.abs(ax - 1) < 1e-6 && Math.abs(ay - 2) < 1e-6) return [[x1, y1], [x1, y2], [x2, y2]];
  if (Math.abs(ax - 2) < 1e-6 && Math.abs(ay - 1) < 1e-6) return [[x1, y1], [x2, y1], [x2, y2]];
  return [[x1, y1], [x2, y2]];
}

function arrowSvg(x1, y1, x2, y2, cls) {
  const pts = arrowWaypoints(x1, y1, x2, y2);
  // Like Chess.com: the tail starts near the edge of the source tile (so it
  // doesn't cover the piece there), while the arrowhead ends in the exact
  // centre of the target square.
  const TRIM = 0.32;
  const [ax, ay] = pts[0], [bx0, by0] = pts[1];
  const l0 = Math.hypot(bx0 - ax, by0 - ay);
  if (l0 < 0.14) return '';
  const t0 = Math.min(TRIM, l0 * 0.4);
  const start = [ax + (bx0 - ax) / l0 * t0, ay + (by0 - ay) / l0 * t0];

  const [px0, py0] = pts[pts.length - 2], [tx, ty] = pts[pts.length - 1];
  const dx = tx - px0, dy = ty - py0;
  const len = Math.hypot(dx, dy);
  if (len < 0.14) return '';
  const ux = dx / len, uy = dy / len;
  const tipX = tx, tipY = ty;

  // Trimmed waypoints: start → (corner) → tip.
  const wp = pts.map(p => [p[0], p[1]]);
  wp[0] = start;
  wp[wp.length - 1] = [tipX, tipY];
  const prev = wp[wp.length - 2];
  const lastLen = Math.hypot(tipX - prev[0], tipY - prev[1]);
  if (lastLen < 0.12) return '';

  // Chunky Chess.com-style proportions: wide blocky shaft + big solid head.
  const head = Math.min(0.4, lastLen * 0.62), half = head * 0.68;
  const bx = tipX - ux * head, by = tipY - uy * head;
  const sx = tipX - ux * (head - 0.02), sy = tipY - uy * (head - 0.02);
  const px = -uy, py = ux;
  const f = n => n.toFixed(3);
  const headPts = [[tipX, tipY], [bx + px * half, by + py * half], [bx - px * half, by - py * half]]
    .map(p => f(p[0]) + ',' + f(p[1])).join(' ');
  // Hard mitred corners: knight moves are a sharp "L", never rounded.
  let d = `M ${f(wp[0][0])} ${f(wp[0][1])}`;
  for (let i = 1; i < wp.length - 1; i++) d += ` L ${f(wp[i][0])} ${f(wp[i][1])}`;
  d += ` L ${f(sx)} ${f(sy)}`;
  return `<g class="arrow${cls ? ' ' + cls : ''}"><path d="${d}"/><polygon points="${headPts}"/></g>`;
}

// Draws the current position's marks on the SVG overlay above the board.
// Coordinates are in display space, so the arrows follow the board when it
// is flipped. Nothing is drawn while the right button is still held — the
// arrow appears only when it is released on a target square.
function renderArrows() {
  const svg = $('boardArrows');
  if (!svg) return;
  const s = viewState();
  const rows = s.rows, cols = s.cols;
  svg.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  const m = marks.get(marksIndex());
  const mods = settings.colorArrows;
  const disp = (r, c) => {
    const dr = flipped ? rows - 1 - r : r, dc = flipped ? cols - 1 - c : c;
    return [dc + 0.5, dr + 0.5];
  };
  let html = '';
  if (m) {
    for (const q of m.squares) {
      const [x, y] = disp(q.r, q.c);
      // With modifier colours on, a plain mark follows the accent colour;
      // otherwise plain marks keep their classic red tint.
      const cls = q.k ? ' c-' + q.k : (mods ? ' c-accent' : '');
      html += `<rect class="mark-sq${cls}" x="${(x - 0.46).toFixed(3)}" y="${(y - 0.46).toFixed(3)}" width="0.92" height="0.92" rx="0.1"/>`;
    }
    for (const a of m.arrows) {
      const [x1, y1] = disp(a.fr, a.fc), [x2, y2] = disp(a.tr, a.tc);
      html += arrowSvg(x1, y1, x2, y2, a.k ? 'c-' + a.k : '');
    }
  }
  svg.innerHTML = html;
}

// ----- Rendering ------------------------------------------------------
function render() {
  const reviewing = isReviewing();
  const s = viewState();                  // the position being shown (live or reviewed)
  const last = s.lastMove;
  const checked = [];
  if (inCheck(s, s.turn))
    forEachPiece(s, (p, r, c) => { if (p.color === s.turn && isRoyal(s, p)) checked.push([r, c]); });
  const targets = (!reviewing && selected) ? game.legal.filter(m => m.fr === selected[0] && m.fc === selected[1]) : [];
  const eq = (a, r, c) => a && a[0] === r && a[1] === c;

  // Board sizing: layout + the Board size slider feed CSS variables that both
  // the board column and the side panel's height use. Wide boards (Double
  // Trouble is 16×8) get extra width instead of tiny squares.
  const wide = s.cols > s.rows;
  document.documentElement.dataset.wideBoard = wide ? 'on' : 'off';
  const scale = (settings.boardScale || 100) / 100;
  const narrow = typeof window !== 'undefined' && window.innerWidth <= 1100;
  let base;
  if (settings.layout === 'stacked') base = `calc(min(92vw, 760px, 66vh) * ${scale})`;
  else if (settings.layout === 'focus') base = `calc(min(88vw, 86vh, 1040px) * ${scale})`;
  else if (wide) base = narrow ? `calc(min(94vw, 1040px) * ${scale})` : `calc(min(calc(100vw - 420px), 78vmin * 1.35, 1050px) * ${scale})`;
  else base = `calc(min(78vmin, 760px) * ${scale})`;
  document.documentElement.style.setProperty('--board-base', base);
  const heightFactor = Math.min(1, s.rows / s.cols);
  document.documentElement.style.setProperty('--board-h', heightFactor === 1 ? base : `calc(${base} * ${heightFactor})`);
  $('boardCol').style.width = `calc(${base} * ${Math.min(1, s.cols / s.rows)})`;
  boardEl.style.setProperty('--cols', s.cols);
  boardEl.style.gridTemplateColumns = `repeat(${s.cols}, 1fr)`;
  boardEl.style.gridTemplateRows = `repeat(${s.rows}, 1fr)`;
  boardEl.style.aspectRatio = `${s.cols} / ${s.rows}`;
  boardEl.innerHTML = '';

  for (let dr = 0; dr < s.rows; dr++) {
    for (let dc = 0; dc < s.cols; dc++) {
      const [r, c] = mapSq(dr, dc);
      const tile = s.tiles[r][c];
      const sq = el('div', 'sq ' + ((r + c) % 2 === 0 ? 'l' : 'd'));
      sq.dataset.r = r; sq.dataset.c = c;
      if (tile.void) sq.classList.add('void');
      if (last && (eq(last.from, r, c) || eq(last.to, r, c))) sq.classList.add(last.failed ? 'fail' : 'last');
      if (eq(selected, r, c)) sq.classList.add('sel');
      if (checked.some(k => eq(k, r, c))) sq.classList.add('check');
      if (tile.portal && !tile.void) sq.appendChild(el('div', 'portal'));

      const p = s.board[r][c];
      if (p) {
        const pe = pieceEl(p.type, p.color);
        if (drag && eq(drag.from, r, c)) pe.classList.add('dragging');
        sq.appendChild(pe);
      }
      const t = targets.find(m => m.tr === r && m.tc === c);
      if (t && settings.moveHints) sq.appendChild(el('div', t.captured ? 'ring' : 'dot'));
      if (settings.coordinates) {
        if (dc === 0) sq.appendChild(el('span', 'coord rank', s.rows - r));
        if (dr === s.rows - 1) sq.appendChild(el('span', 'coord file', FILES[c]));
      }
      boardEl.appendChild(sq);
    }
  }

  if (pendingPromo && !reviewing) renderPromo(pendingPromo);
  renderStatus();
  renderPlayers();
  renderTab();
  renderModePill();
  renderPermSplash();
  renderArrows();
  scheduleBot();
}

// Persistent bottom banner for the permanent modifier. It stays hidden while
// the match-start roulette is still spinning/revealing (so the player can't
// see the modifier early) and while the start screen / settings are open.
function renderPermSplash() {
  const box = $('permSplash');
  if (!box) return;
  const s = game && game.state;
  const inst = s && Array.isArray(s.modifiers)
    ? s.modifiers.find(m => m.expiresAt == null && MODIFIERS[m.id] && MODIFIERS[m.id].kind === 'rule')
    : null;
  const visible = !!inst && !permRevealActive && !menuOpen && !settingsOpen;
  document.documentElement.dataset.permBanner = visible ? 'on' : 'off';
  if (!visible) { box.hidden = true; box.innerHTML = ''; box.removeAttribute('title'); return; }
  const def = MODIFIERS[inst.id];
  box.hidden = false;
  box.title = def.description;
  box.innerHTML = '';
  box.append(icon(def.icon || 'auto_awesome', 'fill'),
    el('span', 'perm-banner-label', 'Permanent modifier'),
    el('span', 'perm-banner-name', def.name),
    el('span', 'perm-banner-desc', def.description));
}

function renderPromo(m) {
  const s = game.state;
  const overlay = el('div', 'promo-overlay');
  overlay.addEventListener('pointerdown', e => { e.stopPropagation(); pendingPromo = null; render(); });
  boardEl.appendChild(overlay);

  const [dr, dc] = mapSq(m.tr, m.tc);
  const fromBottom = dr === s.rows - 1;
  const box = el('div', 'promo-box' + (fromBottom ? ' from-bottom' : ''));
  box.style.width = (100 / s.cols) + '%';
  box.style.left = (dc * 100 / s.cols) + '%';
  box.style[fromBottom ? 'bottom' : 'top'] = '0';
  for (const type of pieceDef(m.piece).promotesTo) {
    const cell = el('div');
    cell.title = PIECE_TYPES[type].name;
    cell.appendChild(pieceEl(type, m.piece.color));
    cell.addEventListener('pointerdown', e => { e.stopPropagation(); submitMove(m, type); });
    box.appendChild(cell);
  }
  const cancel = el('div', 'cancel');
  cancel.appendChild(icon('close'));
  cancel.addEventListener('pointerdown', e => { e.stopPropagation(); pendingPromo = null; render(); });
  box.appendChild(cancel);
  boardEl.appendChild(box);
}

function renderStatus() {
  const reviewing = isReviewing();
  const s = viewState();
  statusEl.innerHTML = '';
  statusEl.classList.remove('over', 'check', 'review');
  let ic = 'info', text = '';
  if (reviewing) {
    const movesSoFar = game.history.slice(0, reviewIndex).filter(h => h.move).length;
    const totalMoves = game.history.filter(h => h.move).length;
    text = movesSoFar === 0 ? 'Reviewing the start position' : `Reviewing move ${movesSoFar} of ${totalMoves}`;
    ic = 'history';
    statusEl.classList.add('review');
  } else if (game.result) {
    text = game.result.text;
    ic = game.result.winner ? 'emoji_events' : 'handshake';
    statusEl.classList.add('over');
  } else if (inCheck(s, s.turn)) {
    text = `${colorName(s.turn)} is in check`;
    ic = 'warning';
    statusEl.classList.add('check');
  } else if (mode === 'bot' && s.turn === botCfg.botColor) {
    text = s.secondMove ? 'Bot is thinking… (second move)' : 'Bot is thinking…';
    ic = 'smart_toy';
  } else if (mode === 'bot') {
    text = s.secondMove ? 'Your move — second move (Double Move)' : `Your move (${colorName(s.turn)})`;
    ic = s.secondMove ? 'double_arrow' : 'chess_pawn';
  } else if (mode === 'online' && myColor() !== null && s.turn === myColor()) {
    text = busy ? 'Waiting for the host…' : (s.secondMove ? 'Your move — second move (Double Move)' : `Your move (${colorName(s.turn)})`);
    ic = busy ? 'hourglass_top' : (s.secondMove ? 'double_arrow' : 'chess_pawn');
  } else if (mode === 'online') {
    text = `Waiting for ${colorName(s.turn)}…${s.secondMove ? ' (second move)' : ''}`;
    ic = 'hourglass_top';
  } else {
    text = s.secondMove ? `${colorName(s.turn)} — second move (Double Move)` : `${colorName(s.turn)} to move`;
    ic = s.secondMove ? 'double_arrow' : 'chess_pawn';
  }
  statusEl.append(icon(ic, 'fill'), el('span', null, text));
}

// The small chip in the app bar: mode info, or the online safety code.
function renderModePill() {
  const pill = $('modePill');
  if (!pill) return;
  let ic = '', text = '', title = '';
  if (mode === 'bot') {
    const lv = botCfg.level[0].toUpperCase() + botCfg.level.slice(1);
    ic = 'smart_toy';
    text = `vs Bot · ${lv}`;
    title = `Single-player: you play ${colorName(botCfg.humanColor)}, bot difficulty ${lv}.`;
  } else if (mode === 'online' && net) {
    ic = 'lock';
    text = net.safetyCode ? `Safety code ${net.safetyCode}` : 'Online match';
    title = 'Safety code: both players should see the same number. It is derived from both ends’ encrypted ' +
      'connection fingerprints — if it matches, nobody is in the middle of the connection.';
  } else {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  pill.title = title;
  pill.innerHTML = '';
  pill.append(icon(ic, 'xs'), el('span', null, text));
}

// A player's three item slots. Clicking a filled slot on your own turn (and
// only once per turn) opens the "use item" confirmation.
function itemsEl(color) {
  const s = viewState();
  const inv = chaosOnForMatch() ? (s.inventory?.[color] || []) : [];
  const box = el('div', 'items');
  for (let i = 0; i < MAX_INVENTORY; i++) {
    const id = inv[i];
    if (!id) { box.appendChild(el('span', 'item-slot empty')); continue; }
    const def = ITEMS[id] || { name: id, icon: 'category', description: '' };
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'item-slot filled';
    const usable = chaosOnForMatch() && !menuOpen && !game.result && !busy && !pendingPromo && !drag && !isReviewing() && s.turn === color && !s.itemUsed &&
      (myColor() === null || color === myColor());
    b.disabled = !usable;
    b.title = `${def.name} — ${def.description}` +
      (s.turn === color && s.itemUsed && !game.result ? ' (one item per turn)' : '');
    b.setAttribute('aria-label', `${def.name} item`);
    b.appendChild(icon(def.icon || 'category', 'fill'));
    if (usable) b.addEventListener('click', () => showItemUse(color, i));
    box.appendChild(b);
  }
  return box;
}

// Captured pieces (per capturer) and material balance, up to `upTo` history
// entries (default: the live position) and measured on state `s`.
function capturedInfo(s, upTo) {
  if (!s) s = game.state;
  if (upTo == null) upTo = game.history.length;
  const captured = { w: [], b: [] };
  for (let i = 0; i < upTo && i < game.history.length; i++) {
    const h = game.history[i];
    if (h.capturedType) captured[h.color].push({ type: h.capturedType, color: h.capturedColor || opp(h.color) });
  }
  let material = 0;
  forEachPiece(s, p => { material += (p.color === 'w' ? 1 : -1) * pieceDef(p).value; });
  return { captured, material };
}

// Captured-piece tray for `color` (the pieces they took), plus their material lead.
function capturedTray(color, captured, material) {
  const cap = el('div', 'captured');
  const list = captured[color].slice().sort((a, b) => PIECE_TYPES[a.type].value - PIECE_TYPES[b.type].value);
  list.forEach((piece, i) => {
    const sp = el('span', i > 0 && list[i - 1].type !== piece.type ? 'gap' : '');
    sp.innerHTML = pieceMarkup(piece.type, piece.color);
    cap.appendChild(sp);
  });
  const adv = color === 'w' ? material : -material;
  if (adv > 0) cap.appendChild(el('span', 'adv', '+' + adv));
  return cap;
}

function renderPlayers() {
  const reviewing = isReviewing();
  const s = viewState();
  const { captured, material } = capturedInfo(s, reviewing ? reviewIndex : undefined);

  const bar = (container, color) => {
    container.innerHTML = '';
    container.classList.toggle('to-move', !reviewing && !game.result && s.turn === color);
    const av = el('div', `avatar ${color}`);
    av.innerHTML = pieceMarkup('k', color);
    const info = el('div', 'player-info');
    const name = el('div', 'player-name', colorName(color));
    if (settings.showCaptured) {
      const meta = el('div', 'player-meta');
      meta.appendChild(capturedTray(color, captured, material));
      info.append(name, meta);
    } else {
      info.append(name);
    }
    container.appendChild(av);
    container.appendChild(info);
    if (chaosOnForMatch()) container.appendChild(itemsEl(color));
    if (!reviewing && !game.result && s.turn === color) {
      const pill = el('div', 'turn-pill');
      pill.append(icon('hourglass_top', 'xs'), el('span', null, 'To move'));
      container.appendChild(pill);
    }
  };
  bar($('topBar'), flipped ? 'w' : 'b');
  bar($('bottomBar'), flipped ? 'b' : 'w');
}

// ----- Tabs -----------------------------------------------------------
function renderTab() {
  for (const b of document.querySelectorAll('#tabs .tab'))
    b.classList.toggle('sel', b.dataset.tab === ui.tab);
  for (const name of ['moves', 'modifiers', 'chaos'])
    $('tab-' + name).hidden = name !== ui.tab;
  if (ui.tab === 'moves') renderMoves();
  if (ui.tab === 'modifiers') renderLibrary();
  if (ui.tab === 'chaos') renderChaos();

  const moves = game.history.filter(h => h.move).length;
  const mods = game.state.modifiers.length;
  $('movesBadge').hidden = !moves; $('movesBadge').textContent = moves;
  $('modsBadge').hidden = !mods; $('modsBadge').textContent = mods;
  $('undoBtn').disabled = mode === 'online' || !game.history.length;
  $('newBtn').disabled = !!(mode === 'online' && net && net.role !== 'host');
}

function renderMoves() {
  const body = $('moveBody');
  body.innerHTML = '';
  const h = game.history;
  if (!h.length) {
    const tr = el('tr');
    const td = el('td');
    td.colSpan = 3;
    const empty = el('div', 'empty');
    empty.append(icon('chess', ''), el('div', null, 'No moves yet. White starts.'), el('div', 'hint', settings.clickOnly ? 'Tap a piece, then tap where it should go.' : 'Drag a piece or tap it, then tap where it should go.'));
    td.appendChild(empty);
    tr.appendChild(td); body.appendChild(tr);
  }
  const canReview = reviewEnabled();
  const reviewing = isReviewing();
  let row = null, cur = null;
  const jumpTo = idx => { if (canReview) goReview(idx + 1); };
  h.forEach((entry, idx) => {
    if (entry.move) {
      const num = entry.num != null ? entry.num : (entry.state ? entry.state.full : 0);
      const isWhite = entry.color === 'w';
      if (isWhite || !row || row.num !== num || row.hasBlack) {
        const tr = el('tr');
        const cells = [el('td', 'num', num + (isWhite ? '.' : '...')), el('td', 'mv'), el('td', 'mv')];
        tr.append(...cells);
        body.appendChild(tr);
        row = { num, cells, hasBlack: false, tr };
      }
      const td = row.cells[isWhite ? 1 : 2];
      td.appendChild(el('span', null, entry.san));
      if (!isWhite) row.hasBlack = true;
      if (!reviewing && idx === h.length - 1) cur = td;
      if (canReview) {
        td.classList.add('clickable');
        td.title = 'Show this position';
        td.addEventListener('click', () => jumpTo(idx));
        if (reviewing && idx === reviewIndex - 1) { td.classList.add('rev-cur'); row.tr.classList.add('rev-cur'); }
      }
    } else {
      row = null; // manual actions break the row
    }
    for (const e of entry.events || []) {
      const er = el('tr', 'event ' + (e.kind || ''));
      const td = el('td');
      td.colSpan = 3;
      td.append(icon(eventIcon(e)), el('span', null, e.text));
      er.appendChild(td);
      body.appendChild(er);
      row = null; // the next move starts a fresh row below the event
    }
  });
  if (cur) cur.classList.add('cur');
  renderReviewBar();
  if (game.result) {
    const tr = el('tr');
    const td = el('td', 'score', game.result.winner === 'w' ? '1-0' : game.result.winner === 'b' ? '0-1' : '½-½');
    td.colSpan = 3;
    tr.appendChild(td); body.appendChild(tr);
  }
  const movesEl = $('moves');
  movesEl.scrollTop = movesEl.scrollHeight;
}

// The navigation bar above the move list (bot & online games only).
function renderReviewBar() {
  const bar = $('reviewBar');
  if (!bar) return;
  if (!reviewEnabled()) { bar.hidden = true; return; }
  bar.hidden = false;
  const n = game.history.length;
  const reviewing = isReviewing();
  const pos = reviewing ? reviewIndex : n;
  bar.classList.toggle('reviewing', reviewing);
  const movesSoFar = game.history.slice(0, pos).filter(h => h.move).length;
  const totalMoves = game.history.filter(h => h.move).length;
  $('reviewLabel').textContent = reviewing
    ? (movesSoFar === 0 ? 'Start position' : `Move ${movesSoFar} / ${totalMoves}`)
    : (totalMoves ? `Live · move ${totalMoves}` : 'Live');
  $('revFirst').disabled = !n || pos === 0;
  $('revPrev').disabled = !n || pos === 0;
  $('revNext').disabled = !reviewing || pos >= n;
  $('revLast').disabled = !reviewing;
  $('revLive').disabled = !reviewing;
}

const eventIcon = e => e.icon
  || (e.modifier && MODIFIERS[e.modifier]?.icon ? MODIFIERS[e.modifier].icon : null)
  || { chaos: 'casino', dice: 'casino', manual: 'back_hand', item: 'redeem', expire: 'timer_off', warn: 'warning' }[e.kind]
  || 'auto_awesome';

// Keeps the pre-match chaos controls on the start screen in sync. They only
// act while the start screen is open — mid-game they are ignored, so chaos
// settings can't be changed after a match has begun.
function chaosPaceName(p) { return { calm: 'Calm', normal: 'Normal', wild: 'Wild' }[p] || 'Normal'; }
function syncChaosSetup() {
  const t = $('chaosToggle');
  if (t) t.checked = chaosSettings.enabled;
  const pace = $('chaosPace');
  if (pace) pace.classList.toggle('off', !chaosSettings.enabled);
  for (const b of document.querySelectorAll('#chaosPace button')) b.classList.toggle('sel', b.dataset.pace === chaosSettings.pace);
}

function renderChaos() {
  syncChaosSetup();
  // Chaos settings are locked once the match starts: this tab only reports
  // what was chosen and what is currently in effect.
  const title = $('chaosSummaryTitle'), desc = $('chaosSummaryDesc');
  if (title && desc) {
    const on = chaosOnForMatch();
    if (mode === 'online' && net && net.role === 'guest') {
      if (on) {
        title.textContent = 'Chaos rules: set by the host';
        desc.textContent = 'Locked for this match.';
      } else {
        title.textContent = 'Chaos rules: Off (set by the host)';
        desc.textContent = 'Normal chess — no chaos rules, events, items or permanent modifiers.';
      }
    } else if (!on) {
      title.textContent = 'Chaos mode: Off';
      desc.textContent = 'Normal chess — no chaos rules, events, items, Item Roulette or permanent modifiers.';
    } else {
      title.textContent = 'Chaos mode: On';
      desc.textContent = `Pace: ${chaosPaceName(chaosSettings.pace)} · Chosen before the match — locked for this game.`;
    }
  }
  const s = game.state;
  const box = $('effects');
  box.innerHTML = '';
  if (!s.modifiers.length) {
    box.appendChild(el('span', 'hint', 'Nothing yet — just regular chess.'));
    return;
  }
  for (const inst of s.modifiers) {
    const def = MODIFIERS[inst.id];
    const chip = el('div', 'chip');
    chip.title = def.description;
    chip.appendChild(icon(def.icon || 'bolt', 'xs'));
    chip.appendChild(el('span', null, def.name));
    const left = inst.expiresAt == null ? 'Permanent' : `${inst.expiresAt - s.ply} turn${inst.expiresAt - s.ply === 1 ? '' : 's'}`;
    chip.appendChild(el('span', 'chip-time', left));
    box.appendChild(chip);
  }
}

function renderLibrary() {
  const active = new Set(game.state.modifiers.map(m => m.id));
  // Reference only: rules and events are applied automatically by chaos and
  // can't be added, removed or fired by hand during a game.
  const fill = (container, kind) => {
    container.innerHTML = '';
    for (const def of Object.values(MODIFIERS).filter(d => d.kind === kind)) {
      const row = el('div', 'mod' + (active.has(def.id) ? ' active' : ''));
      const ic = el('div', 'mod-icon');
      ic.appendChild(icon(def.icon || 'extension'));
      const text = el('div', 'mod-text');
      const title = el('div', 'mod-name');
      title.appendChild(el('span', null, def.name));
      if (def.origin) title.appendChild(el('span', 'origin', def.origin));
      if (def.schedule?.label) title.appendChild(el('span', 'origin', def.schedule.label));
      text.append(title, el('div', 'mod-desc', def.description));
      row.append(ic, text);
      if (kind === 'rule' && active.has(def.id)) {
        const badge = el('span', 'mod-state');
        badge.append(icon('bolt', 'xs'), el('span', null, 'Active'));
        row.appendChild(badge);
      }
      container.appendChild(row);
    }
  };
  fill($('ruleList'), 'rule');
  fill($('eventList'), 'event');

  // Items are listed for reference: they can't be applied by hand, only
  // rolled on the Item Roulette and used from a player's inventory.
  const items = $('itemList');
  items.innerHTML = '';
  for (const def of Object.values(ITEMS)) {
    const row = el('div', 'mod');
    const ic = el('div', 'mod-icon');
    ic.appendChild(icon(def.icon || 'category'));
    const text = el('div', 'mod-text');
    const title = el('div', 'mod-name');
    title.appendChild(el('span', null, def.name));
    if (def.origin) title.appendChild(el('span', 'origin', def.origin));
    text.append(title, el('div', 'mod-desc', def.description));
    row.append(ic, text);
    items.appendChild(row);
  }
}

// ----- Dice dialog ----------------------------------------------------
function d20SVG(n) {
  return `<svg viewBox="0 0 100 100"><polygon points="50,4 92,28 92,72 50,96 8,72 8,28" class="die-face"/>
    <polygon points="50,22 78,68 22,68" class="die-inner"/>
    <path d="M50 4 L50 22 M92 28 L78 68 M8 28 L22 68 M50 96 L22 68 M50 96 L78 68 M92 72 L78 68 M8 72 L22 68 M8 28 L50 22 M92 28 L50 22" class="die-edge"/>
    <text x="50" y="59" text-anchor="middle" class="die-num">${n}</text></svg>`;
}

function showDice(d) {
  return new Promise(resolve => {
    const scrim = el('div', 'scrim');
    const card = el('div', 'dialog');
    const die = el('div', 'die rolling');
    const info = el('div');
    const simple = d.bonus === 0 && d.target === 0;
    info.append(el('div', 'dice-math', simple ? `d${d.sides} · even captures, odd fails` : `d${d.sides} + ${d.bonus} vs AC ${d.target}`));
    card.append(el('div', 'dialog-title', d.title), die, info);
    scrim.appendChild(card);
    document.body.appendChild(scrim);

    let done = false;
    const finish = () => { if (done) return; done = true; clearInterval(spin); clearTimeout(t1); clearTimeout(t2); scrim.remove(); resolve(); };
    scrim.addEventListener('pointerdown', finish);
    die.innerHTML = d20SVG(randInt(1, d.sides));
    const spin = setInterval(() => { die.innerHTML = d20SVG(randInt(1, d.sides)); }, 60);
    const t1 = setTimeout(() => {
      clearInterval(spin);
      die.classList.remove('rolling');
      die.classList.add(d.success ? 'hit' : 'miss');
      die.innerHTML = d20SVG(d.roll);
      info.innerHTML = '';
      info.append(
        el('div', 'dice-math', simple
          ? (d.roll === 1 ? 'Rolled 1 — backfires!' : `Rolled ${d.roll} — ${d.roll % 2 === 0 ? 'even' : 'odd'}`)
          : `${d.roll} + ${d.bonus} = ${d.roll + d.bonus}  vs  AC ${d.target}`),
        el('div', 'dice-verdict ' + (d.success ? 'hit' : 'miss'), d.verdict.toUpperCase()),
      );
    }, 800);
    const t2 = setTimeout(finish, 2300);
  });
}

// Flashy single-reel roulette for the permanent modifier rolled at match start.
// `resultId` is a rule modifier id, or null for the special "None" face.
function showPermanentRoulette(resultId, onSelect) {
  const def = permanentModifierDef(resultId) || PERM_NONE;
  let resolveFn;
  const promise = new Promise(r => { resolveFn = r; });
  const scrim = el('div', 'scrim perm-roulette-scrim');
  const card = el('div', 'dialog roulette-dialog perm-roulette-dialog');
  const sparks = el('div', 'perm-sparkles');
  for (const name of ['auto_awesome', 'flare', 'star', 'auto_awesome', 'star']) sparks.appendChild(icon(name, 'fill'));
  const title = el('div', 'dialog-title perm-title');
  title.append(icon('casino', 'fill'), el('span', null, 'Permanent Modifier!'));
  card.append(sparks, title, el('div', 'dialog-sub', 'A rule for the entire match…'));
  const reel = el('div', 'perm-reel');
  const col = el('div', 'roulette-col');
  const win = el('div', 'roulette-window');
  const viewport = el('div', 'roulette-viewport');
  const strip = el('div', 'roulette-strip');
  const faces = [...Object.keys(MODIFIERS).filter(id => MODIFIERS[id].kind === 'rule'), 'none'];
  for (let i = 0; i <= ROULETTE_STEPS; i++) {
    const id = i === ROULETTE_STEPS ? (resultId || 'none') : randomChoice(faces);
    const d = id === 'none' ? PERM_NONE : (MODIFIERS[id] || def);
    const cell = el('div', 'roulette-cell');
    cell.append(icon(d.icon || 'auto_awesome', 'fill'));
    strip.appendChild(cell);
  }
  viewport.appendChild(strip);
  win.append(viewport, el('div', 'roulette-selector'));
  col.appendChild(win);
  reel.appendChild(col);
  const name = el('div', 'roulette-name perm-name', '\u00a0');
  const desc = el('div', 'perm-desc', '');
  card.append(reel, name, desc);
  scrim.appendChild(card);
  document.body.appendChild(scrim);

  const cs = getComputedStyle(win);
  const cellH = parseFloat(cs.getPropertyValue('--rcell')) || strip.firstElementChild.offsetHeight || 120;
  const winH = parseFloat(cs.getPropertyValue('--rwin-h')) || win.offsetHeight || cellH;
  const pad = (winH - cellH) / 2;
  const place = pos => { strip.style.transform = `translate3d(0, ${pad - pos * cellH}px, 0)`; };
  place(0);

  const rouletteMs = playSfx('roulette') ?? ITEM_ROULETTE_MS;
  const spinMs = Math.max(0, rouletteMs - ITEM_DECIDE_OVERLAP_MS);
  const startedAt = performance.now();
  let landed = false, finished = false, raf = 0, safety = 0, autoClose = 0;
  const cleanup = () => {
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(safety); clearTimeout(autoClose);
    scrim.remove();
  };
  const finish = () => { if (finished) return; finished = true; cleanup(); resolveFn(); };
  const cancel = () => { if (finished) return; finished = true; cleanup(); resolveFn(); };
  const land = () => {
    if (landed || finished) return;
    landed = true;
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(safety);
    place(ROULETTE_STEPS);
    col.classList.add('landed');
    card.classList.add('landed');
    name.textContent = def.name;
    desc.textContent = def.description;
    playSfx('decide');
    if (typeof onSelect === 'function') { try { onSelect(resultId || null); } catch (e) {} }
    autoClose = setTimeout(finish, ITEM_DECIDE_MS + 1100);
  };
  const frame = () => {
    if (landed || finished) return;
    const u = Math.min(1, Math.max(0, (performance.now() - startedAt) / spinMs));
    place(u * ROULETTE_STEPS);
    if (u >= 1) { land(); return; }
    raf = requestAnimationFrame(frame);
  };
  scrim.addEventListener('pointerdown', () => { if (landed) finish(); });
  raf = requestAnimationFrame(frame);
  safety = setTimeout(land, spinMs + 150);
  return { promise, cancel };
}

// ----- Item roulette, inventory dialogs & item use --------------------
// Plays the dice rolls and item roulettes logged in `next.log` (in log order)
// before `next` is committed. Item rolls are turned into inventory changes
// here, including the "replace or discard" choice when a box is full.
// Online host: the guest is told to play the same effects; if the guest's box
// is full, their choice comes back over the connection and is applied here too.
async function resolveEffects(next) {
  const effects = next.log.filter(e => e.dice || e.itemRoll);
  if (!effects.length) return;
  let guestDone = null;
  if (mode === 'online' && net && net.role === 'host') {
    guestDone = net.sendResolve(
      { w: next.inventory.w, b: next.inventory.b },
      effects.map(e => e.dice ? { dice: e.dice } : { itemRoll: { w: e.itemRoll.w, b: e.itemRoll.b } }),
    );
  }
  render();
  busy = true;
  try {
    for (const e of effects) {
      if (e.itemRoll) await resolveItemRoll(next, e, guestDone);
      else if (e.dice) await showDice(e.dice);
    }
    if (guestDone) await guestDone; // make sure the guest finished its popups (and chose) first
  } finally { busy = false; }
}

const ROULETTE_STEPS = 48; // how many items scroll past before the winner lands (more = faster)

function rouletteColumn(color, finalId) {
  const col = el('div', 'roulette-col');
  const label = el('div', 'roulette-label');
  label.append(el('span', 'side-dot ' + color), el('span', null, colorName(color)));
  const win = el('div', 'roulette-window');
  const viewport = el('div', 'roulette-viewport');
  const strip = el('div', 'roulette-strip');
  for (let i = 0; i <= ROULETTE_STEPS; i++) {
    const id = i === ROULETTE_STEPS ? finalId : rollItemId();
    const cell = el('div', 'roulette-cell');
    cell.append(icon(ITEMS[id].icon || 'category', 'fill'));
    strip.appendChild(cell);
  }
  viewport.appendChild(strip);
  win.append(viewport, el('div', 'roulette-selector'));
  const name = el('div', 'roulette-name', '\u00a0');
  col.append(label, win, name);
  return { col, strip, win, name, finalId };
}

// Shows the two-reel roulette. It spins at a constant speed for the roulette
// sound's length (minus a tiny overlap), then reveals both items and plays the
// decide sound just before the roulette sound finishes.
function showItemRoulette(roll) {
  return new Promise(resolve => {
    const INTRO_MS = 1050, REEL_IN_MS = 340;
    const scrim = el('div', 'scrim roulette-scrim');
    const card = el('div', 'dialog roulette-dialog item-roulette-dialog intro');

    // Phase 1: compact intro popup (icon + title + animation).
    const intro = el('div', 'roulette-intro');
    const badge = el('div', 'roulette-intro-icon');
    badge.appendChild(icon('redeem', 'fill'));
    intro.append(badge,
      el('div', 'roulette-intro-title', 'Item Roulette!'),
      el('div', 'roulette-intro-sub', 'Both players spin the Item Box!'));

    // Phase 2: the existing two-reel roulette, revealed inside the same card.
    const content = el('div', 'roulette-content');
    content.append(el('div', 'dialog-title', 'Item Roulette'), el('div', 'dialog-sub', 'Both players spin the Item Box!'));
    const colsEl = el('div', 'roulette-cols');
    const cols = [rouletteColumn('w', roll.w), rouletteColumn('b', roll.b)];
    cols.forEach(c => colsEl.appendChild(c.col));
    content.appendChild(colsEl);

    card.append(intro, content);
    scrim.appendChild(card);
    document.body.appendChild(scrim);

    let landed = false, finished = false, raf = 0, safety = 0, autoClose = 0, introTimer = 0, transTimer = 0;
    const cleanup = () => {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(safety); clearTimeout(autoClose); clearTimeout(introTimer); clearTimeout(transTimer);
      scrim.remove();
    };
    const finish = () => { if (finished) return; finished = true; cleanup(); resolve(); };

    const startSpin = () => {
      if (finished) return;
      // Measure the reels from computed layout — not getBoundingClientRect,
      // which is still scaled down while the dialog's open animation runs.
      const geo = cols.map(c => {
        const cs = getComputedStyle(c.win);
        const cellH = parseFloat(cs.getPropertyValue('--rcell')) || c.strip.firstElementChild.offsetHeight || 86;
        const winH = parseFloat(cs.getPropertyValue('--rwin-h')) || c.win.offsetHeight || cellH;
        return { cellH, pad: (winH - cellH) / 2 };
      });
      const place = (i, pos) => {
        cols[i].strip.style.transform = `translate3d(0, ${geo[i].pad - pos * geo[i].cellH}px, 0)`;
      };
      cols.forEach((c, i) => place(i, 0));

      const rouletteMs = playSfx('roulette') ?? ITEM_ROULETTE_MS;
      // The reels finish when the decide sound starts, which is
      // ITEM_DECIDE_OVERLAP_MS before the roulette sound ends.
      const spinMs = Math.max(0, rouletteMs - ITEM_DECIDE_OVERLAP_MS);
      const startedAt = performance.now();

      const land = () => {
        if (landed || finished) return;
        landed = true;
        if (raf) cancelAnimationFrame(raf);
        clearTimeout(safety);
        cols.forEach((c, i) => {
          place(i, ROULETTE_STEPS);
          c.col.classList.add('landed');
          c.name.textContent = ITEMS[c.finalId].name;
        });
        playSfx('decide');
        autoClose = setTimeout(finish, ITEM_DECIDE_MS + 450);
      };
      // Constant speed from start to finish: the reels keep the same pace the
      // whole way through and simply stop on the winning item once the time is up.
      const frame = () => {
        if (landed || finished) return;
        const u = Math.min(1, Math.max(0, (performance.now() - startedAt) / spinMs));
        const pos = u * ROULETTE_STEPS;
        for (let i = 0; i < cols.length; i++) place(i, pos);
        if (u >= 1) { land(); return; }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      // Safety net if requestAnimationFrame is throttled (background tab).
      safety = setTimeout(land, spinMs + 150);
    };

    // Clicking after the reveal closes the popup early; during the intro/spin
    // it stays up so the roll plays out in full.
    scrim.addEventListener('pointerdown', () => { if (landed) finish(); });

    introTimer = setTimeout(() => {
      if (finished) return;
      card.classList.remove('intro');
      card.classList.add('reels');
      transTimer = setTimeout(startSpin, REEL_IN_MS);
    }, INTRO_MS);
  });
}

// Spins the roulette for a logged `itemRoll` event, then puts each rolled
// item into its owner's inventory. A player whose inventory is already full
// chooses an item to replace, or discards the new item.
async function resolveItemRoll(next, ev, guestDone) {
  const roll = ev.itemRoll;
  await showItemRoulette(roll);
  // Online host: wait for the guest to finish their own roulette popup and
  // report their "replace or discard" choice (item: slot index | -1 | null).
  let guestChoice = null;
  if (guestDone) { const msg = await guestDone; guestChoice = msg ? msg.item : null; }
  const parts = [];
  for (const color of ['w', 'b']) {
    const id = roll[color];
    const def = ITEMS[id];
    const inv = next.inventory[color];
    let replaceIndex = null;
    if (inv.length >= MAX_INVENTORY) {
      if (guestDone && color === opp(myColor())) replaceIndex = guestChoice; // guest already chose
      else if (mode === 'bot' && color === botCfg.botColor) replaceIndex = Bot.replaceChoice(inv, id);
      else replaceIndex = await showItemReplace(color, id, inv);
    }
    const before = replaceIndex != null && replaceIndex >= 0 ? inv[replaceIndex] : null;
    const kept = applyItemRoll(next, color, id, replaceIndex);
    if (kept && before == null) parts.push(`${colorName(color)} got ${def.name}`);
    else if (kept) parts.push(`${colorName(color)} swapped out ${ITEMS[before]?.name || 'an item'} for ${def.name}`);
    else parts.push(`${colorName(color)} discarded ${def.name}`);
  }
  ev.text = `Item Roulette: ${parts.join('; ')}.`;
  ev.icon = 'redeem';
  ev.kind = 'item';
  delete ev.itemRoll; // resolved: it's now an ordinary log entry (and toast)
}

// "Item Box full!" dialog: replace one of the held items with the item just
// rolled, or discard the new item. Resolves with the slot index, or -1.
function showItemReplace(color, newId, inv) {
  return new Promise(resolve => {
    const def = ITEMS[newId];
    const scrim = el('div', 'scrim');
    const dlg = el('div', 'dialog item-replace-dialog');
    dlg.appendChild(el('div', 'dialog-title', 'Item Box full!'));
    const sub = el('div', 'dialog-sub');
    sub.append(el('strong', null, colorName(color)), document.createTextNode(' rolled '),
      el('strong', null, def.name), document.createTextNode('. Replace one of these items, or discard the new one.'));
    dlg.appendChild(sub);

    const rolled = el('div', 'rolled-item');
    const big = el('span', 'item-slot filled big');
    big.appendChild(icon(def.icon || 'category', 'fill'));
    rolled.append(big, el('span', 'rolled-name', def.name));
    dlg.appendChild(rolled);

    let finished = false;
    const done = idx => {
      if (finished) return;
      finished = true;
      scrim.remove();
      resolve(idx);
    };
    const list = el('div', 'replace-list');
    inv.forEach((id, i) => {
      const it = ITEMS[id] || { name: id, icon: 'category' };
      const b = el('button', 'replace-opt');
      b.type = 'button';
      b.title = `Replace ${it.name}`;
      const slot = el('span', 'item-slot filled');
      slot.appendChild(icon(it.icon || 'category', 'fill'));
      b.append(slot, el('span', 'replace-name', it.name), icon('swap_horiz', 'replace-go'));
      b.addEventListener('click', () => done(i));
      list.appendChild(b);
    });
    dlg.appendChild(list);
    const discard = el('button', 'btn discard-btn');
    discard.type = 'button';
    discard.append(icon('delete'), el('span', null, 'Discard new item'));
    discard.addEventListener('click', () => done(-1));
    dlg.appendChild(discard);

    scrim.appendChild(dlg);
    document.body.appendChild(scrim);
  });
}

// Confirmation dialog when a player clicks one of the items in their bar.
function showItemUse(color, index) {
  if (!chaosOnForMatch() || busy || game.result || pendingPromo) return;
  const s = game.state;
  const id = s.inventory[color]?.[index];
  const def = id && ITEMS[id];
  if (!def || s.turn !== color || s.itemUsed) return;

  const scrim = el('div', 'scrim');
  const dlg = el('div', 'dialog item-dialog');
  const title = el('div', 'dialog-title');
  title.append(icon(def.icon || 'category', 'fill'), el('span', null, def.name));
  dlg.appendChild(title);
  if (def.origin) dlg.appendChild(el('div', 'item-origin-line', `from ${def.origin}`));
  const art = el('div', 'item-art');
  art.appendChild(icon(def.icon || 'category', 'fill'));
  dlg.appendChild(art);
  dlg.appendChild(el('div', 'item-desc', def.description));

  const actions = el('div', 'dialog-actions');
  const cancel = el('button', 'btn', 'Cancel');
  cancel.type = 'button';
  const use = el('button', 'btn filled');
  use.type = 'button';
  use.append(icon('check'), el('span', null, 'Use item'));
  actions.append(cancel, use);
  dlg.appendChild(actions);
  scrim.appendChild(dlg);
  document.body.appendChild(scrim);

  let closed = false;
  const handle = { close: () => close(false) };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(false); } };
  const close = ok => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    if (activeDialog === handle) activeDialog = null;
    scrim.remove();
    if (ok) performUseItem(color, index);
  };
  document.addEventListener('keydown', onKey);
  activeDialog = handle;
  cancel.addEventListener('click', () => close(false));
  use.addEventListener('click', () => close(true));
  scrim.addEventListener('pointerdown', e => { if (e.target === scrim) close(false); });
}

// Uses the item and commits the result right away. Using an item is a free
// action: the turn stays with the player, who then makes their move.
// Returns true when the item was used (or, for an online guest, sent to the host).
async function performUseItem(color, index) {
  if (!chaosOnForMatch() || menuOpen || settingsOpen || game.result || busy || pendingPromo || isReviewing()) return false;
  // Online guest: ask the host to use it; the host validates & syncs back.
  if (mode === 'online' && net && net.role === 'guest') {
    if (color !== myColor()) return false;
    if (!net.sendAction({ t: 'action', a: 'item', i: index })) {
      showToasts([{ text: 'The connection is not ready.', kind: 'warn' }]);
      return false;
    }
    busy = true;
    render();
    return true;
  }
  const id = game.state.inventory[color]?.[index];
  const def = id && ITEMS[id];
  const next = useItem(game.state, color, index);
  if (!next) {
    showToasts([{ text: `${def ? def.name : 'That item'} can't be used right now.`, kind: 'warn' }]);
    return false;
  }
  await resolveEffects(next);
  commit(next, {});
  render();
  showToasts(next.log.filter(e => !e.dice && !e.itemRoll));
  if (game.result) showResults();
  scheduleBot();
  return true;
}

// ----- Results screen (chess.com-style game over dialog) ---------------
// Turns the engine's result text into a headline and a short reason.
function resultsInfo(r) {
  const t = r.text || '';
  if (t.startsWith('Checkmate')) return { title: 'Checkmate!', sub: `${colorName(r.winner)} wins by checkmate` };
  if (t.includes('captured the queen')) return { title: 'Queen captured!', sub: `${colorName(r.winner)} wins the game` };
  if (t.includes('captured the king')) return { title: 'King captured!', sub: `${colorName(r.winner)} wins the game` };
  if (t.startsWith('Stalemate')) return { title: 'Stalemate', sub: 'Draw — no legal moves' };
  if (t.startsWith('Draw by 50-move')) return { title: 'Draw', sub: 'Fifty-move rule' };
  if (t.startsWith('Draw by insufficient')) return { title: 'Draw', sub: 'Insufficient material' };
  if (t.startsWith('Draw by threefold')) return { title: 'Draw', sub: 'Threefold repetition' };
  return { title: r.winner ? `${colorName(r.winner)} wins` : 'Draw', sub: t };
}

// Small confirmation dialog (used before New Game / Menu can interrupt a game).
function showConfirmDialog({ icon: ic = 'help', title, text, confirmLabel = 'OK', cancelLabel = 'Cancel', onConfirm }) {
  if (activeDialog) activeDialog.close();
  const scrim = el('div', 'scrim confirm-scrim');
  const dlg = el('div', 'dialog confirm-dialog');
  const badge = el('div', 'confirm-badge');
  badge.appendChild(icon(ic));
  dlg.appendChild(badge);
  dlg.appendChild(el('div', 'dialog-title', title));
  dlg.appendChild(el('div', 'dialog-sub', text));
  const actions = el('div', 'dialog-actions');
  const cancel = el('button', 'btn');
  cancel.type = 'button'; cancel.append(icon('close'), el('span', null, cancelLabel));
  const ok = el('button', 'btn filled');
  ok.type = 'button'; ok.append(icon('check'), el('span', null, confirmLabel));
  actions.append(cancel, ok);
  dlg.appendChild(actions);
  scrim.appendChild(dlg);
  document.body.appendChild(scrim);
  let closed = false;
  const handle = { close };
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    if (activeDialog === handle) activeDialog = null;
    scrim.remove();
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  document.addEventListener('keydown', onKey);
  activeDialog = handle;
  scrim.addEventListener('pointerdown', e => { if (e.target === scrim) close(); });
  cancel.addEventListener('click', close);
  ok.addEventListener('click', () => { close(); if (onConfirm) onConfirm(); });
  try { ok.focus(); } catch (e) {}
}

// Shows the game-over dialog: badge, headline, score, both players with their
// result ("Won" / "Lost" / "Draw") and captured pieces, and Review / New Game.
// Review (or a click outside / Escape) closes it so the final board can be
// inspected; New Game starts a fresh match.
function showResults() {
  if (!game.result || activeDialog) return;
  const r = game.result;
  const info = resultsInfo(r);
  const draw = !r.winner;
  const scrim = el('div', 'scrim results-scrim');
  const dlg = el('div', 'dialog results-dialog');

  const badge = el('div', 'results-badge' + (draw ? ' draw' : ''));
  badge.appendChild(icon(draw ? 'handshake' : 'emoji_events', 'fill'));
  dlg.appendChild(badge);
  dlg.appendChild(el('div', 'results-title', info.title));

  const sub = el('div', 'results-sub');
  sub.appendChild(el('span', null, info.sub));
  sub.appendChild(el('span', 'results-dot', '·'));
  sub.appendChild(el('span', 'results-score', r.winner === 'w' ? '1 – 0' : r.winner === 'b' ? '0 – 1' : '½ – ½'));
  dlg.appendChild(sub);

  const { captured, material } = capturedInfo();
  const players = el('div', 'results-players');
  for (const color of ['w', 'b']) {
    const won = r.winner === color, lost = !!r.winner && !won;
    const row = el('div', 'result-row ' + color + (won ? ' win' : lost ? ' lose' : ''));
    const av = el('div', 'avatar ' + color);
    av.innerHTML = pieceMarkup('k', color);
    const text = el('div', 'result-info');
    const meta = el('div', 'result-meta');
    meta.appendChild(capturedTray(color, captured, material));
    text.append(el('div', 'result-name', colorName(color)), meta);
    const tag = el('div', 'result-tag ' + (won ? 'win' : lost ? 'lose' : 'draw'));
    tag.append(icon(won ? 'emoji_events' : lost ? 'close' : 'handshake', 'xs'),
      el('span', null, won ? 'Won' : lost ? 'Lost' : 'Draw'));
    row.append(av, text, tag);
    players.appendChild(row);
  }
  dlg.appendChild(players);

  const actions = el('div', 'dialog-actions results-actions');
  const review = el('button', 'btn');
  review.type = 'button';
  review.append(icon('visibility'), el('span', null, 'Review'));
  const isGuestOnline = mode === 'online' && net && net.role === 'guest';
  const again = el('button', 'btn filled');
  again.type = 'button';
  again.append(icon(isGuestOnline ? 'home' : 'restart_alt'), el('span', null, isGuestOnline ? 'Menu' : 'New Game'));
  actions.append(review, again);
  dlg.appendChild(actions);

  scrim.appendChild(dlg);
  document.body.appendChild(scrim);

  let closed = false;
  const handle = { close };
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    if (activeDialog === handle) activeDialog = null;
    scrim.remove();
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  document.addEventListener('keydown', onKey);
  activeDialog = handle;
  scrim.addEventListener('pointerdown', e => { if (e.target === scrim) close(); });
  review.addEventListener('click', () => {
    close();
    if (reviewEnabled()) { ui.tab = 'moves'; goReview(0); } else render();
  });
  again.addEventListener('click', () => {
    close();
    if (isGuestOnline) openMenu(); else newGame();   // host's New Game restarts both players' board
  });
}


// =====================================================================
//  MODES: start screen, single-player bot, online lobby & net glue
// =====================================================================

// ----- Start screen & lobby panel --------------------------------------
function setSegmented(id, attr, value) {
  for (const b of document.querySelectorAll('#' + id + ' button')) b.classList.toggle('sel', b.dataset[attr] === value);
}
function menuStatus(text, kind) {
  const st = $('lobbyStatus');
  if (!st) return;
  st.textContent = text || '';
  st.className = 'lobby-status' + (kind ? ' ' + kind : '');
}
function menuNotice(text) {
  const n = $('menuNotice');
  if (!n) return;
  n.textContent = text || '';
  n.hidden = !text;
}
function friendlyError(e) {
  const m = e && e.message ? String(e.message) : 'Something went wrong.';
  return m.length > 180 ? m.slice(0, 177) + '…' : m;
}
function stopBot() {
  cancelBotTimer();
  botEpoch++;
  botBusy = false;
}
function closeNet() {
  if (!net) return;
  const n = net;
  net = null;
  try { n.close('leave'); } catch (e) {}
}
function resetLobbyUI() {
  $('hostOffer').value = ''; $('hostAnswer').value = '';
  $('joinOffer').value = ''; $('joinAnswer').value = '';
  $('hostCopyOffer').disabled = true; $('joinCopyAnswer').disabled = true;
  const c = $('hostCreateBtn'); if (c) c.disabled = false;
  menuStatus('');
}
// ----- Remember last setup (optional) ----------------------------------
const SETUP_KEY = 'chaos-last-setup';
function saveLastSetup() {
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify({
      level: botCfg.level, humanColor: botCfg.humanColor,
      chaosEnabled: chaosSettings.enabled, chaosPace: chaosSettings.pace, hostSide: hostSideChoice,
    }));
  } catch (e) {}
}
function applyLastSetupToMenu() {
  if (!settings.rememberSetup || !menuOpen) return;
  let r = null;
  try { r = JSON.parse(localStorage.getItem(SETUP_KEY) || 'null'); } catch (e) { r = null; }
  if (!r || typeof r !== 'object') return;
  if (['easy', 'medium', 'hard'].includes(r.level)) {
    botCfg.level = r.level;
    setSegmented('botLevel', 'level', r.level);
  }
  if (r.humanColor === 'w' || r.humanColor === 'b') {
    botCfg.humanColor = r.humanColor;
    botCfg.botColor = opp(r.humanColor);
    setSegmented('botSide', 'side', r.humanColor);
  }
  if (typeof r.chaosEnabled === 'boolean') chaosSettings.enabled = r.chaosEnabled;
  if (['calm', 'normal', 'wild'].includes(r.chaosPace)) chaosSettings.pace = r.chaosPace;
  if (r.hostSide === 'w' || r.hostSide === 'b') hostSideChoice = r.hostSide;
  syncChaosSetup();
}
function openMenu() {
  cancelPermanentReveal();
  stopBot();
  closeNet();
  if (activeDialog) activeDialog.close();
  if (settingsOpen) closeSettings();
  resetReview(); arrowDrag = null;
  setFocusPanel(false);
  pendingPromo = null; selected = null; endDrag();
  busy = false;
  menuOpen = true;
  guestChaosOn = null;
  matchPermanentRoll = undefined;
  syncTitlebar();
  mode = 'local';          // the board underneath returns to plain local defaults
  flipped = false;
  $('menuScreen').hidden = false;
  $('menuMain').hidden = false;
  $('lobbyPanel').hidden = true;
  resetLobbyUI();
  applyLastSetupToMenu();
  syncChaosSetup();
  render();
  menuNotice('');
}
function closeMenu() {
  menuOpen = false;
  $('menuScreen').hidden = true;
  syncTitlebar();
}
function startLocalGame() {
  stopBot(); closeNet();
  mode = 'local'; flipped = false;
  saveLastSetup();
  menuNotice('');
  closeMenu();
  newGame();
}
function startBotGame() {
  closeNet();
  mode = 'bot';
  botCfg.humanColor = ($('botSide').querySelector('.sel') || {}).dataset?.side === 'b' ? 'b' : 'w';
  botCfg.botColor = opp(botCfg.humanColor);
  botCfg.level = ($('botLevel').querySelector('.sel') || {}).dataset?.level || 'medium';
  flipped = botCfg.humanColor === 'b';
  botEpoch++; cancelBotTimer();
  saveLastSetup();
  menuNotice('');
  closeMenu();
  newGame();
  scheduleBot();
}
function showLobby(kind) {
  lobbyKind = kind;
  closeNet();
  menuNotice('');
  $('menuMain').hidden = true;
  $('lobbyPanel').hidden = false;
  $('lobbyTitle').textContent = kind === 'host' ? 'Host a Game' : 'Join a Game';
  $('hostLobby').hidden = kind !== 'host';
  $('joinLobby').hidden = kind !== 'join';
  resetLobbyUI();
  if (kind === 'host') {
    setSegmented('hostSide', 'side', hostSideChoice);
    menuStatus('Create an invite code, send it to your friend, then paste their reply code below and press Connect.', '');
  } else {
    menuStatus('Paste the invite code your friend sent you, then send them the reply code you get.', '');
  }
}
function backToMainMenuPanel() {
  closeNet();
  $('lobbyPanel').hidden = true;
  $('menuMain').hidden = false;
  resetLobbyUI();
}
async function copyCode(text, btn) {
  if (!text) return;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { ok = false; }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.focus(); ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (e) { ok = false; }
  }
  const label = btn.querySelector('span:not(.ms)');
  const old = label ? label.textContent : '';
  if (label) label.textContent = ok ? 'Copied!' : 'Press Ctrl+C to copy';
  setTimeout(() => { if (label) label.textContent = old; }, 1600);
}

// ----- Online: host & guest glue ---------------------------------------
function onlineClosed(n, reason) {
  if (net !== n) return;
  net = null;
  const wasInGame = mode === 'online' && !menuOpen;
  busy = false;
  if (wasInGame) {
    // The match cannot continue: back to the menu with a notice.
    openMenu();
    menuNotice((reason || 'The connection closed.') + ' You are back at the menu.');
    return;
  }
  // Still in the lobby: show the reason so the player can try again.
  menuStatus(reason || 'The connection closed.', 'error');
  if (lobbyKind === 'host') {
    $('hostCopyOffer').disabled = !$('hostOffer').value;
    $('hostCreateBtn').disabled = false;
  }
}

async function hostCreateCode() {
  closeNet();
  $('hostAnswer').value = '';
  $('hostCopyOffer').disabled = true;
  $('hostOffer').value = '';
  const btn = $('hostCreateBtn'); btn.disabled = true;
  menuStatus('Creating your invite code…', '');
  const n = new ONLINE.Net('host', {
    onStatus: (text, kind) => { if (net === n && lobbyKind === 'host') menuStatus(text, kind); },
    onClose: reason => onlineClosed(n, reason),
    onOpen: code => {
      if (net !== n) return;
      menuStatus(code ? `Connected! Safety code: ${code} — check that it matches your friend’s screen.` : 'Connected!', 'ok');
    },
    onHello: () => { if (net === n) hostBeginMatch(n); },
    onAction: a => { if (net === n) hostHandleAction(n, a); },
  });
  net = n;
  try {
    const code = await n.createOfferCode();
    if (net !== n) return;
    $('hostOffer').value = code;
    $('hostCopyOffer').disabled = false;
    btn.disabled = false;
    menuStatus('Invite code ready. Send it to your friend, then paste their reply code below and press Connect.', 'info');
  } catch (e) {
    if (net === n) closeNet();
    btn.disabled = false;
    menuStatus('Couldn’t create an invite code: ' + friendlyError(e), 'error');
  }
}

async function hostConnect() {
  const n = net;
  if (!n || n.role !== 'host') { menuStatus('Create an invite code first.', 'error'); return; }
  const code = $('hostAnswer').value;
  if (!code.trim()) { menuStatus('Paste the reply code your friend sent you first.', 'error'); return; }
  const btn = $('hostConnectBtn'); btn.disabled = true;
  try {
    await n.acceptAnswerCode(code);
    if (net === n) menuStatus('Connecting to your friend…', 'info');
  } catch (e) {
    if (net === n) menuStatus('Couldn’t connect: ' + friendlyError(e), 'error');
  } finally { btn.disabled = false; }
}

function hostBeginMatch(n) {
  if (net !== n || !n.open) return;
  mode = 'online';
  hostColor = hostSideChoice === 'b' ? 'b' : 'w';
  guestColor = opp(hostColor);
  flipped = hostColor === 'b';
  saveLastSetup();
  menuNotice('');
  closeMenu();
  newGame();                          // fresh board; newGame sends the full sync to the guest
  showToasts([{ text: n.safetyCode
    ? `Connected — safety code ${n.safetyCode}. Both players should see the same number.`
    : 'Connected!', kind: 'info', icon: 'lock' }]);
}

async function joinCreateReply() {
  const code = $('joinOffer').value;
  if (!code.trim()) { menuStatus('Paste the invite code the host sent you first.', 'error'); return; }
  closeNet();
  $('joinAnswer').value = '';
  $('joinCopyAnswer').disabled = true;
  const btn = $('joinCreateBtn'); btn.disabled = true;
  menuStatus('Reading the invite code…', '');
  const n = new ONLINE.Net('guest', {
    onStatus: (text, kind) => { if (net === n && lobbyKind === 'join') menuStatus(text, kind); },
    onClose: reason => onlineClosed(n, reason),
    onOpen: () => { if (net === n) { try { n.sendHello(); } catch (e) {} } },
    onSync: sync => { if (net === n) guestApplySync(n, sync); },
    onResolve: res => { if (net === n) guestHandleResolve(n, res); },
  });
  net = n;
  try {
    const reply = await n.acceptOfferCode(code);
    if (net !== n) return;
    $('joinAnswer').value = reply;
    $('joinCopyAnswer').disabled = false;
    menuStatus('Reply code ready. Send it to the host — you’ll connect as soon as they paste it in.', 'info');
  } catch (e) {
    if (net === n) closeNet();
    menuStatus('Couldn’t use that code: ' + friendlyError(e), 'error');
  } finally { btn.disabled = false; }
}

// One log/toast entry in the compact wire format (no itemRoll/dice internals
// beyond what the guest needs to display).
function compactLogEntry(e) {
  const o = { text: e.text };
  if (e.kind !== undefined) o.kind = e.kind;
  if (e.icon !== undefined) o.icon = e.icon;
  if (e.modifier !== undefined) o.modifier = e.modifier;
  if (e.dice !== undefined) o.dice = e.dice;
  return o;
}
// Compact history entry sent from host to guest (no state snapshots).
function compactHistEntry(entry) {
  return {
    move: !!entry.move,
    san: entry.san || '',
    color: entry.color || null,
    capturedType: entry.capturedType || null,
    capturedColor: entry.capturedColor || null,
    num: entry.num != null ? entry.num : (entry.state && entry.state.full != null ? entry.state.full : null),
    events: (entry.events || []).map(compactLogEntry),
  };
}
function histEntryFromSync(e) {
  return { move: e.move, san: e.san, color: e.color, capturedType: e.capturedType,
    capturedColor: e.capturedColor || null, num: e.num, events: e.events, keyed: false };
}
function netResult() {
  return game.result ? { winner: game.result.winner ?? null, text: game.result.text } : null;
}
// State in the wire format: log entries are compacted so unresolved
// itemRoll payloads (which the guest gets separately via a resolve message)
// never leak into the validated state snapshot.
function wireState() {
  return { ...game.state, log: (game.state.log || []).map(compactLogEntry) };
}
// Host → guest: incremental sync after an action (called from commit()).
function netSendSync(entry) {
  if (!(mode === 'online' && net && net.role === 'host')) return;
  if (!entry) { netSendFullSync(); return; }
  net.sendSync({
    t: 'sync', full: false, state: wireState(),
    entries: [compactHistEntry(entry)],
    result: netResult(),
    sounds: Array.isArray(entry.sounds) ? entry.sounds.slice(0, 3) : [],
  });
}
// Host → guest: current state only (no new history entry) — used to release
// the guest when an item turned out to be unusable, and to deliver the
// resolved inventories/log after an Item Roulette.
function netSendStateOnly(tailEvents) {
  if (!(mode === 'online' && net && net.role === 'host')) return;
  const msg = { t: 'sync', full: false, state: wireState(), entries: [], result: netResult(), sounds: [] };
  if (Array.isArray(tailEvents)) msg.tailEvents = tailEvents.map(compactLogEntry);
  net.sendSync(msg);
}
// Host → guest: whole-match snapshot (new game / rematch).
function netSendFullSync() {
  if (!(mode === 'online' && net && net.role === 'host')) return;
  const msg = {
    t: 'sync', full: true, state: wireState(),
    entries: game.history.map(compactHistEntry),
    result: netResult(), sounds: [], yourColor: guestColor,
    chaos: !!chaosSettings.enabled,
  };
  if (matchPermanentRoll !== undefined) msg.permanent = matchPermanentRoll;
  net.sendSync(msg);
}

// Host: the guest asked to play a move or use an item. Only the guest's own
// legal actions on the guest's turn are accepted; anything else is a protocol
// error and closes the connection.
function hostHandleAction(n, a) {
  if (net !== n || n.role !== 'host' || mode !== 'online') return;
  if (busy) return; // an action is already resolving; its sync will re-sync the guest
  const invalid = () => { try { n._protocolError(); } catch (e) { onlineClosed(n, 'Protocol error — the connection was closed for safety.'); } };
  if (game.result || game.state.turn !== guestColor) { invalid(); return; }
  if (a.a === 'move') {
    const m = game.legal.find(x => x.fr === a.fr && x.fc === a.fc && x.tr === a.tr && x.tc === a.tc);
    if (!m) { invalid(); return; }
    if (m.promo) {
      const list = pieceDef(m.piece).promotesTo || [];
      if (!a.promo || !list.includes(a.promo)) { invalid(); return; }
      makeMove(m, a.promo);
    } else {
      if (a.promo) { invalid(); return; }
      makeMove(m);
    }
  } else if (a.a === 'item') {
    const invLen = (game.state.inventory[guestColor] || []).length;
    if (a.i >= invLen || game.state.itemUsed) { invalid(); return; }
    Promise.resolve(performUseItem(guestColor, a.i)).then(used => {
      // The item turned out to be unusable (e.g. it would leave a king in
      // check). Nothing was committed, so re-sync the guest to release them.
      if (!used && net === n) netSendStateOnly();
    });
  } else invalid();
}

// Guest: the host sent authoritative state. Validated by ONLINE already; we
// rebuild the local game objects from it and render.
function guestApplySync(n, sync) {
  if (net !== n || n.role !== 'guest') return;
  let legal;
  try { legal = legalMoves(sync.state); } catch (e) { try { n._protocolError(); } catch (e2) {} return; }
  const entering = !(mode === 'online' && !menuOpen);
  if (sync.full) {
    if (activeDialog) activeDialog.close();
    mode = 'online';
    guestColor = sync.yourColor;
    hostColor = opp(guestColor);
    flipped = guestColor === 'b';
    menuNotice('');
    closeMenu();
    resetReview(); marks.clear();
    guestStates = [sync.state];
    game = {
      state: sync.state, legal, keys: [positionKey(sync.state, legal)], result: sync.result,
      history: sync.entries.map(histEntryFromSync),
    };
    selected = null; pendingPromo = null;
    cancelPermanentReveal();
    guestChaosOn = sync.chaos !== false;
    const hasPermField = Object.prototype.hasOwnProperty.call(sync, 'permanent');
    const permField = hasPermField ? sync.permanent : undefined;
    matchPermanentRoll = permField;
    const permRevealId = hasPermField ? (permField === 'none' ? null : permField) : permanentModifierInState(sync.state);
    const doReveal = hasPermField || permRevealId != null;
    busy = doReveal;
    ui.tab = 'moves';          // new game: always start on the Moves tab
    permRevealActive = doReveal;
    render();
    if (entering) {
      showToasts([{ text: n.safetyCode
        ? `Connected — safety code ${n.safetyCode}. Both players should see the same number.`
        : 'Connected!', kind: 'info', icon: 'lock' }]);
    }
    if (game.result) showResults();
    if (doReveal) playPermanentReveal(permRevealId);
    return;
  }
  if (mode !== 'online' || menuOpen) return;
  const added = sync.entries.length;
  const hadDT = hasDoubleTrouble(game.state);
  const nowDT = hasDoubleTrouble(sync.state);
  const expandFrom = (!hadDT && nowDT) ? boardEl.getBoundingClientRect() : null;
  for (const e of sync.entries) game.history.push(histEntryFromSync(e));
  for (let i = 0; i < added; i++) guestStates.push(sync.state);   // local snapshots for move review
  if (added > 0) { reviewIndex = null; arrowDrag = null; }       // a new move returns to live
  game.state = sync.state;
  game.legal = legal;
  game.keys = [positionKey(sync.state, legal)];
  game.result = sync.result;
  selected = null; pendingPromo = null;
  busy = permRevealActive ? true : false;   // keep the board locked while the permanent roulette is still up
  let tailEvents = null;
  if (added === 0 && Array.isArray(sync.tailEvents) && game.history.length) {
    // Post-roulette update: the move is already on the board; replace the
    // last history entry's placeholder event with the resolved text.
    const last = game.history[game.history.length - 1];
    last.events = sync.tailEvents;
    tailEvents = sync.tailEvents;
  }
  for (const s of sync.sounds || []) if (typeof s === 'string' && SFX_FILES[s] && s !== 'roulette' && s !== 'decide') playSfx(s);
  render();
  const newEvents = [];
  for (const e of sync.entries) for (const ev of e.events || []) newEvents.push(ev);
  showToasts(newEvents.filter(e => !e.dice && !e.itemRoll));
  if (tailEvents) showToasts(tailEvents.filter(e => e.kind === 'item' && !e.dice));
  if (expandFrom) animateBoardExpansion(expandFrom);
  if (game.result) showResults();
}

// Guest: the host asked us to play out dice / roulette effects (to see the
// same animations) and, if our box is full, to choose what to replace.
async function guestHandleResolve(n, res) {
  if (net !== n || n.role !== 'guest') return;
  busy = true;
  render();
  let itemChoice = null;
  try {
    for (const eff of res.effects) {
      if (eff.itemRoll) {
        const roll = eff.itemRoll;
        await showItemRoulette(roll);
        const me = guestColor;
        if (res.inv[me].length >= MAX_INVENTORY) itemChoice = await showItemReplace(me, roll[me], res.inv[me]);
      } else if (eff.dice) {
        await showDice(eff.dice);
      }
    }
    n.sendChoice({ item: itemChoice });
  } catch (e) {
    try { n.sendChoice({ item: null }); } catch (e2) {}
  }
  // Stay busy until the host's sync arrives.
}

// ----- Single-player bot: scheduling & engines ---------------------------
let botTimer = 0, botBusy = false, botEpoch = 0;
function cancelBotTimer() { if (botTimer) { clearTimeout(botTimer); botTimer = 0; } }
function botLevelCfg() { return Bot.LEVELS[botCfg.level] || Bot.LEVELS.medium; }
function scheduleBot() {
  cancelBotTimer();
  if (mode !== 'bot' || menuOpen || !game || game.result || busy || botBusy || pendingPromo) return;
  if (game.state.turn !== botCfg.botColor) return;
  botTimer = setTimeout(() => { botTimer = 0; runBotTurn().catch(() => {}); }, 650);
}

// Built-in engine worker (falls back to the main thread if workers are not
// available, e.g. a browser opening the page from a file:// URL).
let botWorker = null, botWorkerBroken = false, botWorkerPending = new Map(), botReqId = 0;
function botWorkerRequest(cmd, payload, timeoutMs) {
  if (botWorkerBroken) return Promise.reject(new Error('no worker'));
  if (!botWorker) {
    if (typeof Worker === 'undefined') { botWorkerBroken = true; return Promise.reject(new Error('no worker')); }
    try {
      botWorker = new Worker(ASSET_BASE + 'js/bot-worker.js');
      botWorker.onmessage = ev => {
        const msg = ev.data || {};
        const p = botWorkerPending.get(msg.id);
        if (!p) return;
        botWorkerPending.delete(msg.id);
        if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error || 'bot error'));
      };
      botWorker.onerror = () => {
        botWorkerBroken = true;
        for (const p of botWorkerPending.values()) p.reject(new Error('bot worker failed'));
        botWorkerPending.clear();
        try { botWorker.terminate(); } catch (e) {}
        botWorker = null;
      };
    } catch (e) { botWorkerBroken = true; botWorker = null; return Promise.reject(e); }
  }
  return new Promise((resolve, reject) => {
    const id = ++botReqId;
    const timer = setTimeout(() => {
      botWorkerPending.delete(id);
      reject(new Error('bot timeout'));
    }, timeoutMs || 6000);
    botWorkerPending.set(id, {
      resolve: v => { clearTimeout(timer); resolve(v); },
      reject: e => { clearTimeout(timer); reject(e); },
    });
    try { botWorker.postMessage({ id, cmd, ...payload }); }
    catch (e) { clearTimeout(timer); botWorkerPending.delete(id); reject(e); }
  });
}
// The built-in engine runs directly on the main thread as a fallback.
function botMainThread(cmd, payload) {
  try {
    return cmd === 'move' ? Bot.chooseMove(payload.state, payload.color, payload.level)
      : Bot.chooseItem(payload.state, payload.color, payload.level);
  } catch (e) { return null; }
}

// Stockfish (WASM) in its own worker, used only on plain 8×8 positions with
// no modifiers (Bot.cleanFen). If it fails to load or time out, the built-in
// engine takes over silently.
let sfWorker = null, sfStart = null, sfReady = false, sfBroken = false, sfBusy = null, sfChain = Promise.resolve();
function sfSend(cmd) { try { if (sfWorker) sfWorker.postMessage(cmd); } catch (e) {} }
function ensureStockfish() {
  if (sfBroken) return Promise.reject(new Error('stockfish unavailable'));
  if (sfReady) return Promise.resolve();
  if (sfStart) return sfStart;
  sfStart = new Promise((resolve, reject) => {
    if (typeof Worker === 'undefined') { sfBroken = true; reject(new Error('no worker')); return; }
    let settled = false;
    const fail = err => {
      if (settled) return;
      settled = true;
      sfBroken = true;
      if (sfBusy) { const b = sfBusy; sfBusy = null; b.reject(err); }
      try { if (sfWorker) sfWorker.terminate(); } catch (e) {}
      sfWorker = null;
      reject(err);
    };
    try { sfWorker = new Worker(ASSET_BASE + 'assets/vendor/stockfish/stockfish.wasm.js'); }
    catch (e) { fail(e); return; }
    const to = setTimeout(() => fail(new Error('stockfish start timeout')), 5000);
    sfWorker.onmessage = ev => {
      const line = typeof ev.data === 'string' ? ev.data : '';
      if (!line) return;
      if (line === 'uciok') {
        if (settled) return;
        settled = true; clearTimeout(to); sfReady = true; resolve();
        return;
      }
      if (line.startsWith('bestmove')) {
        const mv = line.split(/\s+/)[1] || '(none)';
        if (sfBusy) { const b = sfBusy; sfBusy = null; b.resolve(mv); }
      }
    };
    sfWorker.onerror = () => fail(new Error('stockfish failed'));
    sfSend('uci');
  });
  return sfStart;
}
function sfThink(fen, cfg) {
  const run = () => ensureStockfish().then(() => new Promise((resolve, reject) => {
    if (!sfWorker) { reject(new Error('no stockfish')); return; }
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true; sfBusy = null; sfBroken = true;
      try { if (sfWorker) sfWorker.terminate(); } catch (e) {}
      sfWorker = null;
      reject(new Error('stockfish timeout'));
    }, cfg.sfTime + 3500);
    sfBusy = {
      resolve: mv => { if (done) return; done = true; clearTimeout(timer); resolve(mv); },
      reject: e => { if (done) return; done = true; clearTimeout(timer); reject(e); },
    };
    try {
      sfSend('setoption name Skill Level value ' + Math.max(0, Math.min(20, cfg.sfSkill | 0)));
      sfSend('position fen ' + fen);
      sfSend('go movetime ' + Math.max(50, cfg.sfTime | 0));
    } catch (e) { done = true; clearTimeout(timer); sfBusy = null; reject(e); }
  }));
  const p = sfChain.then(run, run);
  sfChain = p.then(() => {}, () => {});
  return p;
}

// One bot turn: maybe use an item first (free action), then play a move.
// Stockfish picks the move on clean standard positions (hybrid); the built-in
// engine — which understands every chaos rule — handles everything else.
async function runBotTurn() {
  if (mode !== 'bot' || menuOpen || busy || game.result) return;
  if (game.state.turn !== botCfg.botColor) return;
  botBusy = true;
  const epoch = botEpoch;
  const color = botCfg.botColor, level = botCfg.level;
  try {
    const cfg = Bot.LEVELS[level] || Bot.LEVELS.medium;
    // 1. Item decision.
    let itemIndex = -1;
    try { itemIndex = await botWorkerRequest('item', { state: game.state, color, level }, 3500); }
    catch (e) { itemIndex = botMainThread('item', { state: game.state, color, level }); }
    if (epoch !== botEpoch || mode !== 'bot' || menuOpen) return;
    if (Number.isInteger(itemIndex) && itemIndex >= 0 && itemIndex < 3 && !busy && !game.result &&
        game.state.turn === color && !game.state.itemUsed) {
      await performUseItem(color, itemIndex);       // uses the item, commits, renders
      if (epoch !== botEpoch || mode !== 'bot' || menuOpen) return;
    }
    // 2. Move decision.
    if (busy) return;
    if (game.result || game.state.turn !== color || menuOpen) return;
    const legal = game.legal;
    if (!legal.length) return;
    let chosen = null, promoType = undefined;
    const fen = Bot.cleanFen(game.state);
    if (fen && !sfBroken) {
      try {
        const uci = await sfThink(fen, cfg);
        const parsed = Bot.fromUci(legal, uci);
        if (parsed) { chosen = parsed.move; promoType = parsed.promoType; botStats.sf++; }
      } catch (e) { /* fall through to the built-in engine */ }
    }
    if (epoch !== botEpoch || mode !== 'bot' || menuOpen) return;
    if (!chosen) {
      let res = null;
      try { res = await botWorkerRequest('move', { state: game.state, color, level }, cfg.timeMs + 6000); }
      catch (e) { res = null; }
      if (!res) res = botMainThread('move', { state: game.state, color, level });
      if (res) {
        const m = legal.find(x => x.fr === res.fr && x.fc === res.fc && x.tr === res.tr && x.tc === res.tc);
        if (m) { chosen = m; promoType = m.promo ? (res.promo || 'q') : undefined; botStats.builtin++; }
      }
    }
    if (!chosen) { chosen = legal[Math.floor(Math.random() * legal.length)]; promoType = chosen.promo ? 'q' : undefined; botStats.builtin++; }
    if (epoch !== botEpoch || mode !== 'bot' || menuOpen || busy || game.result) return;
    await makeMove(chosen, promoType);
  } finally {
    botBusy = false;
    scheduleBot();
  }
}

// ----- Snackbars (toasts) ---------------------------------------------
function showToasts(events) {
  const box = $('toasts');
  events.forEach((e, i) => {
    const t = el('div', 'toast ' + (e.kind || ''));
    t.append(icon(eventIcon(e)), el('span', null, e.text));
    t.style.animationDelay = (i * 0.15) + 's, ' + (3.4 + i * 0.4) + 's';
    box.appendChild(t);
    setTimeout(() => t.remove(), 4400 + i * 400);
  });
}

// ----- Input: click & drag --------------------------------------------
let ghost = null, hoverEl = null;

function setHover(sq) {
  if (hoverEl) hoverEl.classList.remove('hover');
  hoverEl = sq ? boardEl.querySelector(`.sq[data-r="${sq[0]}"][data-c="${sq[1]}"]`) : null;
  if (hoverEl) hoverEl.classList.add('hover');
}

function endDrag() {
  if (ghost) { ghost.remove(); ghost = null; }
  document.body.classList.remove('grabbing');
  setHover(null);
  drag = null;
}

boardEl.addEventListener('pointerdown', e => {
  if (e.button !== 0 || menuOpen || settingsOpen) return;
  // A left click on the board clears the planning marks for this position.
  if (clearMarksAt(marksIndex())) renderArrows();
  if (isReviewing() || pendingPromo || game.result || busy) return;
  if (myColor() !== null && game.state.turn !== myColor()) return; // not your turn (bot / online)
  const sq = squareFromPoint(e.clientX, e.clientY);
  if (!sq) return;
  e.preventDefault();

  // Click-to-move onto a highlighted square
  if (selected) {
    const m = findMove(selected, sq);
    if (m) { tryMove(m); return; }
  }

  const p = game.state.board[sq[0]][sq[1]];
  if (p && p.color === game.state.turn) {
    const wasSelected = selected && selected[0] === sq[0] && selected[1] === sq[1];
    if (settings.clickOnly) {
      // Click-to-move only: select (or deselect) the piece, never start a drag.
      selected = wasSelected ? null : sq;
      render();
      return;
    }
    if (ghost) ghost.remove(); // safety: never leave a stale drag ghost behind
    selected = sq;
    drag = { from: sq, wasSelected };
    boardEl.setPointerCapture(e.pointerId);

    const size = boardEl.getBoundingClientRect().width / game.state.cols;
    ghost = pieceEl(p.type, p.color);
    ghost.id = 'ghost';
    ghost.style.width = ghost.style.height = size + 'px';
    ghost.style.left = e.clientX + 'px';
    ghost.style.top = e.clientY + 'px';
    document.body.appendChild(ghost);
    document.body.classList.add('grabbing');
    render();
    setHover(sq);
  } else {
    selected = null;
    render();
  }
});

boardEl.addEventListener('pointermove', e => {
  if (!drag || !ghost) return;
  ghost.style.left = e.clientX + 'px';
  ghost.style.top = e.clientY + 'px';
  setHover(squareFromPoint(e.clientX, e.clientY));
});

boardEl.addEventListener('pointerup', e => {
  if (!drag) return;
  const d = drag;
  const sq = squareFromPoint(e.clientX, e.clientY);
  endDrag();
  if (sq && (sq[0] !== d.from[0] || sq[1] !== d.from[1])) {
    const m = findMove(d.from, sq);
    if (m) { tryMove(m); return; }
    playSfx('illegal'); // dropped somewhere the piece can't go
  } else if (sq && d.wasSelected) {
    selected = null; // clicking a selected piece again deselects it
  }
  render();
});

boardEl.addEventListener('pointercancel', () => { if (drag) { endDrag(); render(); } });

// Right mouse button: hold on a square, release on another square to draw
// the arrow (nothing is drawn until the button is released, like Chess.com);
// release on the same square to toggle a red highlight square. Private
// planning marks — they stay on this screen (never sent to an online
// opponent) and are remembered per position, so they survive stepping
// through the move review.
boardEl.addEventListener('contextmenu', e => e.preventDefault());
boardEl.addEventListener('pointerdown', e => {
  if (e.button !== 2 || menuOpen || settingsOpen) return;
  const sq = squareFromPoint(e.clientX, e.clientY);
  if (!sq) return;
  e.preventDefault();
  const mod = settings.colorArrows ? (e.shiftKey ? 'g' : e.ctrlKey ? 'r' : e.altKey ? 'b' : null) : null;
  arrowDrag = { from: sq, mod };
  try { boardEl.setPointerCapture(e.pointerId); } catch (err) {}
});
boardEl.addEventListener('pointerup', e => {
  if (e.button !== 2 || !arrowDrag) return;
  const d = arrowDrag;
  arrowDrag = null;
  const sq = squareFromPoint(e.clientX, e.clientY);
  const idx = marksIndex();
  if (sq && (sq[0] !== d.from[0] || sq[1] !== d.from[1])) toggleArrow(idx, d.from, sq, d.mod);
  else if (sq) toggleSquareMark(idx, d.from, d.mod);
  renderArrows();
});
boardEl.addEventListener('pointercancel', () => { arrowDrag = null; });

// ----- Controls -------------------------------------------------------
for (const b of document.querySelectorAll('#tabs .tab'))
  b.addEventListener('click', () => { ui.tab = b.dataset.tab; renderTab(); });
// The current game is "in progress" when moves have been played and nobody
// has won yet — used to decide whether New Game / Menu need confirmation.
function gameInProgress() {
  return !menuOpen && !!game && !game.result && game.history.length > 0;
}
$('menuBtn').addEventListener('click', () => {
  if (mode !== 'online' && busy) return;
  if (settings.confirmActions && gameInProgress() && !busy) {
    showConfirmDialog({
      icon: 'home', title: 'Leave this game?',
      text: mode === 'online'
        ? 'Going back to the menu ends the online match for both players.'
        : 'Your current game will be abandoned.',
      confirmLabel: 'Leave Game',
      onConfirm: () => openMenu(),
    });
    return;
  }
  openMenu();
});
$('newBtn').addEventListener('click', () => {
  if (busy) return;
  if (settings.confirmActions && gameInProgress()) {
    showConfirmDialog({
      icon: 'restart_alt', title: 'Start a new game?',
      text: mode === 'online'
        ? 'The current game will end for both players and a fresh board will begin.'
        : 'The current game will be abandoned.',
      confirmLabel: 'New Game',
      onConfirm: () => newGame(),
    });
    return;
  }
  newGame();
});
$('undoBtn').addEventListener('click', undo);
$('flipBtn').addEventListener('click', () => { flipped = !flipped; render(); });
// Chaos settings are chosen on the start screen before a match and locked
// once it starts: changes are ignored while the menu is closed.
$('chaosToggle').addEventListener('change', e => {
  if (!menuOpen) { syncChaosSetup(); return; }
  chaosSettings.enabled = e.target.checked;
  saveLastSetup();
  syncChaosSetup();
});
document.querySelectorAll('#chaosPace button').forEach(btn => btn.addEventListener('click', () => {
  if (!menuOpen) return;
  chaosSettings.pace = btn.dataset.pace;
  saveLastSetup();
  syncChaosSetup();
}));
document.addEventListener('keydown', e => {
  if (settingsOpen) { if (e.key === 'Escape') closeSettings(); return; }
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
  if (e.key === 'Escape' && document.documentElement.classList.contains('focus-panel-open')) { setFocusPanel(false); return; }
  if (e.key === 'Escape' && pendingPromo && !menuOpen) { pendingPromo = null; render(); return; }
  if (typing || menuOpen) return;
  if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); return; }
  if (reviewEnabled()) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepReview(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); stepReview(1); return; }
    if (e.key === 'Home') { e.preventDefault(); goReview(0); return; }
    if (e.key === 'End') { e.preventDefault(); goReview(null); return; }
  }
  if (e.key === 'Escape') {
    if (isReviewing()) { e.preventDefault(); exitReview(); return; }
    if (clearMarksAt(marksIndex())) renderArrows();
  }
});

// Review bar buttons
$('revFirst').addEventListener('click', () => goReview(0));
$('revPrev').addEventListener('click', () => stepReview(-1));
$('revNext').addEventListener('click', () => stepReview(1));
$('revLast').addEventListener('click', () => goReview(game.history.length));
$('revLive').addEventListener('click', () => goReview(null));

// ----- Start screen & lobby controls ------------------------------------
for (const b of document.querySelectorAll('#botLevel button'))
  b.addEventListener('click', () => setSegmented('botLevel', 'level', b.dataset.level));
for (const b of document.querySelectorAll('#botSide button'))
  b.addEventListener('click', () => setSegmented('botSide', 'side', b.dataset.side));
for (const b of document.querySelectorAll('#hostSide button'))
  b.addEventListener('click', () => { hostSideChoice = b.dataset.side === 'b' ? 'b' : 'w'; saveLastSetup(); setSegmented('hostSide', 'side', hostSideChoice); });
$('startBotBtn').addEventListener('click', startBotGame);
$('startLocalBtn').addEventListener('click', startLocalGame);
$('hostBtn').addEventListener('click', () => showLobby('host'));
$('joinBtn').addEventListener('click', () => showLobby('join'));
$('lobbyBack').addEventListener('click', backToMainMenuPanel);
$('hostCreateBtn').addEventListener('click', hostCreateCode);
$('hostConnectBtn').addEventListener('click', hostConnect);
$('hostCopyOffer').addEventListener('click', () => copyCode($('hostOffer').value, $('hostCopyOffer')));
$('joinCreateBtn').addEventListener('click', joinCreateReply);
$('joinCopyAnswer').addEventListener('click', () => copyCode($('joinAnswer').value, $('joinCopyAnswer')));
for (const id of ['hostOffer', 'joinAnswer']) $(id).addEventListener('focus', e => e.target.select());

let resizeRenderTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeRenderTimer);
  resizeRenderTimer = setTimeout(() => {
    if (game && !menuOpen && !drag && !arrowDrag) render();
  }, 120);
});

initTitlebar();             // Electron only: swap the system title bar for the app-styled one
loadSettings();
applySettings();            // theme, accent colour, board colours, layout & display options
initSettingsUI();
for (const name of Object.keys(SFX_FILES)) sfxEl(name); // warm up the sounds
newGame({ reveal: false, permanent: false });
openMenu(); // show the start screen (the board underneath starts as a local game)
