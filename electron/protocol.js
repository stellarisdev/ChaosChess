'use strict';
// =====================================================================
//  App protocol for the Electron build
//
//  Serves the app's static files from a custom, privileged
//  `app://chaos/...` scheme instead of raw file:// URLs. That gives the page
//  a proper secure origin (Web Workers, WebRTC, clipboard, crypto.subtle),
//  lets us attach a strict Content-Security-Policy, and the handler only
//  ever reads files from inside the app folder (no path traversal).
// =====================================================================
const path = require('path');
const fs = require('fs');
const { protocol } = require('electron');

const SCHEME = 'app';
const HOST = 'chaos';
const BASE_URL = `${SCHEME}://${HOST}/index.html`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

// Only the app's own static files may be served.
const ALLOW_TOP = new Set(['index.html', 'css', 'js', 'assets']);

// Defence in depth: the page may only load its own bundled files. No remote
// scripts, styles, frames, connections or objects. WebAssembly is allowed for
// the bundled Stockfish engine; workers may be same-origin (bot workers).
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self' blob: data:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Must be called before app.whenReady().
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
  }]);
}

// Call once the app is ready. `root` is the folder holding index.html & co.
function serveAppFiles(root) {
  const ROOT = path.resolve(root);
  protocol.handle(SCHEME, async request => {
    try {
      const url = new URL(request.url);
      if (url.host !== HOST) return new Response('Not found', { status: 404 });
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      // Resolve inside ROOT only; reject traversal or anything outside the app files.
      const filePath = path.resolve(ROOT, '.' + rel);
      if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
      const relFromRoot = path.relative(ROOT, filePath).split(path.sep);
      if (relFromRoot.includes('..') || !ALLOW_TOP.has(relFromRoot[0])) return new Response('Not found', { status: 404 });
      let data;
      try {
        data = await fs.promises.readFile(filePath);
      } catch (e) {
        return new Response('Not found', { status: 404 });
      }
      const ext = path.extname(filePath).toLowerCase();
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': String(data.length),
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      };
      if (ext === '.html') headers['Content-Security-Policy'] = CSP;
      return new Response(data, { status: 200, headers });
    } catch (e) {
      return new Response('Bad request', { status: 400 });
    }
  });
}

module.exports = { registerScheme, serveAppFiles, BASE_URL, CSP, SCHEME, HOST };
