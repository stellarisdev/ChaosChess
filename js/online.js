'use strict';
// =====================================================================
//  ONLINE MULTIPLAYER — serverless WebRTC with invite codes (host / guest)
//
//  How a match connects (no relay servers, no accounts):
//    1. Host creates an invite code (a compressed copy of an SDP offer with
//       its ICE candidates) and sends it to the friend.
//    2. Friend pastes it; the app answers with a reply code (SDP answer).
//    3. Host pastes the reply code → the two apps connect directly.
//  The only outside contact is public STUN servers, used purely to discover
//  each player's public address for NAT traversal (never any game data, and
//  not needed on a LAN). No TURN, no signalling server.
//
//  Security model:
//   - WebRTC data channels are always encrypted & authenticated end-to-end
//     with DTLS (forward secrecy, integrity). Only the handshake metadata
//     travels outside the encrypted channel.
//   - Both players see a safety code derived from BOTH DTLS certificate
//     fingerprints; if the two codes match, there is no man-in-the-middle.
//   - No game server: the host's app runs the engine, the guest sends only a
//     tiny typed intent (a move on board squares, or an item slot index) and
//     receives back validated state snapshots.
//   - Every incoming message is size-capped, rate-limited, parsed as JSON
//     and checked against a strict schema (exact keys, types, ranges,
//     whitelisted ids); it is rebuilt from scratch as plain data before it
//     reaches the UI. Unknown or malformed input closes the connection.
//     Remote data is never rendered as HTML, never eval'd, never fetched.
// =====================================================================
const ONLINE = (function () {
  const VERSION = 1;
  const MAX_MSG = 65536;        // characters (bytes) per data-channel message
  const MAX_CODE_LEN = 24000;   // characters accepted for an invite code
  const MAX_TEXT_SDP = 16000;   // characters of an SDP we accept from a code
  const MAX_ENTRIES = 4000;     // history entries in one sync message
  const MAX_EVENTS = 40;        // log entries per history entry
  const SOUND_NAMES = ['move', 'capture', 'castle', 'check', 'promote', 'illegal', 'gameEnd'];
  const PROMOS = ['q', 'r', 'b', 'n'];
  const MAX_BOARD = 16;         // engine's largest supported board (rows/cols ≤ 16; Double Trouble uses 16×8)
  const MIN_BOARD = 3;
  // STUN only — discovers our public address for NAT traversal. Not needed on a LAN.
  const DEFAULT_ICE = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  ];

  // ----- tiny helpers ----------------------------------------------------
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const isStr = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max;
  const isColor = v => v === 'w' || v === 'b';
  const itemIdOk = v => typeof v === 'string' && /^[a-z0-9-]{1,24}$/.test(v) && hasOwn(ITEMS, v);
  const modIdOk = v => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v) && hasOwn(MODIFIERS, v) && MODIFIERS[v].kind === 'rule';
  const pieceTypeOk = v => typeof v === 'string' && /^[a-z0-9_]{1,16}$/.test(v) && hasOwn(PIECE_TYPES, v);
  function exactKeys(o, required, optional) {
    if (!isObj(o)) return false;
    const allowed = new Set(optional || []);
    for (const k of required) allowed.add(k);
    for (const k of Object.keys(o)) if (!allowed.has(k)) return false;
    for (const k of required) if (!hasOwn(o, k)) return false;
    return true;
  }

  // ----- schema validators (return a fresh, sanitised object or null) -----
  function sanitizePiece(p) {
    if (!exactKeys(p, ['id', 'type', 'color', 'moved'])) return null;
    if (!isInt(p.id, 1, 1e9) || !pieceTypeOk(p.type) || !isColor(p.color) || typeof p.moved !== 'boolean') return null;
    return { id: p.id, type: p.type, color: p.color, moved: p.moved };
  }

  // Small plain-JSON blobs (modifier instance data such as {plies: 3}).
  function sanitizePlainData(v, depth = 0) {
    if (v === null) return true;
    const t = typeof v;
    if (t === 'boolean') return true;
    if (t === 'number') return Number.isFinite(v) && Math.abs(v) <= 1e9;
    if (t === 'string') return v.length <= 100;
    if (depth >= 2) return false;
    if (Array.isArray(v)) return v.length <= 64 && v.every(x => sanitizePlainData(x, depth + 1));
    if (isObj(v)) {
      const ks = Object.keys(v);
      return ks.length <= 32 && ks.every(k => k.length <= 32 && sanitizePlainData(v[k], depth + 1));
    }
    return false;
  }
  function cloneData(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(cloneData);
    const out = {};
    for (const k of Object.keys(v)) out[k] = cloneData(v[k]);
    return out;
  }

  function sanitizeDice(d) {
    if (!exactKeys(d, ['sides', 'roll', 'bonus', 'target', 'success', 'title', 'verdict'])) return null;
    if (!isInt(d.sides, 2, 100) || !isInt(d.roll, 1, d.sides) || !isInt(d.bonus, -50, 50) ||
        !isInt(d.target, -100, 200) || typeof d.success !== 'boolean' ||
        !isStr(d.title, 80) || !isStr(d.verdict, 30)) return null;
    return { sides: d.sides, roll: d.roll, bonus: d.bonus, target: d.target, success: d.success, title: d.title, verdict: d.verdict };
  }

  // One log/toast entry: { text, kind?, icon?, modifier?, dice? }
  function sanitizeLogEntry(e) {
    if (!isObj(e)) return null;
    for (const k of Object.keys(e)) if (!['text', 'kind', 'icon', 'modifier', 'dice'].includes(k)) return null;
    if (!isStr(e.text, 400)) return null;
    const out = { text: e.text };
    if (e.kind !== undefined) {
      if (typeof e.kind !== 'string' || !/^[a-z]{1,16}$/.test(e.kind)) return null;
      out.kind = e.kind;
    }
    if (e.icon !== undefined) {
      if (typeof e.icon !== 'string' || !/^[a-z0-9_]{1,40}$/.test(e.icon)) return null;
      out.icon = e.icon;
    }
    if (e.modifier !== undefined) {
      if (typeof e.modifier !== 'string' || !/^[a-z0-9-]{1,40}$/.test(e.modifier) || !hasOwn(MODIFIERS, e.modifier)) return null;
      out.modifier = e.modifier;
    }
    if (e.dice !== undefined) {
      const d = sanitizeDice(e.dice);
      if (!d) return null;
      out.dice = d;
    }
    return out;
  }

  function sanitizeInv(arr) {
    if (!Array.isArray(arr) || arr.length > MAX_INVENTORY || !arr.every(itemIdOk)) return null;
    return arr.slice();
  }

  // Full authoritative game state as sent by the host.
  function sanitizeState(v) {
    if (!isObj(v)) return null;
    const top = ['rows', 'cols', 'board', 'tiles', 'turn', 'ep', 'half', 'full', 'ply', 'lastMove', 'modifiers',
      'inventory', 'itemUsed', 'skipTurn', 'secondMove', 'chaos', 'hasRoyal', 'royalsLost', 'log'];
    for (const k of Object.keys(v)) if (!top.includes(k)) return null;
    for (const k of top) if (!hasOwn(v, k)) return null;
    const { rows, cols } = v;
    if (!isInt(rows, MIN_BOARD, MAX_BOARD) || !isInt(cols, MIN_BOARD, MAX_BOARD)) return null;
    if (!Array.isArray(v.board) || v.board.length !== rows || !Array.isArray(v.tiles) || v.tiles.length !== rows) return null;
    const board = [], tiles = [];
    for (let r = 0; r < rows; r++) {
      const brow = v.board[r], trow = v.tiles[r];
      if (!Array.isArray(brow) || brow.length !== cols || !Array.isArray(trow) || trow.length !== cols) return null;
      const nb = [], nt = [];
      for (let c = 0; c < cols; c++) {
        const p = brow[c];
        if (p === null) nb.push(null);
        else { const sp = sanitizePiece(p); if (!sp) return null; nb.push(sp); }
        const t = trow[c];
        if (!isObj(t) || typeof t.void !== 'boolean') return null;
        for (const k of Object.keys(t)) if (!['void', 'portal'].includes(k)) return null;
        const st = { void: t.void };
        if (t.portal !== undefined) {
          if (!isObj(t.portal) || !isStr(t.portal.id, 24, 1)) return null;
          for (const k of Object.keys(t.portal)) if (k !== 'id') return null;
          st.portal = { id: t.portal.id };
        }
        nt.push(st);
      }
      board.push(nb); tiles.push(nt);
    }
    const sqOk = a => Array.isArray(a) && a.length === 2 && isInt(a[0], 0, rows - 1) && isInt(a[1], 0, cols - 1);
    if (!isColor(v.turn)) return null;
    let ep = null;
    if (v.ep !== null) {
      if (!isObj(v.ep) || !exactKeys(v.ep, ['sq', 'victim', 'color']) || !sqOk(v.ep.sq) || !sqOk(v.ep.victim) || !isColor(v.ep.color)) return null;
      ep = { sq: [v.ep.sq[0], v.ep.sq[1]], victim: [v.ep.victim[0], v.ep.victim[1]], color: v.ep.color };
    }
    if (!isInt(v.half, 0, 100000) || !isInt(v.full, 0, 1000000) || !isInt(v.ply, 0, 1000000)) return null;
    let lastMove = null;
    if (v.lastMove !== null) {
      if (!isObj(v.lastMove) || !sqOk(v.lastMove.from) || !sqOk(v.lastMove.to)) return null;
      for (const k of Object.keys(v.lastMove)) if (!['from', 'to', 'failed'].includes(k)) return null;
      if (v.lastMove.failed !== undefined && typeof v.lastMove.failed !== 'boolean') return null;
      lastMove = { from: [v.lastMove.from[0], v.lastMove.from[1]], to: [v.lastMove.to[0], v.lastMove.to[1]] };
      if (v.lastMove.failed !== undefined) lastMove.failed = v.lastMove.failed;
    }
    let secondMove = null;
    if (v.secondMove !== null) {
      if (!exactKeys(v.secondMove, ['color', 'excludeId']) || !isColor(v.secondMove.color) ||
          !isInt(v.secondMove.excludeId, 1, 1e9) || v.secondMove.color !== v.turn) return null;
      secondMove = { color: v.secondMove.color, excludeId: v.secondMove.excludeId };
    }
    if (!Array.isArray(v.modifiers) || v.modifiers.length > 12) return null;
    const modifiers = [];
    for (const m of v.modifiers) {
      if (!exactKeys(m, ['id', 'data', 'expiresAt']) || !modIdOk(m.id)) return null;
      if (!(m.expiresAt === null || isInt(m.expiresAt, 0, 1000000))) return null;
      if (!isObj(m.data) || !sanitizePlainData(m.data, 0)) return null;
      modifiers.push({ id: m.id, data: cloneData(m.data), expiresAt: m.expiresAt });
    }
    if (!isObj(v.inventory)) return null;
    for (const k of Object.keys(v.inventory)) if (!['w', 'b'].includes(k)) return null;
    const inventory = { w: sanitizeInv(v.inventory.w), b: sanitizeInv(v.inventory.b) };
    if (!inventory.w || !inventory.b) return null;
    if (typeof v.itemUsed !== 'boolean') return null;
    if (!(v.skipTurn === null || isColor(v.skipTurn))) return null;
    if (!isObj(v.chaos) || !hasOwn(v.chaos, 'countdown') || !(v.chaos.countdown === null || isInt(v.chaos.countdown, 0, 1000))) return null;
    for (const k of Object.keys(v.chaos)) if (k !== 'countdown') return null;
    if (!isObj(v.hasRoyal) || typeof v.hasRoyal.w !== 'boolean' || typeof v.hasRoyal.b !== 'boolean') return null;
    for (const k of Object.keys(v.hasRoyal)) if (!['w', 'b'].includes(k)) return null;
    if (!isObj(v.royalsLost) || !exactKeys(v.royalsLost, ['w', 'b'])) return null;
    const royalLostOk = x => x === null || x === 'k' || x === 'q';
    if (!royalLostOk(v.royalsLost.w) || !royalLostOk(v.royalsLost.b)) return null;
    if (!Array.isArray(v.log) || v.log.length > 30) return null;
    const log = [];
    for (const e of v.log) { const se = sanitizeLogEntry(e); if (!se) return null; log.push(se); }
    return {
      rows, cols, board, tiles, turn: v.turn, ep, half: v.half, full: v.full, ply: v.ply, lastMove,
      modifiers, inventory, itemUsed: v.itemUsed, skipTurn: v.skipTurn, secondMove,
      chaos: { countdown: v.chaos.countdown }, hasRoyal: { w: v.hasRoyal.w, b: v.hasRoyal.b },
      royalsLost: { w: v.royalsLost.w, b: v.royalsLost.b }, log,
    };
  }

  // One entry of the move list / captured tray history.
  function sanitizeHistEntry(e) {
    if (!exactKeys(e, ['move', 'san', 'color', 'capturedType', 'num', 'events'], ['capturedColor'])) return null;
    if (typeof e.move !== 'boolean') return null;
    if (!isStr(e.san, 24)) return null;
    if (!(e.color === null || isColor(e.color))) return null;
    if (!(e.capturedType === null || pieceTypeOk(e.capturedType))) return null;
    if (e.capturedColor !== undefined && !(e.capturedColor === null || isColor(e.capturedColor))) return null;
    if (!(e.num === null || isInt(e.num, 0, 1000000))) return null;
    if (!Array.isArray(e.events) || e.events.length > MAX_EVENTS) return null;
    const events = [];
    for (const ev of e.events) { const s = sanitizeLogEntry(ev); if (!s) return null; events.push(s); }
    return { move: e.move, san: e.san, color: e.color, capturedType: e.capturedType,
      capturedColor: e.capturedColor === undefined ? null : e.capturedColor, num: e.num, events };
  }

  function sanitizeResult(r) {
    if (r === null) return null;
    if (!exactKeys(r, ['winner', 'text'])) return null;
    if (!(r.winner === null || isColor(r.winner)) || !isStr(r.text, 120, 1)) return null;
    return { winner: r.winner, text: r.text };
  }

  // Host → guest: authoritative state snapshot (+ any new history entries).
  function validateSyncMsg(m) {
    if (!isObj(m) || m.t !== 'sync') return null;
    if (!exactKeys(m, ['t', 'full', 'state', 'entries', 'result', 'sounds'], ['yourColor', 'permanent', 'chaos', 'tailEvents'])) return null;
    if (typeof m.full !== 'boolean') return null;
    const state = sanitizeState(m.state);
    if (!state) return null;
    if (!Array.isArray(m.entries) || m.entries.length > MAX_ENTRIES) return null;
    const entries = [];
    for (const e of m.entries) { const s = sanitizeHistEntry(e); if (!s) return null; entries.push(s); }
    const result = sanitizeResult(m.result);
    if (m.result !== null && !result) return null;
    if (!Array.isArray(m.sounds) || m.sounds.length > 3 || !m.sounds.every(s => SOUND_NAMES.includes(s))) return null;
    const out = { t: 'sync', full: m.full, state, entries, result, sounds: m.sounds.slice() };
    if (m.full) {
      if (!isColor(m.yourColor)) return null;
      out.yourColor = m.yourColor;
      if (m.permanent !== undefined) {
        if (!(m.permanent === 'none' || modIdOk(m.permanent))) return null;
        out.permanent = m.permanent;
      }
      if (m.chaos !== undefined) {
        if (typeof m.chaos !== 'boolean') return null;
        out.chaos = m.chaos;
      }
      if (m.tailEvents !== undefined) return null;
    } else {
      if (m.yourColor !== undefined || m.permanent !== undefined || m.chaos !== undefined) return null;
      if (m.tailEvents !== undefined) {
        if (entries.length !== 0 || !Array.isArray(m.tailEvents) || m.tailEvents.length > MAX_EVENTS) return null;
        const te = [];
        for (const ev of m.tailEvents) { const se = sanitizeLogEntry(ev); if (!se) return null; te.push(se); }
        out.tailEvents = te;
      }
    }
    return out;
  }

  // Host → guest: effects to play out (dice / item roulette) before the sync arrives.
  function validateResolveMsg(m) {
    if (!isObj(m) || m.t !== 'resolve' || !exactKeys(m, ['t', 'inv', 'effects'])) return null;
    if (!isObj(m.inv) || !exactKeys(m.inv, ['w', 'b'])) return null;
    const inv = { w: sanitizeInv(m.inv.w), b: sanitizeInv(m.inv.b) };
    if (!inv.w || !inv.b) return null;
    if (!Array.isArray(m.effects) || m.effects.length > 8) return null;
    const effects = [];
    for (const e of m.effects) {
      if (!isObj(e)) return null;
      const keys = Object.keys(e);
      if (keys.length !== 1) return null;
      if (keys[0] === 'dice') {
        const d = sanitizeDice(e.dice);
        if (!d) return null;
        effects.push({ dice: d });
      } else if (keys[0] === 'itemRoll') {
        if (!exactKeys(e.itemRoll, ['w', 'b']) || !itemIdOk(e.itemRoll.w) || !itemIdOk(e.itemRoll.b)) return null;
        effects.push({ itemRoll: { w: e.itemRoll.w, b: e.itemRoll.b } });
      } else return null;
    }
    return { t: 'resolve', inv, effects };
  }

  // Guest → host: a move or "use item slot i".
  function validateAction(m) {
    if (!isObj(m) || m.t !== 'action') return null;
    if (m.a === 'move') {
      if (!exactKeys(m, ['t', 'a', 'fr', 'fc', 'tr', 'tc'], ['promo'])) return null;
      if (![m.fr, m.fc, m.tr, m.tc].every(v => isInt(v, 0, MAX_BOARD - 1))) return null;
      const promo = m.promo === undefined ? null : m.promo;
      if (promo !== null && !PROMOS.includes(promo)) return null;
      return { t: 'action', a: 'move', fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, promo };
    }
    if (m.a === 'item') {
      if (!exactKeys(m, ['t', 'a', 'i']) || !isInt(m.i, 0, MAX_INVENTORY - 1)) return null;
      return { t: 'action', a: 'item', i: m.i };
    }
    return null;
  }

  // Guest → host: answer to a resolve (replace an item: 0..2, discard: -1, n/a: null).
  function validateChoice(m) {
    if (!exactKeys(m, ['t', 'item']) || m.t !== 'choice') return null;
    if (!(m.item === null || isInt(m.item, -1, MAX_INVENTORY - 1))) return null;
    return { t: 'choice', item: m.item };
  }

  function validateHello(m) {
    return exactKeys(m, ['t', 'v']) && m.t === 'hello' && m.v === VERSION ? { t: 'hello', v: m.v } : null;
  }

  function validateBye(m) {
    if (!isObj(m) || m.t !== 'bye') return null;
    for (const k of Object.keys(m)) if (!['t', 'reason'].includes(k)) return null;
    if (m.reason !== undefined && (typeof m.reason !== 'string' || !/^[a-z_]{1,20}$/.test(m.reason))) return null;
    return { t: 'bye' };
  }

  // ----- invite codes (deflate + base64url text) ---------------------------
  function b64enc(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64dec(str) {
    const pad = '==='.slice((str.length + 3) % 4);
    const b = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  async function compressText(text) {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function decompressText(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).text();
  }
  async function packCode(kind, sdp) {
    const payload = JSON.stringify({ k: kind, s: sdp });
    const bytes = await compressText(payload);
    return `${kind === 'offer' ? 'O' : 'A'}${VERSION}.` + b64enc(bytes);
  }
  async function unpackCode(code) {
    if (typeof code !== 'string' || !code.trim()) throw new Error('Paste a code first.');
    const clean = code.replace(/\s+/g, '');
    if (!clean || clean.length > MAX_CODE_LEN) throw new Error('That code isn’t valid.');
    const m = /^([OA])(\d)\.([A-Za-z0-9_-]+)$/.exec(clean);
    if (!m) throw new Error('That doesn’t look like a Chaos Chess invite or reply code.');
    if (Number(m[2]) !== VERSION) throw new Error('That code comes from a different version of the app.');
    let data;
    try {
      const text = await decompressText(b64dec(m[3]));
      if (text.length > MAX_TEXT_SDP + 64) throw new Error('too big');
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('That code is damaged or incomplete — copy the whole code and try again.');
    }
    if (!isObj(data) || !exactKeys(data, ['k', 's']) || !['offer', 'answer'].includes(data.k) ||
        !isStr(data.s, MAX_TEXT_SDP, 20) || !/^v=0\r?\n/.test(data.s)) {
      throw new Error('That code is damaged or incomplete — copy the whole code and try again.');
    }
    return { kind: data.k, sdp: data.s };
  }

  // ----- DTLS fingerprints & safety code -------------------------------------
  function fingerprint(sdp) {
    const m = /^a=fingerprint:sha-256 ([0-9A-Fa-f:]+)\s*$/m.exec(sdp || '');
    return m ? m[1].toUpperCase() : null;
  }
  // Both peers compute this from the same two fingerprints (sorted), so the
  // code matches exactly when nobody sits in the middle of the connection.
  async function safetyCode(localSdp, remoteSdp) {
    const a = fingerprint(localSdp), b = fingerprint(remoteSdp);
    if (!a || !b) return null;
    const [x, y] = [a, b].sort();
    const data = new TextEncoder().encode('chaos-chess/safety/v1|' + x + '|' + y);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    const n = (((hash[0] << 24) | (hash[1] << 16) | (hash[2] << 8) | hash[3]) >>> 0) % 1000000;
    const s = String(n).padStart(6, '0');
    return s.slice(0, 3) + ' ' + s.slice(3);
  }

  // ----- WebRTC plumbing -----------------------------------------------------
  function waitIce(pc, timeoutMs = 3500) {
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        pc.removeEventListener('icecandidate', onCand);
        resolve();
      };
      const onState = () => { if (pc.iceGatheringState === 'complete') finish(); };
      const onCand = e => { if (!e.candidate) finish(); };
      const timer = setTimeout(finish, timeoutMs);
      pc.addEventListener('icegatheringstatechange', onState);
      pc.addEventListener('icecandidate', onCand);
      if (pc.iceGatheringState === 'complete') finish();
    });
  }

  class Net {
    constructor(role, handlers = {}) {
      this.role = role;                 // 'host' | 'guest'
      this.h = handlers || {};
      this.pc = null;
      this.dc = null;
      this.open = false;
      this.closed = false;
      this.safetyCode = null;
      this._helloSeen = false;
      this._msgTimes = [];
      this._choiceResolve = null;
      this._discTimer = null;
    }
    _emitStatus(text, kind) {
      try { if (this.h.onStatus) this.h.onStatus(text, kind || 'info'); } catch (e) {}
    }
    _emitClose(reason) {
      if (this.closed) return;
      this.closed = true;
      this.open = false;
      clearTimeout(this._discTimer);
      this._settleChoice({ item: null });
      try { if (this.pc) this.pc.close(); } catch (e) {}
      try { if (this.h.onClose) this.h.onClose(reason || 'Connection closed.'); } catch (e) {}
    }
    // Local, silent close (no onClose callback): leaving the lobby/menu.
    close(reason) {
      if (this.closed) { return; }
      this.closed = true;
      this.open = false;
      clearTimeout(this._discTimer);
      this._settleChoice({ item: null });
      try { if (this.dc && this.dc.readyState === 'open') this.dc.send(JSON.stringify({ t: 'bye', reason: reason === 'leave' ? 'leave' : 'close' })); } catch (e) {}
      try { if (this.dc) this.dc.close(); } catch (e) {}
      try { if (this.pc) this.pc.close(); } catch (e) {}
    }
    _newPc(iceServers) {
      const pc = new RTCPeerConnection({ iceServers: iceServers || DEFAULT_ICE });
      this.pc = pc;
      pc.addEventListener('connectionstatechange', () => {
        if (this.closed || this.pc !== pc) return;
        const st = pc.connectionState;
        if (st === 'failed') {
          this._emitClose('The connection failed — your networks may not allow a direct peer-to-peer link.');
        } else if (st === 'disconnected') {
          clearTimeout(this._discTimer);
          this._discTimer = setTimeout(() => {
            if (!this.closed && pc.connectionState !== 'connected') this._emitClose('The connection was lost.');
          }, 4000);
        } else if (st === 'connected') {
          clearTimeout(this._discTimer);
        }
      });
      return pc;
    }
    _wireChannel(dc) {
      this.dc = dc;
      dc.binaryType = 'arraybuffer';
      dc.addEventListener('open', () => {
        if (this.closed) return;
        this.open = true;
        this._computeSafety().then(code => {
          this.safetyCode = code;
          if (this.open && !this.closed) {
            try { if (this.h.onOpen) this.h.onOpen(code); } catch (e) {}
          }
        });
      });
      dc.addEventListener('close', () => {
        if (this.closed) return;
        // Give a graceful "bye" a moment to be processed first.
        setTimeout(() => { if (!this.closed) this._emitClose('The other player disconnected.'); }, 50);
      });
      dc.addEventListener('error', () => {});
      dc.addEventListener('message', ev => { if (!this.closed) this._onRaw(ev.data); });
    }
    async _computeSafety() {
      try {
        const local = this.pc && this.pc.localDescription ? this.pc.localDescription.sdp : '';
        const remote = this.pc && this.pc.remoteDescription ? this.pc.remoteDescription.sdp : '';
        return await safetyCode(local, remote);
      } catch (e) { return null; }
    }
    _settleChoice(choice) {
      if (!this._choiceResolve) return false;
      const resolve = this._choiceResolve;
      this._choiceResolve = null;
      resolve(choice || { item: null });
      return true;
    }
    _protocolError() {
      try { if (this.dc && this.dc.readyState === 'open') this.dc.send(JSON.stringify({ t: 'bye', reason: 'protocol' })); } catch (e) {}
      this._emitClose('Protocol error — the connection was closed for safety.');
    }
    _onRaw(data) {
      if (typeof data !== 'string') { this._protocolError(); return; }
      if (data.length > MAX_MSG) { this._protocolError(); return; }
      const now = Date.now();
      this._msgTimes.push(now);
      while (this._msgTimes.length && now - this._msgTimes[0] > 2000) this._msgTimes.shift();
      if (this._msgTimes.length > 30) { this._protocolError(); return; }
      let msg;
      try { msg = JSON.parse(data); } catch (e) { this._protocolError(); return; }
      if (!isObj(msg)) { this._protocolError(); return; }
      if (this.role === 'host') this._onHostMessage(msg); else this._onGuestMessage(msg);
    }
    _onHostMessage(msg) {
      const bye = validateBye(msg);
      if (bye) { this._emitClose('The other player left the game.'); return; }
      if (!this._helloSeen) {
        const hello = validateHello(msg);
        if (!hello) { this._protocolError(); return; }
        this._helloSeen = true;
        try { if (this.h.onHello) this.h.onHello(); } catch (e) {}
        return;
      }
      if (msg.t === 'action') {
        const a = validateAction(msg);
        if (!a) { this._protocolError(); return; }
        try { if (this.h.onAction) this.h.onAction(a); } catch (e) {}
      } else if (msg.t === 'choice') {
        const c = validateChoice(msg);
        if (!c) { this._protocolError(); return; }
        this._settleChoice(c);
      } else {
        this._protocolError();
      }
    }
    _onGuestMessage(msg) {
      const bye = validateBye(msg);
      if (bye) { this._emitClose('The host left the game.'); return; }
      if (msg.t === 'sync') {
        const s = validateSyncMsg(msg);
        if (!s) { this._protocolError(); return; }
        try { if (this.h.onSync) this.h.onSync(s); } catch (e) {}
      } else if (msg.t === 'resolve') {
        const r = validateResolveMsg(msg);
        if (!r) { this._protocolError(); return; }
        try { if (this.h.onResolve) this.h.onResolve(r); } catch (e) {}
      } else {
        this._protocolError();
      }
    }

    // ----- host API ----------------------------------------------------------
    async createOfferCode() {
      if (this.role !== 'host') throw new Error('Only the host creates an invite code.');
      this._newPc(this.h.iceServers);
      const dc = this.pc.createDataChannel('chaos', { ordered: true });
      this._wireChannel(dc);
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      await waitIce(this.pc, 3500);
      return packCode('offer', this.pc.localDescription.sdp);
    }
    async acceptAnswerCode(code) {
      if (this.role !== 'host') throw new Error('Only the host accepts a reply code.');
      if (!this.pc) throw new Error('Create an invite code first.');
      const { kind, sdp } = await unpackCode(code);
      if (kind !== 'answer') throw new Error('That’s an invite code — paste the reply code your friend sent you.');
      if (this.closed) throw new Error('This lobby was closed — start again.');
      this._emitStatus('Connecting to your friend…', 'info');
      await this.pc.setRemoteDescription({ type: 'answer', sdp });
      return true;
    }
    // Host: ask the guest to play out dice/roulette effects and (if their box
    // is full) pick a replacement. Resolves with { item } when they answer.
    sendResolve(inv, effects) {
      if (this.role !== 'host') return Promise.resolve({ item: null });
      return new Promise(resolve => {
        this._choiceResolve = resolve;
        const payload = {
          t: 'resolve',
          inv: { w: inv.w.slice(0, MAX_INVENTORY), b: inv.b.slice(0, MAX_INVENTORY) },
          effects,
        };
        const text = JSON.stringify(payload);
        if (text.length > MAX_MSG) { this._choiceResolve = null; resolve({ item: null }); return; }
        try {
          if (!this.dc || this.dc.readyState !== 'open') { this._choiceResolve = null; resolve({ item: null }); return; }
          this.dc.send(text);
        } catch (e) { this._choiceResolve = null; resolve({ item: null }); }
      });
    }
    sendSync(payload) {
      if (this.role !== 'host') return false;
      const text = JSON.stringify(payload);
      if (text.length > MAX_MSG) return false;
      try {
        if (!this.dc || this.dc.readyState !== 'open') return false;
        this.dc.send(text);
        return true;
      } catch (e) { return false; }
    }
    sendBye(reason) {
      try { return this.send({ t: 'bye', reason: reason || 'leave' }); } catch (e) { return false; }
    }

    // ----- guest API -----------------------------------------------------------
    async acceptOfferCode(code) {
      if (this.role !== 'guest') throw new Error('Only the guest joins with an invite code.');
      const { kind, sdp } = await unpackCode(code);
      if (kind !== 'offer') throw new Error('That’s a reply code — paste the invite code the host sent you.');
      this._newPc(this.h.iceServers);
      this.pc.addEventListener('datachannel', ev => { if (!this.closed) this._wireChannel(ev.channel); });
      await this.pc.setRemoteDescription({ type: 'offer', sdp });
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      await waitIce(this.pc, 3500);
      this._emitStatus('Reply code ready. Send it to the host — you’ll connect as soon as they paste it in.', 'info');
      return packCode('answer', this.pc.localDescription.sdp);
    }
    sendHello() { return this.send({ t: 'hello', v: VERSION }); }
    sendAction(action) {
      const a = validateAction(action);
      if (!a) return false;
      return this.send(a);
    }
    sendChoice(choice) {
      const c = validateChoice({ t: 'choice', item: choice && choice.item != null ? choice.item : null });
      if (!c) return false;
      return this.send(c);
    }
    send(obj) {
      const text = JSON.stringify(obj);
      if (text.length > MAX_MSG) return false;
      try {
        if (!this.dc || this.dc.readyState !== 'open') return false;
        this.dc.send(text);
        return true;
      } catch (e) { return false; }
    }
  }

  return {
    VERSION, DEFAULT_ICE, SOUND_NAMES, MAX_MSG, MAX_CODE_LEN,
    Net, packCode, unpackCode, safetyCode, fingerprint,
    validate: {
      action: validateAction, choice: validateChoice, hello: validateHello, bye: validateBye,
      sync: validateSyncMsg, resolve: validateResolveMsg, state: sanitizeState,
      logEntry: sanitizeLogEntry, dice: sanitizeDice, histEntry: sanitizeHistEntry, result: sanitizeResult,
    },
  };
})();
