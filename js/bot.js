'use strict';
// =====================================================================
//  BOT — the built-in half of the hybrid opponent
//
//  A small alpha-beta searcher that runs on OUR rules engine (legalMoves /
//  applyMove), so it automatically understands every chaos rule (Leapfrog,
//  Forced Capture, Portals, Crumbling Board, …) and makes item decisions
//  with heuristics. When the position is plain, standard 8×8 chess with no
//  active modifiers, the UI lets Stockfish (WASM) pick the move instead —
//  see cleanFen() and ui.js.
//
//  This file is loaded both by the page and by bot-worker.js, and is usable
//  from Node for tests. It never touches the DOM.
// =====================================================================
const Bot = (function () {
  // Difficulty settings. `sf*` drive Stockfish (skill 0–20, think time in ms);
  // `depth` / `timeMs` bound the built-in search; `jitter` adds eval noise and
  // `pickSlack` lets Easy pick among near-best moves for variety.
  const LEVELS = {
    easy:   { sfSkill: 0,  sfTime: 120,  depth: 1, timeMs: 150,  jitter: 60, pickSlack: 110, itemNoise: 45 },
    medium: { sfSkill: 7,  sfTime: 350,  depth: 2, timeMs: 400,  jitter: 10, pickSlack: 20,  itemNoise: 12 },
    hard:   { sfSkill: 15, sfTime: 1100, depth: 4, timeMs: 1400, jitter: 0,  pickSlack: 0,   itemNoise: 0 },
  };

  const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  const MATE = 90000;

  // Piece-square tables (white's point of view, row 0 = rank 8 → row 7 = rank 1).
  const PST = {
    p: [ 0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10,
         5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5,
         5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0 ],
    n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30,
        -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30,
        -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
    b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10,
        -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10,
        -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
    r: [ 0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5,
        -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5,
        -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0 ],
    q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10,
        -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10,
        -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
    k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
        -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
        -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10,
         20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
  };

  // Rough static worth of each item, used only to choose what to swap out
  // when the bot's box is full and a new item arrives.
  const ITEM_WORTH = {
    skip: 100, restoration: 50, reinforcements: 42, swap: 36, earthquake: 32,
    sinkhole: 30, mirror: 26, 'grand-shuffle': 24, shuffle: 22, expansion: 20, squeeze: 16,
  };
  const itemWorth = id => ITEM_WORTH[id] != null ? ITEM_WORTH[id] : 20;

  // ----- Evaluation ------------------------------------------------------
  function genericPos(s, p, r, c) {
    if (p.type === 'p') {
      const adv = p.color === 'w' ? (s.rows - 1 - r) : r;   // rows advanced from own back rank
      return adv * 8;
    }
    if (p.type === 'k') return 0;
    const dist = Math.abs(r - (s.rows - 1) / 2) + Math.abs(c - (s.cols - 1) / 2);
    return (p.type === 'n' ? 14 : 7) - dist * 3;
  }

  // Material + piece-square score from `color`'s point of view.
  function evaluateFor(s, color) {
    let score = 0;
    const standard = s.rows === 8 && s.cols === 8;
    for (let r = 0; r < s.rows; r++) {
      for (let c = 0; c < s.cols; c++) {
        const p = s.board[r][c];
        if (!p) continue;
        const val = VALUE[p.type] != null ? VALUE[p.type] : (PIECE_TYPES[p.type] ? PIECE_TYPES[p.type].value * 100 : 0);
        let pos = 0;
        if (standard && PST[p.type]) pos = PST[p.type][(p.color === 'w' ? r : 7 - r) * 8 + c];
        else pos = genericPos(s, p, r, c);
        score += p.color === color ? val + pos : -(val + pos);
      }
    }
    return score;
  }

  function mvvLva(m) {
    let sc = 0;
    if (m.captured) {
      // Capturing your own piece (Self-Capture) loses material, so order it
      // last instead of treating it like a winning capture.
      if (m.captured.color === m.piece.color) sc -= 2000 + (VALUE[m.captured.type] || 0);
      else {
        sc += 1000 + (VALUE[m.captured.type] || 0) - (VALUE[m.piece.type] || 0) / 10;
        if (m.captured.type === 'k') sc += 50000;   // No Guardrails: taking a king wins
      }
    }
    if (m.ep) sc += 1000;
    if (m.promo) sc += 800;
    if (m.castle) sc += 60;
    return sc;
  }
  const orderMoves = moves => moves.slice().sort((a, b) => mvvLva(b) - mvvLva(a));
  const sameMove = (a, b) => a.fr === b.fr && a.fc === b.fc && a.tr === b.tr && a.tc === b.tc;
  const moveOut = m => ({ fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, promo: m.promo ? 'q' : null });

  let nodes = 0;

  function negamax(s, depth, alpha, beta, cfg, deadline, aborted, ply) {
    nodes++;
    if ((nodes & 511) === 0 && Date.now() > deadline) { aborted.flag = true; return 0; }
    // No Guardrails can leave a royal piece captured: losing a royal loses.
    if (s.royalsLost) {
      if (s.royalsLost[s.turn]) return -(MATE - ply);
      if (s.royalsLost[opp(s.turn)]) return MATE - ply;
    }
    const legal = legalMoves(s);
    if (!legal.length) return inCheck(s, s.turn) ? -(MATE - ply) : 0;
    if (depth <= 0) {
      const jitter = cfg.jitter ? (Math.random() * 2 - 1) * cfg.jitter : 0;
      return evaluateFor(s, s.turn) + jitter;
    }
    let best = -Infinity;
    for (const m of orderMoves(legal)) {
      const child = applyMove(s, m, m.promo ? 'q' : undefined);
      const sc = -negamax(child, depth - 1, -beta, -alpha, cfg, deadline, aborted, ply + 1);
      if (aborted.flag) return 0;
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    return best;
  }

  // Picks a move for `color` (whose turn it is in `state`).
  // Returns { fr, fc, tr, tc, promo } or null. Iterative deepening up to
  // cfg.depth within cfg.timeMs, so chaotic positions with big branching
  // factors still answer in time.
  function chooseMove(state, color, levelKey) {
    const cfg = LEVELS[levelKey] || LEVELS.medium;
    if (!state || state.turn !== color) return null;
    const s = state;
    const rootMoves = legalMoves(s);
    if (!rootMoves.length) return null;
    nodes = 0;
    const deadline = Date.now() + cfg.timeMs;
    let orderedIds = null;      // best-first order from the previous iteration
    let completed = null;       // [{ move, score }] from the last finished iteration
    for (let depth = 1; depth <= cfg.depth; depth++) {
      const aborted = { flag: false };
      let moves = rootMoves.slice();
      if (orderedIds) moves.sort((a, b) => orderedIds.get(b) - orderedIds.get(a));
      else moves = orderMoves(moves);
      const scored = [];
      let alpha = -Infinity;
      for (const m of moves) {
        const child = applyMove(s, m, m.promo ? 'q' : undefined);
        const sc = -negamax(child, depth - 1, -Infinity, -alpha, cfg, deadline, aborted, 1);
        if (aborted.flag) break;
        scored.push({ move: m, score: sc });
        if (sc > alpha) alpha = sc;
      }
      if (aborted.flag || !scored.length) break;
      completed = scored;
      orderedIds = new Map(scored.map(x => [x.move, x.score]));
      if (Math.abs(alpha) > MATE - 1000) break;     // forced mate found
      if (Date.now() > deadline) break;
    }
    if (!completed) {
      // Out of time before even depth 1 finished — just play the best-looking move.
      return moveOut(orderMoves(rootMoves)[0]);
    }
    const bestScore = Math.max(...completed.map(x => x.score));
    let pool = completed.filter(x => x.score >= bestScore - cfg.pickSlack);
    if (!pool.length) pool = completed;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return moveOut(pick.move);
  }

  // ----- Item decisions ----------------------------------------------------
  function countVoids(s) {
    let n = 0;
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) if (s.tiles[r][c].void) n++;
    return n;
  }

  // Should the bot use one of its items before moving? Returns the slot index
  // or -1. Each option is simulated with the real engine (useItem) and scored
  // by the resulting position, so event items are only spent when the outcome
  // looks helpful; Skip (an extra turn) and Restoration (pure upside) are
  // always used.
  function chooseItem(state, color, levelKey) {
    const cfg = LEVELS[levelKey] || LEVELS.medium;
    const s = state;
    if (!s || s.turn !== color || s.itemUsed) return -1;
    const inv = (s.inventory && s.inventory[color]) || [];
    if (!inv.length) return -1;
    const base = evaluateFor(s, color);
    const voidsNow = countVoids(s);
    let bestIdx = -1, bestGain = -Infinity;
    for (let i = 0; i < inv.length; i++) {
      const id = inv[i];
      if (!ITEMS[id]) continue;
      let after = null;
      try { after = useItem(s, color, i); } catch (e) { after = null; }
      if (!after) continue;
      if (!legalMoves(after).length) continue;      // never item ourselves into mate/stalemate
      let gain = evaluateFor(after, color) - base;
      if (after.skipTurn === opp(color)) gain += 260; // opponent loses their next turn
      const voidsAfter = countVoids(after);
      if (voidsAfter < voidsNow) gain += 25 * (voidsNow - voidsAfter);
      if (id === 'restoration') gain += 30;
      if (cfg.itemNoise) gain += (Math.random() * 2 - 1) * cfg.itemNoise;
      if (gain > bestGain) { bestGain = gain; bestIdx = i; }
    }
    if (bestIdx < 0) return -1;
    const threshold = inv[bestIdx] === 'skip' ? 50 : 25;
    return bestGain >= threshold ? bestIdx : -1;
  }

  // Which slot to overwrite when the bot's box is full and item `newId` is
  // rolled: returns an index, or -1 to discard the new item.
  function replaceChoice(inv, newId) {
    if (!inv.length) return -1;
    let weakest = 0;
    for (let i = 1; i < inv.length; i++) if (itemWorth(inv[i]) < itemWorth(inv[weakest])) weakest = i;
    return itemWorth(newId) > itemWorth(inv[weakest]) + 5 ? weakest : -1;
  }

  // ----- Standard-chess detection for Stockfish -----------------------------
  // Returns a FEN string when the position is plain 8×8 chess with no active
  // modifiers, no missing/portal squares and only standard pieces — i.e. when
  // Stockfish's opinion is trustworthy. Otherwise null (the built-in engine
  // handles the move).
  function cleanFen(s) {
    if (!s || s.rows !== 8 || s.cols !== 8) return null;
    if (s.modifiers && s.modifiers.length) return null;
    const rows = [];
    let wk = 0, bk = 0;
    for (let r = 0; r < 8; r++) {
      let row = '', empty = 0;
      for (let c = 0; c < 8; c++) {
        const t = s.tiles[r][c];
        if (t.void || t.portal) return null;
        const p = s.board[r][c];
        if (!p) { empty++; continue; }
        if (!['p', 'n', 'b', 'r', 'q', 'k'].includes(p.type) || !['w', 'b'].includes(p.color)) return null;
        if (p.type === 'k') { if (p.color === 'w') wk++; else bk++; }
        if (empty) { row += empty; empty = 0; }
        row += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
      if (empty) row += empty;
      rows.push(row);
    }
    if (wk !== 1 || bk !== 1) return null;
    const pieceAt = (r, c, type, color) => {
      const p = s.board[r][c];
      return !!(p && p.type === type && p.color === color && !p.moved);
    };
    let castling = '';
    if (pieceAt(7, 4, 'k', 'w')) {
      if (pieceAt(7, 7, 'r', 'w')) castling += 'K';
      if (pieceAt(7, 0, 'r', 'w')) castling += 'Q';
    }
    if (pieceAt(0, 4, 'k', 'b')) {
      if (pieceAt(0, 7, 'r', 'b')) castling += 'k';
      if (pieceAt(0, 0, 'r', 'b')) castling += 'q';
    }
    const ep = s.ep && s.ep.sq ? sqName(s, s.ep.sq[0], s.ep.sq[1]) : '-';
    const half = Math.max(0, Math.min(999, s.half | 0));
    const full = Math.max(1, Math.min(9999, s.full | 0));
    return `${rows.join('/')} ${s.turn} ${castling || '-'} ${ep} ${half} ${full}`;
  }

  // Maps a UCI bestmove ("e2e4", "e7e8q") to a legal move object + promo type
  // from `legal`; returns null if it isn't among our legal moves.
  function fromUci(legal, uci) {
    if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
    const fc = uci.charCodeAt(0) - 97, fr = 8 - parseInt(uci[1], 10);
    const tc = uci.charCodeAt(2) - 97, tr = 8 - parseInt(uci[3], 10);
    const promo = uci.length > 4 ? uci[4] : null;
    const m = legal.find(x => x.fr === fr && x.fc === fc && x.tr === tr && x.tc === tc);
    if (!m) return null;
    if (m.promo) {
      const list = (PIECE_TYPES[m.piece.type].promotesTo || ['q']);
      const pt = promo || 'q';
      if (!list.includes(pt)) return null;
      return { move: m, promoType: pt };
    }
    if (promo) return null;
    return { move: m, promoType: undefined };
  }

  return {
    LEVELS, VALUE, cleanFen, evaluateFor, chooseMove, chooseItem, replaceChoice,
    itemWorth, fromUci, fromUciRaw: fromUci,
  };
})();
