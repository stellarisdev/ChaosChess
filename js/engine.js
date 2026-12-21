'use strict';
// =====================================================================
//  CORE RULES ENGINE
//
//  The engine knows nothing specific about chess pieces or board size.
//  - Piece types are registered with definePiece()   (see pieces.js)
//  - Rules & events are registered with defineModifier() (see modifiers.js)
//
//  Game state is plain, serialisable data (structuredClone-safe), so
//  undo/history is just a stack of state snapshots. Modifiers keep their
//  own per-game data inside the state too, so it undoes correctly.
//
//  State shape:
//  {
//    rows, cols,
//    board:  [row][col] -> piece | null      (row 0 = top = Black's back rank)
//    tiles:  [row][col] -> { void: bool, ...anything modifiers want }
//    turn:   'w' | 'b'
//    ep:     { sq:[r,c], victim:[r,c], color } | null   (en passant)
//    half, full, ply,                         (50-move clock, move number, half-moves played)
//    lastMove: { from:[r,c], to:[r,c], failed? } | null
//    modifiers: [{ id, data, expiresAt }],    (active rules; expiresAt = ply or null for permanent)
//    inventory: { w: [itemId], b: [itemId] }, (items held; at most 3 per player, see items.js)
//    itemUsed: false,                         (has the player to move used an item this turn?)
//    skipTurn: null,                          (color that loses its next turn, from the Skip item)
//    chaos:  { countdown },                   (chaos director bookkeeping)
//    secondMove: null | { color, excludeId },  (Double Move: same player moves a different piece again)
//    hasRoyal: { w, b },
//    royalsLost: { w: null|'k'|'q', b: null|'k'|'q' }, (set when a royal piece is captured)
//    log:    [{ text, kind?, dice?, itemRoll?, icon? }]  (events produced by the last action)
//  }
//  Piece: { id, type, color, moved, ...anything modifiers want }
// =====================================================================

const PIECE_TYPES = {};
const MODIFIERS = {};

function definePiece(def) {
  PIECE_TYPES[def.id] = {
    name: def.id,
    letter: def.id.toUpperCase(), // SAN letter; '' means pawn-style notation
    value: 0,                     // material value
    royal: false,                 // must not be left in check; losing it loses the game
    minor: false,                 // counts as a minor piece for insufficient-material draws
    promotesTo: null,             // e.g. ['q','n','r','b'] - promotes on the far rank
    enPassantable: false,         // a straight 2-square advance creates an en passant target
    resetsClock: false,           // moving it resets the 50-move clock
    castlePartner: false,         // a royal piece can castle with it
    trackMoved: false,            // its "moved" flag matters for repetition (castling, double step)
    movers: [],                   // movement generators (see Movers below)
    art: null,                    // (palette) => SVG markup; see pieces.js
    ...def,
  };
}

// kind: 'rule'  - stays active (permanently, or for `duration` plies when chaos adds it)
//       'event' - happens once, right now (trigger)
function defineModifier(def) {
  MODIFIERS[def.id] = { name: def.id, description: '', kind: 'rule', chaos: true, ...def };
}

// ----- Small helpers -------------------------------------------------
const FILES = 'abcdefghijklmnopqrstuvwxyz';
const opp = color => (color === 'w' ? 'b' : 'w');
const forward = color => (color === 'w' ? -1 : 1); // White sits at the bottom
const colorName = color => (color === 'w' ? 'White' : 'Black');

// Directions are written relative to the piece's owner: [forward, sideways]
const DIRS = {
  ortho:  [[1, 0], [-1, 0], [0, 1], [0, -1]],
  diag:   [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  knight: [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]],
};
DIRS.all = [...DIRS.ortho, ...DIRS.diag];

const sqName = (s, r, c) => FILES[c] + (s.rows - r);
const onBoard = (s, r, c) => r >= 0 && r < s.rows && c >= 0 && c < s.cols && !s.tiles[r][c].void;
const lastRow = (s, color) => (color === 'w' ? 0 : s.rows - 1);
const pieceDef = p => PIECE_TYPES[p.type];
const pieceName = p => pieceDef(p).name.toLowerCase();

let nextPieceId = 1;
function makePiece(type, color, props = {}) {
  return { id: nextPieceId++, type, color, moved: false, ...props };
}

function forEachPiece(s, fn) {
  for (let r = 0; r < s.rows; r++)
    for (let c = 0; c < s.cols; c++)
      if (s.board[r][c]) fn(s.board[r][c], r, c);
}

// ----- Dynamic royals & self-capture ----------------------------------
// Normally the king is the only royal piece. "Down with the Patriarchy"
// makes queens royal instead (when a side has one): check, checkmate and
// losing-a-royal all apply to the queen while it is active. The king becomes
// an ordinary piece until the rule wears off.
const PATRIARCHY_ID = 'down-with-the-patriarchy';
const SELF_CAPTURE_ID = 'self-capture';
const DOUBLE_MOVE_ID = 'double-move';
const NO_GUARDRAILS_ID = 'no-guardrails';
const hasModifier = (s, id) => !!s && Array.isArray(s.modifiers) && s.modifiers.some(m => m.id === id);
function colorHasQueen(s, color) {
  for (let r = 0; r < s.rows; r++)
    for (let c = 0; c < s.cols; c++) {
      const p = s.board[r][c];
      if (p && p.color === color && p.type === 'q') return true;
    }
  return false;
}
function isRoyal(s, p) {
  if (!p) return false;
  const patriarchy = hasModifier(s, PATRIARCHY_ID);
  if (p.type === 'q' && patriarchy) return true;
  if (!pieceDef(p).royal) return false;
  if (p.type === 'k' && patriarchy && colorHasQueen(s, p.color)) return false;
  return true;
}
// With Self-Capture active, a piece may capture a friendly non-royal, non-king
// piece as if it were an enemy (the captured piece is removed and the mover
// takes its square).
function selfCaptureAllowed(s, mover, target) {
  return hasModifier(s, SELF_CAPTURE_ID) && !!target && target.color === mover.color &&
    target.type !== 'k' && !isRoyal(s, target);
}

// ----- Helpers intended for modifiers ---------------------------------
function announce(s, text, extra = {}) { s.log.push({ text, ...extra }); }
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const randomChoice = arr => arr[Math.floor(Math.random() * arr.length)];
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = randInt(0, i); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
function emptySquares(s, filter = () => true) {
  const out = [];
  for (let r = 0; r < s.rows; r++)
    for (let c = 0; c < s.cols; c++)
      if (onBoard(s, r, c) && !s.board[r][c] && filter(r, c)) out.push([r, c]);
  return out;
}
function transformPiece(s, r, c, type) {
  s.board[r][c] = { ...s.board[r][c], type };
}
// Remap stored coordinates after the board is reshaped. fn(r,c) -> [r,c] | null (square gone)
function remapCoords(s, fn) {
  const map = sq => (sq ? fn(sq[0], sq[1]) : null);
  if (s.ep) {
    const sq = map(s.ep.sq), victim = map(s.ep.victim);
    s.ep = sq && victim ? { ...s.ep, sq, victim } : null;
  }
  if (s.lastMove) {
    const from = map(s.lastMove.from), to = map(s.lastMove.to);
    s.lastMove = from && to ? { ...s.lastMove, from, to } : null;
  }
}
function insertRow(s, at) {
  s.board.splice(at, 0, Array(s.cols).fill(null));
  s.tiles.splice(at, 0, Array.from({ length: s.cols }, () => ({ void: false })));
  s.rows++;
  remapCoords(s, (r, c) => [r >= at ? r + 1 : r, c]);
}
function insertCol(s, at) {
  for (let r = 0; r < s.rows; r++) { s.board[r].splice(at, 0, null); s.tiles[r].splice(at, 0, { void: false }); }
  s.cols++;
  remapCoords(s, (r, c) => [r, c >= at ? c + 1 : c]);
}
function removeRow(s, at) {
  s.board.splice(at, 1); s.tiles.splice(at, 1); s.rows--;
  remapCoords(s, (r, c) => (r === at ? null : [r > at ? r - 1 : r, c]));
}
function removeCol(s, at) {
  for (let r = 0; r < s.rows; r++) { s.board[r].splice(at, 1); s.tiles[r].splice(at, 1); }
  s.cols--;
  remapCoords(s, (r, c) => (c === at ? null : [r, c > at ? c - 1 : c]));
}

// Calls every active modifier that implements `hook`.
function hooks(s, hook) {
  const out = [];
  for (const inst of s.modifiers) {
    const def = MODIFIERS[inst.id];
    if (def && typeof def[hook] === 'function') out.push((...args) => def[hook](s, inst, ...args));
  }
  return out;
}

// =====================================================================
//  MOVERS - building blocks for piece movement.
//  A mover is (state, r, c, piece, emit, attacksOnly) => void.
//  When attacksOnly is true it must emit every square the piece attacks
//  (used for check detection), regardless of what's on that square.
//  mode: 'both' (move or capture), 'move' (no captures), 'capture' (only captures)
// =====================================================================
const Movers = {
  leap(offsets, mode = 'both') {
    return (s, r, c, p, emit, attacks) => {
      const f = forward(p.color);
      for (const [df, ds] of offsets) {
        const tr = r + df * f, tc = c + ds;
        if (!onBoard(s, tr, tc)) continue;
        if (attacks) { if (mode !== 'move') emit(tr, tc); continue; }
        const t = s.board[tr][tc];
        if (t) {
          if (mode !== 'move' && (t.color !== p.color || selfCaptureAllowed(s, p, t))) emit(tr, tc);
        } else if (mode !== 'capture') emit(tr, tc);
      }
    };
  },

  // max: number or (piece, state) => number
  slide(dirs, { mode = 'both', max = Infinity } = {}) {
    return (s, r, c, p, emit, attacks) => {
      const f = forward(p.color);
      const limit = typeof max === 'function' ? max(p, s) : max;
      for (const [df, ds] of dirs) {
        let tr = r, tc = c;
        for (let i = 1; i <= limit; i++) {
          tr += df * f; tc += ds;
          if (!onBoard(s, tr, tc)) break;
          const t = s.board[tr][tc];
          if (attacks) { if (mode !== 'move') emit(tr, tc); if (t) break; continue; }
          if (t) {
            if (mode !== 'move' && (t.color !== p.color || selfCaptureAllowed(s, p, t))) emit(tr, tc);
            break;
          }
          if (mode !== 'capture') emit(tr, tc);
        }
      }
    };
  },

  enPassant(offsets) {
    return (s, r, c, p, emit, attacks) => {
      if (attacks || !s.ep || s.ep.color === p.color) return;
      const f = forward(p.color);
      for (const [df, ds] of offsets) {
        const tr = r + df * f, tc = c + ds;
        if (tr !== s.ep.sq[0] || tc !== s.ep.sq[1] || !onBoard(s, tr, tc) || s.board[tr][tc]) continue;
        const [vr, vc] = s.ep.victim;
        const v = s.board[vr]?.[vc];
        if (v && v.color !== p.color) emit(tr, tc, { ep: true, capSq: [vr, vc] });
      }
    };
  },

  // King moves two squares toward an unmoved castle partner on the same row;
  // the partner jumps to the square the king crossed.
  castle() {
    return (s, r, c, p, emit, attacks) => {
      if (attacks || p.moved) return;
      const enemy = opp(p.color);
      const noGuard = hasModifier(s, NO_GUARDRAILS_ID);
      if (!noGuard && isAttacked(s, r, c, enemy)) return;
      for (const dir of [-1, 1]) {
        let cc = c + dir;
        while (onBoard(s, r, cc) && !s.board[r][cc]) cc += dir;
        if (!onBoard(s, r, cc)) continue;
        const partner = s.board[r][cc];
        if (partner.color !== p.color || partner.moved || !pieceDef(partner).castlePartner) continue;
        if (Math.abs(cc - c) < 3) continue;
        const k1 = c + dir, k2 = c + 2 * dir;
        if (!noGuard && (isAttacked(s, r, k1, enemy) || isAttacked(s, r, k2, enemy))) continue;
        emit(r, k2, { castle: { rookFrom: [r, cc], rookTo: [r, k1], side: dir > 0 ? 'K' : 'Q' } });
      }
    };
  },
};

// =====================================================================
//  MOVE GENERATION
//  Move: { fr, fc, tr, tc, piece, captured, capSq?, promo?, ep?, castle?, ...modifier flags }
// =====================================================================
function pseudoMoves(s, r, c, attacks = false) {
  const p = s.board[r][c];
  const def = pieceDef(p);
  let moves = [];
  const emit = (tr, tc, extra = {}) => {
    const [cr, cc] = extra.capSq || [tr, tc];
    const t = s.board[cr][cc];
    const canTake = t && (t.color !== p.color || selfCaptureAllowed(s, p, t));
    moves.push({ fr: r, fc: c, tr, tc, piece: p, captured: canTake ? t : null, ...extra });
  };
  for (const mover of def.movers) mover(s, r, c, p, emit, attacks);
  for (const h of hooks(s, 'modifyMoves')) moves = h({ piece: p, r, c, moves, attacks }) ?? moves;
  if (!attacks && def.promotesTo)
    for (const m of moves) if (m.tr === lastRow(s, p.color)) m.promo = true;
  return moves;
}

function isAttacked(s, r, c, by) {
  for (let rr = 0; rr < s.rows; rr++)
    for (let cc = 0; cc < s.cols; cc++) {
      const p = s.board[rr][cc];
      if (!p || p.color !== by) continue;
      if (pseudoMoves(s, rr, cc, true).some(m => m.tr === r && m.tc === c)) return true;
    }
  return false;
}

function inCheck(s, color) {
  let check = false;
  forEachPiece(s, (p, r, c) => {
    if (!check && p.color === color && isRoyal(s, p) && isAttacked(s, r, c, opp(color))) check = true;
  });
  return check;
}

// Pure board update, used both for real moves and for legality testing.
// Runs the deterministic `onApply` hooks, so effects like portals are
// taken into account when deciding whether a move is legal.
function applyMove(s, m, promoType) {
  const board = s.board.map(row => row.slice());
  const p = m.piece;
  const def = pieceDef(p);
  const [capR, capC] = m.capSq || [m.tr, m.tc];
  const capPiece = s.board[capR] && s.board[capR][capC] ? s.board[capR][capC] : null;
  const capturedRoyal = capPiece && capPiece !== p && isRoyal(s, capPiece);
  board[m.fr][m.fc] = null;
  if (m.capSq) board[m.capSq[0]][m.capSq[1]] = null;
  if (m.castle) {
    const [fr, fc] = m.castle.rookFrom, [tr, tc] = m.castle.rookTo;
    const rook = board[fr][fc];
    board[fr][fc] = null;
    board[tr][tc] = { ...rook, moved: true };
  }
  const type = m.promo ? (promoType || def.promotesTo[0]) : p.type;
  board[m.tr][m.tc] = { ...p, type, moved: true };

  const ep = def.enPassantable && m.fc === m.tc && Math.abs(m.tr - m.fr) === 2
    ? { sq: [(m.fr + m.tr) / 2, m.fc], victim: [m.tr, m.tc], color: p.color }
    : null;

  const next = {
    ...s,
    board,
    turn: opp(s.turn),
    ep,
    half: def.resetsClock || m.captured ? 0 : s.half + 1,
    full: s.full + (s.turn === 'b' ? 1 : 0),
    lastMove: { from: [m.fr, m.fc], to: [m.tr, m.tc] },
    secondMove: null,
  };
  if (capturedRoyal) next.royalsLost = { ...(s.royalsLost || { w: null, b: null }), [capPiece.color]: capPiece.type };
  // onApply hooks may only change next.board / next.ep (rows are already copies).
  for (const h of hooks(next, 'onApply')) h(m);
  return next;
}

// The move was attempted but didn't happen (e.g. a failed dice roll): the turn passes.
function passTurn(s, m) {
  return {
    ...s,
    turn: opp(s.turn),
    ep: null,
    half: s.half + 1,
    full: s.full + (s.turn === 'b' ? 1 : 0),
    lastMove: { from: [m.fr, m.fc], to: [m.tr, m.tc], failed: true },
    secondMove: null,
  };
}

function legalMoves(s) {
  let out = [];
  const noGuard = hasModifier(s, NO_GUARDRAILS_ID);
  const excludeId = s.secondMove ? s.secondMove.excludeId : null;
  forEachPiece(s, (p, r, c) => {
    if (p.color !== s.turn) return;
    // Double Move: the second move must be made with a different piece.
    if (excludeId != null && p.id === excludeId) return;
    for (const m of pseudoMoves(s, r, c))
      if (noGuard || !inCheck(applyMove(s, m), s.turn)) out.push(m);
  });
  for (const h of hooks(s, 'filterLegal')) out = h(out) ?? out;
  return out;
}

// A real move:
//   1. resolveMove hooks may alter or cancel it (dice rolls...)
//   2. the board is updated (or the turn passes if cancelled)
//   3. the Skip item's skipped turn is applied (checkmate/stalemate wins out)
//   4. afterMove hooks react (random board changes, transformations...)
//   5. timed rules expire
//   6. the chaos director may fire (options.chaos = { enabled, pace })
//   7. scheduled events fire on their own cadence (e.g. the Item Roulette
//      every 5 turns) — this works whether chaos mode is on or not
function playMove(s, m, promoType, options = {}) {
  const mover = s.turn;
  const wasSecond = !!s.secondMove;
  let next = structuredClone(s);
  next.log = [];
  const ctx = { move: m, promoType, cancelled: false };
  for (const h of hooks(next, 'resolveMove')) { h(ctx); if (ctx.cancelled) break; }
  next = ctx.cancelled ? passTurn(next, ctx.move) : applyMove(next, ctx.move, ctx.promoType);
  next.ply++;
  next.itemUsed = false;
  for (const h of hooks(next, 'afterMove')) h(ctx.move, ctx);

  // Double Move: after a legal first move that does not give check and does
  // not end the game, the same player makes a second move with a different
  // piece. If the first move gives check (or ends the game), the turn passes.
  let secondGranted = false;
  if (hasModifier(next, DOUBLE_MOVE_ID) && !ctx.cancelled && !wasSecond) {
    const enemy = opp(mover);
    const enemyRoyalLost = next.royalsLost && next.royalsLost[enemy];
    const gaveCheck = inCheck(next, enemy);
    // next.turn is the enemy right now, so legalMoves(next) checks whether
    // they have any reply at all (checkmate / stalemate end the game).
    const enemyCanReply = !gaveCheck && !enemyRoyalLost && legalMoves(next).length > 0;
    if (enemyCanReply) {
      const secondMove = { color: mover, excludeId: m.piece.id };
      const candidate = { ...next, turn: mover, secondMove };
      if (legalMoves(candidate).length > 0) {
        next.turn = mover;
        next.secondMove = secondMove;
        next.full = s.full;   // Black's half-move only counts once the turn really ends
        secondGranted = true;
      }
    }
  }

  // Skip item: applies when the turn actually passes to the opponent.
  if (!secondGranted && next.skipTurn === next.turn) {
    const skipped = next.skipTurn;
    next.skipTurn = null;
    // A player with no legal moves is checkmated (or stalemated): let that
    // stand instead of skipping them.
    if (legalMoves(next).length) {
      next.turn = opp(next.turn);
      next.ep = null;
      announce(next, `Skip! ${colorName(skipped)} loses a turn.`, { kind: 'item', icon: 'skip_next' });
    }
  }
  expireModifiers(next);
  if (options.chaos?.enabled) {
    next = chaosStep(next, options.chaos);
    next = scheduledStep(next);
  }
  return next;
}

// =====================================================================
//  ACTIVATING RULES & TRIGGERING EVENTS (used by chaos and manual play)
//  Each returns a NEW state, or null if it couldn't be done safely.
// =====================================================================

// A change is unsafe if it removes a royal piece, or newly leaves the side
// that is NOT to move in check (the side to move could just take the king).
function isSafeChange(prev, next) {
  const royals = st => { const n = { w: 0, b: 0 }; forEachPiece(st, p => { if (isRoyal(st, p)) n[p.color]++; }); return n; };
  const a = royals(prev), b = royals(next);
  if (b.w < a.w || b.b < a.b) return false;
  // No Guardrails also switches off the item/event safety check: kings may
  // be left attacked by a random event or item.
  if (hasModifier(next, NO_GUARDRAILS_ID) || hasModifier(prev, NO_GUARDRAILS_ID)) return true;
  const exposed = st => inCheck(st, opp(st.turn));
  return !exposed(next) || exposed(prev);
}

function activateModifier(s, id, { duration = null } = {}) {
  const def = MODIFIERS[id];
  if (!def || def.kind !== 'rule' || s.modifiers.some(m => m.id === id)) return null;
  const next = structuredClone(s);
  const inst = { id, data: {}, expiresAt: duration ? next.ply + duration : null };
  next.modifiers.push(inst);
  if (def.setup && def.setup(next, inst) === false) return null;
  return isSafeChange(s, next) ? next : null;
}

function deactivateModifier(s, id) {
  const next = structuredClone(s);
  const inst = next.modifiers.find(m => m.id === id);
  if (!inst) return null;
  MODIFIERS[id]?.teardown?.(next, inst);
  next.modifiers = next.modifiers.filter(m => m !== inst);
  return next;
}

function triggerEvent(s, id) {
  const def = MODIFIERS[id];
  if (!def || def.kind !== 'event') return null;
  const next = structuredClone(s);
  if (def.trigger(next) === false) return null;
  return isSafeChange(s, next) ? next : null;
}

function expireModifiers(s) {
  for (const inst of [...s.modifiers]) {
    if (inst.expiresAt == null || s.ply < inst.expiresAt) continue;
    const def = MODIFIERS[inst.id];
    def?.teardown?.(s, inst);
    s.modifiers = s.modifiers.filter(m => m !== inst);
    announce(s, `${def?.name ?? inst.id} wore off.`, { kind: 'expire' });
  }
}

// ----- Chaos director --------------------------------------------------
// Every few plies, applies a random rule (for a while) or fires a random event.
const CHAOS_PACE = { calm: [8, 12], normal: [4, 7], wild: [2, 3] };

function chaosStep(s, { pace = 'normal' } = {}) {
  const [lo, hi] = CHAOS_PACE[pace] || CHAOS_PACE.normal;
  s.chaos.countdown = (s.chaos.countdown ?? randInt(lo, hi)) - 1;
  if (s.chaos.countdown > 0) return s;
  s.chaos.countdown = randInt(lo, hi);

  const active = new Set(s.modifiers.map(m => m.id));
  const all = Object.values(MODIFIERS).filter(d => d.chaos);
  const rules = all.filter(d => d.kind === 'rule' && !active.has(d.id));
  const events = all.filter(d => d.kind === 'event');

  for (let attempt = 0; attempt < 10; attempt++) {
    const useRule = rules.length && (!events.length || Math.random() < 0.45);
    const def = randomChoice(useRule ? rules : events);
    const mark = s.log.length;
    let next, header;
    if (useRule) {
      const duration = randInt(...(def.duration || [8, 12]));
      next = activateModifier(s, def.id, { duration });
      header = `Chaos! ${def.name} for ${duration} turns — ${def.description}`;
    } else {
      next = triggerEvent(s, def.id);
      header = `Chaos! ${def.name}`;
    }
    if (next) {
      next.log.splice(mark, 0, { text: header, kind: 'chaos', modifier: def.id });
      return next;
    }
  }
  return s;
}

// ----- Scheduled events ------------------------------------------------
// Events with `schedule` fire automatically on a fixed cadence instead of
// being picked at random by the chaos director (which ignores `chaos: false`
// events). schedule.every = N means: fire once every N plies have been played.
// Scheduled events run whether chaos mode is on or not, but nothing fires
// once the game is already decided.
function scheduledStep(s) {
  for (const def of Object.values(MODIFIERS)) {
    const every = def.kind === 'event' && def.schedule && def.schedule.every;
    if (!every || s.ply === 0 || s.ply % every !== 0) continue;
    if (gameResult(s, legalMoves(s))) continue;
    const next = triggerEvent(s, def.id);
    if (next) s = next;
  }
  return s;
}

// =====================================================================
//  GAME SETUP & RESULT
// =====================================================================
// Layout: one string per row, top row first. Uppercase = White, lowercase = Black,
// '.' = empty square, '#' = no square (void).
const STANDARD_LAYOUT = [
  'rnbqkbnr',
  'pppppppp',
  '........',
  '........',
  '........',
  '........',
  'PPPPPPPP',
  'RNBQKBNR',
];

function createState({ layout = STANDARD_LAYOUT, modifiers = [] } = {}) {
  const rows = layout.length, cols = layout[0].length;
  const board = layout.map(line => [...line].map(ch => {
    if (ch === '.' || ch === '#') return null;
    const type = ch.toLowerCase();
    if (!PIECE_TYPES[type]) throw new Error(`Unknown piece letter "${ch}"`);
    return makePiece(type, ch === type ? 'b' : 'w');
  }));
  const tiles = layout.map(line => [...line].map(ch => ({ void: ch === '#' })));
  let s = {
    rows, cols, board, tiles,
    turn: 'w', ep: null, half: 0, full: 1, ply: 0,
    lastMove: null,
    modifiers: [],
    inventory: { w: [], b: [] },
    itemUsed: false,
    skipTurn: null,
    secondMove: null,
    chaos: { countdown: null },
    hasRoyal: { w: false, b: false },
    royalsLost: { w: null, b: null },
    log: [],
  };
  forEachPiece(s, p => { if (pieceDef(p).royal) s.hasRoyal[p.color] = true; });
  for (const id of modifiers) s = activateModifier(s, id) || s;
  forEachPiece(s, p => { if (isRoyal(s, p)) s.hasRoyal[p.color] = true; });
  return s;
}

function insufficientMaterial(s) {
  const minors = [];
  let enough = false;
  forEachPiece(s, (p, r, c) => {
    const def = pieceDef(p);
    if (isRoyal(s, p)) return;
    if (!def.minor) enough = true;
    minors.push({ type: p.type, shade: (r + c) % 2 });
  });
  if (enough) return false;
  if (minors.length <= 1) return true;
  return minors.every(m => m.type === 'b' && m.shade === minors[0].shade);
}

// Returns null while the game is ongoing, else { winner: 'w'|'b'|null, text }.
function gameResult(s, legal, { repetitions = 1 } = {}) {
  let result = null;
  // A side that started with a royal piece loses as soon as ANY of its royal
  // pieces is captured (a king normally; both kings in Double Trouble; the
  // queen while Down with the Patriarchy is active). A side whose only royal
  // is missing also loses — e.g. a king captured while it was not royal under
  // Down with the Patriarchy, once that rule wears off.
  const royalsLeft = { w: 0, b: 0 };
  forEachPiece(s, p => { if (isRoyal(s, p)) royalsLeft[p.color]++; });
  let lost = null;
  for (const c of ['w', 'b']) {
    if (!s.hasRoyal[c]) continue;
    if (s.royalsLost && s.royalsLost[c]) { lost = c; break; }
    if (royalsLeft[c] === 0) { lost = c; break; }
  }

  if (lost) {
    const kind = s.royalsLost ? s.royalsLost[lost] : null;
    result = { winner: opp(lost), text: kind === 'q'
      ? `${colorName(opp(lost))} captured the queen!`
      : `${colorName(opp(lost))} captured the king!` };
  }
  else if (!legal.length)
    result = inCheck(s, s.turn)
      ? { winner: opp(s.turn), text: `Checkmate! ${colorName(opp(s.turn))} wins` }
      : { winner: null, text: 'Stalemate — draw' };
  else if (s.half >= 100) result = { winner: null, text: 'Draw by 50-move rule' };
  else if (insufficientMaterial(s)) result = { winner: null, text: 'Draw by insufficient material' };
  else if (repetitions >= 3) result = { winner: null, text: 'Draw by threefold repetition' };

  for (const h of hooks(s, 'checkResult')) {
    const r = h({ legal, result });
    if (r !== undefined) result = r;
  }
  return result;
}

// Position identity for threefold repetition.
function positionKey(s, legal) {
  let k = s.rows + 'x' + s.cols + ':';
  for (let r = 0; r < s.rows; r++)
    for (let c = 0; c < s.cols; c++) {
      const p = s.board[r][c];
      if (s.tiles[r][c].void) k += '#';
      else if (!p) k += '.';
      else k += (p.color === 'w' ? p.type.toUpperCase() : p.type) + (pieceDef(p).trackMoved && !p.moved ? '*' : '');
    }
  k += s.turn + s.modifiers.map(m => m.id).join(',');
  if (s.secondMove) k += '|dm:' + s.secondMove.excludeId;
  k += legal.some(m => m.ep) ? sqName(s, s.ep.sq[0], s.ep.sq[1]) : '-';
  return k;
}

// Standard Algebraic Notation for move m (call before playing it).
function moveSAN(s, m, promoType, legal) {
  const def = pieceDef(m.piece);
  let san;
  if (m.castle) san = m.castle.side === 'K' ? 'O-O' : 'O-O-O';
  else {
    const dest = sqName(s, m.tr, m.tc), cap = !!m.captured;
    if (def.letter === '') san = (cap ? FILES[m.fc] + 'x' : '') + dest;
    else {
      const others = legal.filter(o => o.piece.type === m.piece.type && o.tr === m.tr && o.tc === m.tc &&
                                       (o.fr !== m.fr || o.fc !== m.fc));
      let dis = '';
      if (others.length) {
        if (!others.some(o => o.fc === m.fc)) dis = FILES[m.fc];
        else if (!others.some(o => o.fr === m.fr)) dis = String(s.rows - m.fr);
        else dis = sqName(s, m.fr, m.fc);
      }
      san = def.letter + dis + (cap ? 'x' : '') + dest;
    }
    if (m.promo) san += '=' + PIECE_TYPES[promoType || def.promotesTo[0]].letter;
  }
  const ns = applyMove(s, m, promoType);
  if (inCheck(ns, ns.turn)) san += legalMoves(ns).length ? '+' : '#';
  return san;
}
