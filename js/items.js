'use strict';
// =====================================================================
//  ITEMS
//
//  Items live in state.inventory[color] (an array of item ids, at most
//  MAX_INVENTORY per player). Using an item is a free action: once per
//  turn the player to move may use one item and still make their normal
//  move (state.itemUsed records the "once" until the next move).
//
//  The Item Roulette event (see modifiers.js) rolls one item for each
//  player. The UI plays the roulette animation, then calls applyItemRoll()
//  for each player — or, when that player's inventory is already full,
//  asks them which item to replace or whether to discard the new one.
//
//  Item definitions:
//    id, name, icon, description, origin?
//    use(s, color)  - applies the item's effect to the cloned state `s` and
//                     consumes it on success. Return false if it can't be
//                     used right now (the item stays in the inventory).
// =====================================================================

const ITEMS = {};
const MAX_INVENTORY = 3;

function defineItem(def) {
  ITEMS[def.id] = { name: def.id, description: '', icon: 'category', ...def };
}

// Returns a random item id from the pool (every defined item can be rolled).
function rollItemId() {
  return randomChoice(Object.values(ITEMS)).id;
}

// Puts a rolled item into `color`'s inventory (mutates `s`). If the
// inventory is already full, `replaceIndex` is the slot to overwrite, and
// null / negative means the new item is discarded. Returns the id of the
// item that ended up in the inventory, or null if it was discarded.
function applyItemRoll(s, color, itemId, replaceIndex = null) {
  const inv = s.inventory[color];
  if (inv.length < MAX_INVENTORY) { inv.push(itemId); return itemId; }
  if (replaceIndex == null || replaceIndex < 0 || replaceIndex >= inv.length) return null;
  inv[replaceIndex] = itemId;
  return itemId;
}

// Uses the item in slot `index` of `color`'s inventory. Returns a NEW state
// with the item consumed and its effect applied, or null if it can't be
// used right now (not that player's turn, already used an item this turn,
// or the effect would be unsafe / can't happen).
function useItem(s, color, index) {
  if (s.turn !== color || s.itemUsed) return null;
  const inv = s.inventory?.[color];
  const id = inv?.[index];
  const def = id && ITEMS[id];
  if (!def) return null;
  const next = structuredClone(s);
  next.log = [];
  next.inventory[color].splice(index, 1);
  if (def.use(next, color, s) === false) return null;
  if (!isSafeChange(s, next)) return null;
  next.itemUsed = true;
  return next;
}

// ----- Skip (from Uno) ------------------------------------------------
// Marks the opponent to lose their next turn. playMove() applies the skip
// right after the owner's move, so the owner moves twice in a row.
defineItem({
  id: 'skip', name: 'Skip', origin: 'Uno', icon: 'skip_next',
  description: 'Use on your turn: your opponent loses their next turn. After your move they are skipped, so you move again.',
  use(s, color) {
    s.skipTurn = opp(color);
    announce(s, `${colorName(color)} uses Skip — ${colorName(opp(color))} will lose their next turn.`, { kind: 'item', icon: 'skip_next' });
  },
});

// ----- Board events as one-shot items ---------------------------------
// Every board event can also be held as an item: using it triggers the same
// effect for free on your turn. (The events still exist in the chaos pool
// as well; Item Roulette is not an item itself.)
// Event items that hand something out are personal: the Reinforcements item
// only reinforces the player who used it, whereas the Reinforcements EVENT
// still reinforces both sides. The trigger() receives the user's colour.
const ITEM_DESCRIPTIONS = {
  reinforcements: 'Adds a random new piece (knight, bishop, rook or queen) somewhere in your own half of the board.',
};
for (const ev of Object.values(MODIFIERS)) {
  if (ev.kind !== 'event' || ev.id === 'item-roulette') continue;
  defineItem({
    id: ev.id, name: ev.name, icon: ev.icon,
    description: ITEM_DESCRIPTIONS[ev.id] || ev.description,
    use: (s, color) => ev.trigger(s, color),
  });
}
