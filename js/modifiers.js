'use strict';
// =====================================================================
//  MODIFIERS
//
//  Two kinds:
//
//  RULES  (kind: 'rule')  - stay active and bend the rules through hooks.
//    The chaos director activates them for `duration` [min, max] plies;
//    when applied manually they last until removed.
//
//  EVENTS (kind: 'event') - one-shot happenings, via trigger(s).
//    Return false from trigger if the event can't happen right now.
//
//  Common fields: id, name, description, origin (game a rule is borrowed
//  from), chaos (false = never picked randomly).
//
//  Rule hooks - every hook receives (state, inst, ...). `inst` is this
//  rule's entry in state.modifiers; keep memory in `inst.data`.
//
//    setup(s, inst)                 when activated (return false to refuse)
//    teardown(s, inst)              when removed or expired
//    modifyMoves(s, inst, { piece, r, c, moves, attacks }) -> moves
//        Change one piece's candidate moves. `attacks` is true during
//        check detection. Moves are still checked for king safety after.
//    filterLegal(s, inst, moves) -> moves
//        Change the final legal-move list ("you must capture if you can").
//    onApply(s, inst, move)
//        DETERMINISTIC board effects of a move (no randomness!). Runs during
//        legality testing too, so the king-safety check respects it.
//        Only change s.board / s.ep.
//    resolveMove(s, inst, ctx)
//        Before a real move happens. ctx = { move, promoType, cancelled }.
//        Set ctx.cancelled = true to make it fail (the turn still passes),
//        or replace ctx.move. Randomness is fine here.
//    afterMove(s, inst, move, ctx)
//        After a real move. `s` is a private copy: change anything.
//    checkResult(s, inst, { legal, result }) -> result | undefined
//
//  Random events and rule activations are rejected automatically if they
//  would remove a king or leave the player who just moved in check.
//
//  announce(s, text, extra) adds a message. extra.dice = { ... } shows a
//  dice roll animation (see Dice Combat). extra.itemRoll = { w, b } (item
//  ids) shows the Item Roulette popup, after which the UI puts the rolled
//  items into the players' inventories (see items.js). extra.icon overrides
//  the icon shown for the message in the move list.
// =====================================================================

// ---------------------------------------------------------------------
//  RULES
// ---------------------------------------------------------------------

// D&D-style combat stats: d20 + attack bonus must meet the target's armour class.
const COMBAT_STATS = {
  p: { atk: 1, ac: 9 },
  n: { atk: 3, ac: 12 },
  b: { atk: 3, ac: 12 },
  r: { atk: 4, ac: 14 },
  q: { atk: 5, ac: 16 },
  k: { atk: 2, ac: 18 },
};
const combatStats = type =>
  COMBAT_STATS[type] || { atk: Math.round(PIECE_TYPES[type].value / 2), ac: 10 + PIECE_TYPES[type].value };

defineModifier({
  id: 'dice-combat', icon: 'casino',
  name: 'Dice Combat',
  origin: 'Dungeons & Dragons',
  description: 'Captures are decided by a d20: even rolls capture, odd rolls fail (wasting the turn). Rolling a 1 backfires — the defending piece captures the attacker automatically.',
  duration: [8, 14],
  resolveMove(s, inst, ctx) {
    const m = ctx.move;
    if (!m.captured) return;
    const roll = randInt(1, 20);
    const even = roll % 2 === 0;
    const who = `${colorName(m.piece.color)}'s ${pieceName(m.piece)}`;
    const defWho = `${colorName(m.captured.color)}'s ${pieceName(m.captured)}`;
    let verdict, text;
    if (roll === 1) {
      verdict = 'counter-captured!';
      text = `${who} attacks the ${pieceName(m.captured)} on ${sqName(s, m.tr, m.tc)}: rolled 1 — ${defWho} captures the attacker automatically!`;
    } else if (even) {
      verdict = 'even — capture!';
      text = `${who} attacks the ${pieceName(m.captured)} on ${sqName(s, m.tr, m.tc)}: rolled ${roll} (even) — capture succeeds!`;
    } else {
      verdict = 'odd — failed!';
      text = `${who} attacks the ${pieceName(m.captured)} on ${sqName(s, m.tr, m.tc)}: rolled ${roll} (odd) — capture fails!`;
    }
    announce(s, text, {
      kind: 'dice',
      dice: {
        sides: 20, roll, bonus: 0, target: 0, success: even,
        title: `${PIECE_TYPES[m.piece.type].name} attacks ${PIECE_TYPES[m.captured.type].name}`,
        verdict,
      },
    });
    if (roll === 1) {
      // The defending piece captures the attacker automatically: it moves to
      // the attacker's square (or for en passant, from the captured pawn's
      // square) and the attacker is removed. Then the turn passes.
      const attacker = m.piece;
      const [dr, dc] = m.capSq || [m.tr, m.tc];
      const defender = s.board[dr] && s.board[dr][dc] ? s.board[dr][dc] : null;
      const attackerRoyal = isRoyal(s, attacker);
      s.board[m.fr][m.fc] = null;
      s.board[dr][dc] = null;
      if (m.tr !== dr || m.tc !== dc) s.board[m.tr][m.tc] = null;
      if (defender) {
        let moved = { ...defender, moved: true };
        if (pieceDef(defender).promotesTo && m.fr === lastRow(s, defender.color)) moved = { ...moved, type: 'q' };
        s.board[m.fr][m.fc] = moved;
      }
      if (attackerRoyal) s.royalsLost = { ...(s.royalsLost || { w: null, b: null }), [attacker.color]: attacker.type };
      ctx.cancelled = true;
    } else if (!even) {
      ctx.cancelled = true;
    }
  },
});

defineModifier({
  id: 'forced-capture', icon: 'double_arrow',
  name: 'Forced Capture',
  origin: 'Checkers',
  description: 'If you can capture something, you must.',
  duration: [6, 10],
  filterLegal(s, inst, moves) {
    const captures = moves.filter(m => m.captured);
    return captures.length ? captures : moves;
  },
});

defineModifier({
  id: 'leapfrog', icon: 'north_east',
  name: 'Leapfrog',
  origin: 'Checkers',
  description: 'Any piece may hop diagonally over an adjacent piece to the empty square beyond (pawns only hop forward). Hops don\'t capture.',
  duration: [6, 10],
  modifyMoves(s, inst, { piece, r, c, moves, attacks }) {
    if (attacks) return moves;
    const dirs = piece.type === 'p' ? [[1, 1], [1, -1]] : DIRS.diag;
    const f = forward(piece.color);
    for (const [df, ds] of dirs) {
      const mr = r + df * f, mc = c + ds, tr = r + 2 * df * f, tc = c + 2 * ds;
      if (!onBoard(s, mr, mc) || !s.board[mr][mc] || !onBoard(s, tr, tc) || s.board[tr][tc]) continue;
      if (moves.some(m => m.tr === tr && m.tc === tc)) continue;
      moves.push({ fr: r, fc: c, tr, tc, piece, captured: null, hop: true });
    }
    return moves;
  },
});

defineModifier({
  id: 'crumbling-board', icon: 'landslide',
  name: 'Crumbling Board',
  description: 'Every 2 full moves, a random empty square falls away. Nothing can enter or pass through it.',
  duration: [10, 16],
  setup(s, inst) { inst.data.plies = 0; },
  afterMove(s, inst) {
    if (++inst.data.plies % 4 !== 0) return;
    const empties = emptySquares(s);
    if (!empties.length) return;
    const [r, c] = randomChoice(empties);
    s.tiles[r][c].void = true;
    if (s.ep && s.ep.sq[0] === r && s.ep.sq[1] === c) s.ep = null;
    announce(s, `${sqName(s, r, c)} crumbled away!`);
  },
});

defineModifier({
  id: 'shapeshifters', icon: 'transform',
  name: 'Shapeshifters',
  description: 'After each move, the piece that moved has a 25% chance to turn into a different random piece. Kings are immune.',
  duration: [6, 10],
  afterMove(s, inst, move, ctx) {
    if (ctx.cancelled) return;
    const at = s.lastMove?.to;
    const p = at && s.board[at[0]][at[1]];
    if (!p || p.id !== move.piece.id || pieceDef(p).royal || Math.random() >= 0.25) return;
    const newType = randomChoice(['n', 'b', 'r', 'q'].filter(t => t !== p.type));
    transformPiece(s, at[0], at[1], newType);
    announce(s, `${colorName(p.color)}'s ${pieceName(p)} on ${sqName(s, ...at)} became a ${PIECE_TYPES[newType].name.toLowerCase()}!`);
  },
});

const findPortalPartner = (s, r, c) => {
  const id = s.tiles[r][c].portal?.id;
  if (!id) return null;
  for (let rr = 0; rr < s.rows; rr++)
    for (let cc = 0; cc < s.cols; cc++)
      if ((rr !== r || cc !== c) && s.tiles[rr][cc].portal?.id === id && onBoard(s, rr, cc)) return [rr, cc];
  return null;
};

defineModifier({
  id: 'portals', icon: 'lens_blur',
  name: 'Portals',
  description: 'Two linked portals open. A piece that ends its move on one comes out of the other, if that square is free.',
  duration: [10, 16],
  setup(s, inst) {
    const empties = shuffle(emptySquares(s, r => r >= 2 && r < s.rows - 2));
    for (let i = 0; i < empties.length; i++)
      for (let j = i + 1; j < empties.length; j++) {
        const [a, b] = [empties[i], empties[j]];
        if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 4) continue;
        s.tiles[a[0]][a[1]].portal = { id: 'portal' };
        s.tiles[b[0]][b[1]].portal = { id: 'portal' };
        announce(s, `Portals opened on ${sqName(s, ...a)} and ${sqName(s, ...b)}.`);
        return;
      }
    return false;
  },
  teardown(s) {
    for (const row of s.tiles) for (const t of row) delete t.portal;
  },
  onApply(s, inst, m) {
    const partner = findPortalPartner(s, m.tr, m.tc);
    if (!partner || s.board[partner[0]][partner[1]]) return;
    let p = s.board[m.tr][m.tc];
    if (!p) return;
    const def = pieceDef(p);
    if (def.promotesTo && partner[0] === lastRow(s, p.color)) p = { ...p, type: def.promotesTo[0] };
    s.board[partner[0]][partner[1]] = p;
    s.board[m.tr][m.tc] = null;
    s.ep = null;
  },
  afterMove(s, inst, move, ctx) {
    if (ctx.cancelled) return;
    const partner = findPortalPartner(s, move.tr, move.tc);
    if (partner && !s.board[move.tr][move.tc] && s.board[partner[0]][partner[1]]?.id === move.piece.id)
      announce(s, `The ${pieceName(move.piece)} warped to ${sqName(s, ...partner)}!`);
  },
});

defineModifier({
  id: 'self-capture', icon: 'back_hand',
  name: 'Self-Capture',
  description: 'You may capture your own pieces (except kings and royal pieces) as if they were enemy pieces. Capturing your own piece still uses your move.',
  duration: [8, 14],
});

defineModifier({
  id: 'down-with-the-patriarchy', icon: 'female',
  name: 'Down with the Patriarchy',
  description: 'While active, each side\'s queen is royal instead of its king: check and checkmate target the queen. The king is an ordinary piece, but when this rule wears off the king is royal again — and if it was captured, that side loses.',
  duration: [8, 14],
});

defineModifier({
  id: 'double-move', icon: 'keyboard_double_arrow_right',
  name: 'Double Move',
  description: 'Each turn you may move two different pieces: after your first move, if it does not give check or end the game, you make a second move with another piece. Each move must be legal on its own; if no other piece can move, the turn passes.',
  duration: [8, 14],
});

defineModifier({
  id: 'no-guardrails', icon: 'lock_open',
  name: 'No Guardrails',
  description: 'The safety rails are off: you may move into check, leave your king in check, ignore check, and castle while or through check. Items and events may also leave kings attacked. Capturing the king still ends the game.',
  duration: [8, 14],
});

defineModifier({
  id: 'double-trouble', icon: 'view_column',
  name: 'Double Trouble',
  chaos: false,
  description: 'The board is doubled from left to right and every piece is duplicated on the new half: each side has two independent armies and two royal kings. Losing either king loses the game.',
  setup(s) {
    // Duplicate the board left-to-right: columns 0..cols-1 are copied into
    // cols..2*cols-1 with fresh, independent pieces (new ids).
    for (let r = 0; r < s.rows; r++) {
      const extra = s.board[r].map(p => p ? makePiece(p.type, p.color, { moved: p.moved }) : null);
      s.board[r] = s.board[r].concat(extra);
      const extraTiles = s.tiles[r].map(t => ({ ...t }));
      s.tiles[r] = s.tiles[r].concat(extraTiles);
    }
    s.cols *= 2;
    announce(s, 'Double Trouble! The board doubled and every piece was duplicated!');
  },
});

// ---------------------------------------------------------------------
//  EVENTS (one-shot randomizers)
// ---------------------------------------------------------------------

defineModifier({
  id: 'earthquake', icon: 'landscape',
  kind: 'event',
  name: 'Earthquake',
  description: 'A random rank slides one square sideways, wrapping around. Pieces that land on missing squares fall into the void.',
  trigger(s) {
    const candidates = [];
    for (let r = 0; r < s.rows; r++) if (s.board[r].some(Boolean)) candidates.push(r);
    if (!candidates.length) return false;
    const r = randomChoice(candidates), dir = randomChoice([-1, 1]);
    const row = Array(s.cols).fill(null);
    let fell = 0;
    s.board[r].forEach((p, c) => {
      if (!p) return;
      const nc = (c + dir + s.cols) % s.cols;
      if (s.tiles[r][nc].void) fell++; else row[nc] = p;
    });
    s.board[r] = row;
    s.ep = null;
    announce(s, `Rank ${s.rows - r} slid ${dir > 0 ? 'right' : 'left'}` + (fell ? `, and ${fell} piece${fell > 1 ? 's' : ''} fell into the void!` : '!'));
  },
});

defineModifier({
  id: 'expansion', icon: 'open_in_full',
  kind: 'event',
  name: 'Expansion',
  description: 'The board grows: a new file appears on one edge, or a new rank opens up in the middle.',
  trigger(s) {
    const options = [];
    if (s.cols < 12) options.push('col');
    if (s.rows < 12) options.push('row');
    if (!options.length) return false;
    if (randomChoice(options) === 'col') {
      const left = Math.random() < 0.5;
      insertCol(s, left ? 0 : s.cols);
      announce(s, `A new file appeared on the ${left ? 'left' : 'right'} edge!`);
    } else {
      insertRow(s, Math.floor(s.rows / 2));
      announce(s, 'A new rank opened up in the middle of the board!');
    }
  },
});

defineModifier({
  id: 'squeeze', icon: 'close_fullscreen',
  kind: 'event',
  name: 'Squeeze',
  description: 'An empty rank or file disappears and the board closes up around it.',
  trigger(s) {
    const options = [];
    if (s.rows > 6)
      for (let r = 1; r < s.rows - 1; r++) if (!s.board[r].some(Boolean)) options.push(['row', r]);
    if (s.cols > 6)
      for (let c = 0; c < s.cols; c++) if (!s.board.some(row => row[c])) options.push(['col', c]);
    if (!options.length) return false;
    const [kind, i] = randomChoice(options);
    if (kind === 'row') { announce(s, `Rank ${s.rows - i} vanished!`); removeRow(s, i); }
    else { announce(s, `The ${FILES[i]}-file vanished!`); removeCol(s, i); }
  },
});

defineModifier({
  id: 'mirror', icon: 'flip',
  kind: 'event',
  name: 'Mirror',
  description: 'The whole board flips left-to-right.',
  trigger(s) {
    s.board.forEach(row => row.reverse());
    s.tiles.forEach(row => row.reverse());
    remapCoords(s, (r, c) => [r, s.cols - 1 - c]);
    announce(s, 'The board flipped left-to-right!');
  },
});

defineModifier({
  id: 'swap', icon: 'swap_horiz',
  kind: 'event',
  name: 'Swap',
  description: 'A random White piece and a random Black piece trade places (kings excluded).',
  trigger(s) {
    const pool = { w: [], b: [] };
    forEachPiece(s, (p, r, c) => { if (!pieceDef(p).royal) pool[p.color].push([r, c]); });
    const okFor = (p, r) => !(pieceDef(p).promotesTo && r === lastRow(s, p.color));
    for (let tries = 0; tries < 20 && pool.w.length && pool.b.length; tries++) {
      const a = randomChoice(pool.w), b = randomChoice(pool.b);
      const pa = s.board[a[0]][a[1]], pb = s.board[b[0]][b[1]];
      if (!okFor(pa, b[0]) || !okFor(pb, a[0])) continue;
      s.board[a[0]][a[1]] = pb; s.board[b[0]][b[1]] = pa;
      s.ep = null;
      announce(s, `White's ${pieceName(pa)} and Black's ${pieceName(pb)} swapped places (${sqName(s, ...a)} ⇄ ${sqName(s, ...b)})!`);
      return;
    }
    return false;
  },
});

defineModifier({
  id: 'grand-shuffle', icon: 'shuffle_on',
  kind: 'event',
  name: 'Grand Shuffle',
  description: 'Every piece on both sides — pawns, kings and all — is scattered to a random square anywhere on the board. Pawns landing on their last rank promote to queens.',
  trigger(s) {
    const pieces = [];
    forEachPiece(s, p => pieces.push(p));
    if (pieces.length < 2) return false;
    const squares = [];
    for (let r = 0; r < s.rows; r++)
      for (let c = 0; c < s.cols; c++)
        if (onBoard(s, r, c)) squares.push([r, c]);
    if (squares.length < pieces.length) return false;
    // Try for a layout where neither side is in check; if that's too rare
    // (e.g. 64 pieces on a Double Trouble board), fall back to a layout where
    // at least the side not to move is safe (the engine's safety rule).
    let chosen = null, promoted = 0, fallback = null;
    for (let attempt = 0; attempt < 80 && !chosen; attempt++) {
      const spots = shuffle(squares.slice()).slice(0, pieces.length);
      const order = shuffle(pieces.slice());
      const board = Array.from({ length: s.rows }, () => Array(s.cols).fill(null));
      let promos = 0;
      order.forEach((p, i) => {
        const [r, c] = spots[i];
        if (pieceDef(p).promotesTo && r === lastRow(s, p.color)) { board[r][c] = { ...p, type: 'q' }; promos++; }
        else board[r][c] = p;
      });
      const cand = { ...s, board };
      if (inCheck(cand, opp(s.turn))) continue;      // would be rejected as unsafe
      if (!inCheck(cand, s.turn)) { chosen = board; promoted = promos; }
      else if (!fallback) fallback = { board, promos };
    }
    if (!chosen && fallback) { chosen = fallback.board; promoted = fallback.promos; }
    if (!chosen) return false;
    s.board = chosen;
    s.ep = null;
    announce(s, 'Grand Shuffle! Every piece on both sides was scattered to a random square' +
      (promoted ? ` (${promoted} pawn${promoted > 1 ? 's' : ''} promoted to queen${promoted > 1 ? 's' : ''})` : '') + '!');
  },
});

defineModifier({
  id: 'reinforcements', icon: 'group_add',
  kind: 'event',
  name: 'Reinforcements',
  description: 'Each side gets a random new piece somewhere in its own half.',
  // The chaos event (no `onlyColor`) reinforces both sides. When held as an
  // item, the user's colour is passed so only that player gets the piece.
  trigger(s, onlyColor) {
    const colors = onlyColor === 'w' || onlyColor === 'b' ? [onlyColor] : ['w', 'b'];
    const placed = [];
    for (const color of colors) {
      const inHalf = r => (color === 'w' ? r >= Math.ceil(s.rows / 2) : r < Math.floor(s.rows / 2));
      const spots = emptySquares(s, inHalf);
      if (!spots.length) return false;
      const [r, c] = randomChoice(spots);
      const type = randomChoice(['n', 'n', 'b', 'b', 'r', 'q']);
      s.board[r][c] = makePiece(type, color, { moved: true });
      placed.push(`${colorName(color)} gets a ${PIECE_TYPES[type].name.toLowerCase()} on ${sqName(s, r, c)}`);
    }
    announce(s, placed.join('; ') + '!');
  },
});

defineModifier({
  id: 'restoration', icon: 'restore',
  kind: 'event',
  name: 'Restoration',
  description: 'Every missing square is restored.',
  trigger(s) {
    let n = 0;
    for (const row of s.tiles) for (const t of row) if (t.void) { t.void = false; n++; }
    if (!n) return false;
    announce(s, `${n} missing square${n > 1 ? 's were' : ' was'} restored!`);
  },
});

defineModifier({
  id: 'sinkhole', icon: 'deblur',
  kind: 'event',
  name: 'Sinkhole',
  description: 'An empty 2×2 area of the board collapses.',
  trigger(s) {
    const free = (r, c) => onBoard(s, r, c) && !s.board[r][c];
    const spots = [];
    for (let r = 0; r < s.rows - 1; r++)
      for (let c = 0; c < s.cols - 1; c++)
        if (free(r, c) && free(r + 1, c) && free(r, c + 1) && free(r + 1, c + 1)) spots.push([r, c]);
    if (!spots.length) return false;
    const [r, c] = randomChoice(spots);
    for (const [dr, dc] of [[0, 0], [1, 0], [0, 1], [1, 1]]) s.tiles[r + dr][c + dc].void = true;
    if (s.ep && s.ep.sq[0] - r >= 0 && s.ep.sq[0] - r <= 1 && s.ep.sq[1] - c >= 0 && s.ep.sq[1] - c <= 1) s.ep = null;
    announce(s, `A sinkhole swallowed ${sqName(s, r + 1, c)}–${sqName(s, r, c + 1)}!`);
  },
});

defineModifier({
  id: 'shuffle', icon: 'shuffle',
  kind: 'event',
  name: 'Shuffle',
  description: 'Each side\'s pieces (not kings or pawns) are shuffled among the squares they occupy.',
  trigger(s) {
    let did = false;
    for (const color of ['w', 'b']) {
      const squares = [];
      forEachPiece(s, (p, r, c) => { if (p.color === color && !pieceDef(p).royal && p.type !== 'p') squares.push([r, c]); });
      if (squares.length < 2) continue;
      const pieces = shuffle(squares.map(([r, c]) => s.board[r][c]));
      squares.forEach(([r, c], i) => { s.board[r][c] = pieces[i]; });
      did = true;
    }
    if (!did) return false;
    announce(s, 'The armies were shuffled!');
  },
});

// Item Roulette gives both players a random item — not as a random chaos
// event, but on a fixed cadence: `schedule.every = 10` plies, i.e. every 5
// turns, once each player has moved 5 times. (chaos: false keeps the chaos
// director from also picking it at random; scheduledStep() in engine.js fires
// it automatically, whether or not chaos mode is on.)
// The roll happens here so the result is part of the game state; the UI plays
// the roulette animation (lasting as long as its sound) and then resolves the
// rolls into inventories, asking the owner to replace/discard if their box is
// full.
defineModifier({
  id: 'item-roulette', icon: 'redeem',
  kind: 'event', chaos: false,
  schedule: { every: 10, label: 'Every 5 turns each' },
  name: 'Item Roulette',
  description: 'Every 5 turns — once each player has moved 5 times — both players spin the Item Box for a random item. Each player can hold up to 3 items and may use one on their turn before moving.',
  trigger(s) {
    const roll = { w: rollItemId(), b: rollItemId() };
    announce(s, 'Rolling for items…', { kind: 'item', icon: 'redeem', itemRoll: roll });
    return true;
  },
});

// Board events can also be held as one-shot items — see items.js, where each
// event below becomes an item that triggers the same effect on the owner's
// turn.

