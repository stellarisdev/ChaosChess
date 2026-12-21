'use strict';
// =====================================================================
//  Bot worker — runs the built-in bot engine off the UI thread.
//  Receives plain game-state snapshots and answers with move coordinates
//  or an item slot index. No DOM, no network, no remote code.
// =====================================================================
importScripts('engine.js', 'pieces.js', 'modifiers.js', 'items.js', 'bot.js');

self.onmessage = function (e) {
  const msg = (e && e.data) || {};
  try {
    let result = null;
    if (msg.cmd === 'move') result = Bot.chooseMove(msg.state, msg.color, msg.level);
    else if (msg.cmd === 'item') result = Bot.chooseItem(msg.state, msg.color, msg.level);
    self.postMessage({ id: msg.id, ok: true, result });
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: String((err && err.message) || err) });
  }
};
