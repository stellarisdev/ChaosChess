'use strict';
// =====================================================================
//  PIECE DEFINITIONS + ARTWORK
//
//  Each piece is data: how it moves (movers), what it's worth, special
//  flags, and its artwork. To add a new piece, call definePiece() with
//  a new id - modifiers can then place it, promote into it, transform
//  pieces into it, etc. Pieces without bundled art get a generic token.
//
//  The six standard pieces use the Chess.com "Neo" PNGs bundled in
//  assets/pieces/<color><type>.png (150x150, transparent background), so
//  the app works fully offline straight from file://.
// =====================================================================

// Fallback token palette, used only for pieces that have no bundled image.
const PALETTES = {
  w: { fill: '#f8f8f8', line: '#464646', detail: '#3a3a3a' },
  b: { fill: '#565352', line: '#262626', detail: '#1c1a1a' },
};

// ----- Piece definitions ---------------------------------------------
definePiece({
  id: 'p', name: 'Pawn', letter: '', value: 1,
  promotesTo: ['q', 'n', 'r', 'b'],
  enPassantable: true, resetsClock: true, trackMoved: true,
  movers: [
    Movers.slide([[1, 0]], { mode: 'move', max: p => (p.moved ? 1 : 2) }),
    Movers.leap([[1, 1], [1, -1]], 'capture'),
    Movers.enPassant([[1, 1], [1, -1]]),
  ],
});

definePiece({
  id: 'n', name: 'Knight', value: 3, minor: true,
  movers: [Movers.leap(DIRS.knight)],
});

definePiece({
  id: 'b', name: 'Bishop', value: 3, minor: true,
  movers: [Movers.slide(DIRS.diag)],
});

definePiece({
  id: 'r', name: 'Rook', value: 5, castlePartner: true, trackMoved: true,
  movers: [Movers.slide(DIRS.ortho)],
});

definePiece({
  id: 'q', name: 'Queen', value: 9,
  movers: [Movers.slide(DIRS.all)],
});

definePiece({
  id: 'k', name: 'King', value: 0, royal: true, trackMoved: true,
  movers: [Movers.leap(DIRS.all), Movers.castle()],
});

// ----- Rendering helpers ---------------------------------------------
// Bundled sprites live next to the page in assets/pieces/. Resolve the
// folder from this script's own URL so the markup also works in test
// pages opened from other directories; fall back to a page-relative path.
const PIECE_ART_BASE = (
  typeof document !== 'undefined' && document.currentScript && document.currentScript.src
    ? document.currentScript.src.replace(/js\/pieces\.js(?:\?.*)?$/, '')
    : ''
) + 'assets/pieces/';

// Standard pieces that ship with a bundled image (named <color><type>.png).
const PIECE_IMAGE_TYPES = new Set(['p', 'n', 'b', 'r', 'q', 'k']);

// Returns the HTML for one piece: an <img> for the bundled Neo sprites, or
// a generic SVG token (disc + letter) for modifier-defined pieces.
const tokenCache = new Map();
function pieceMarkup(type, color) {
  const def = PIECE_TYPES[type];
  if (def && PIECE_IMAGE_TYPES.has(type)) {
    return `<img class="piece-img" src="${PIECE_ART_BASE}${color}${type}.png" alt=""` +
      ` draggable="false" aria-hidden="true">`;
  }
  const key = type + color;
  if (!tokenCache.has(key)) {
    const pal = PALETTES[color] || PALETTES.w;
    tokenCache.set(key,
      `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      `<g fill="${pal.fill}" stroke="${pal.line}" stroke-width="3" stroke-linejoin="round"><circle cx="50" cy="50" r="34"/></g>` +
      `<text x="50" y="62" text-anchor="middle" font-size="34" font-weight="700"` +
      ` font-family="system-ui, sans-serif" fill="${pal.detail}">${(def && def.letter) || '?'}</text></svg>`);
  }
  return tokenCache.get(key);
}
