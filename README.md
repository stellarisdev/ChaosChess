# Chaos Chess

Chess, but anything can happen — standard chess with chaos rules, board events, items, an item roulette,
a bot opponent and peer-to-peer online play. Runs in any modern browser, or as a standalone offline desktop
app (Electron).

## Game modes

The app opens on a start screen with three modes; the **Menu** button returns there at any time.

- **Single-player (vs Bot)** — pick Easy / Medium / Hard and whether you play White or Black. The bot is a
  hybrid: on plain 8×8 positions with no active modifiers, **Stockfish (WebAssembly)** picks the move; in every
  other position (chaos rules in effect, resized or doubled board, missing or portal squares, …) the **built-in
  alpha-beta engine** takes over. The built-in engine searches with the real rules engine, so it understands
  Leapfrog, Forced Capture, Portals, Crumbling Board, Self-Capture, Down with the Patriarchy, Double Trouble and
  the rest, decides when to use items, and chooses what to swap when its Item Box is full. In single-player, **Undo** takes back the bot's reply together with your
  move so it is your turn again.
- **Local Multiplayer** — hot-seat pass-and-play on one device (the classic Chaos Chess).
- **Online Multiplayer (Host / Join)** — a direct, encrypted peer-to-peer match through WebRTC. No accounts,
  no game server; connect by swapping two invite codes (see below).

## Chaos rules, modifiers & items

- **Chaos is chosen before the match.** The start screen has a *Chaos rules* card: turn Chaos mode on/off and pick
  the pace (Calm / Normal / Wild). It is locked as soon as a match begins and can't be changed mid-game. For online
  games the host's choice applies; the guest's Chaos tab says "set by the host".
- **Chaos off = a normal game of chess.** With Chaos mode off there are no chaos rules, no board events, no items
  or Item Roulette, and no permanent-modifier roulette — just standard chess (and the bot uses Stockfish on the
  plain position). Item slots are hidden.
- **Rules and board events are automatic.** The chaos director applies and expires rules during play and fires
  random events; the Item Roulette runs after every 5 turns each (after Black's 5th move, etc.) — only while
  Chaos mode is on. Rules and events can't be added, removed, or triggered by hand during a game: the
  **Modifiers** tab is a read-only reference (with an *Active* badge on what is currently in effect), and the
  **Chaos** tab shows a locked summary plus informational chips for the effects in effect.
- **Item Roulette timing:** when it fires, the move that triggered it is applied and shown on the board and move
  list first; a compact **Item Roulette!** intro popup (spinning icon, title, animation, no empty space) then
  transitions into the familiar two-reel roulette. Both players' rolled items are added to their boxes after the
  reels stop.
- **New games always open on the Moves tab**, so the permanent modifier and other chaos details can't be seen
  early on another tab while the match-start roulette is still playing.
- **Permanent modifiers.** At the start of every match while Chaos mode is on, the permanent-modifier roulette
  **always spins** (there is no chance slider). It can land on **None** — tagged *“You got lucky.”* — which means
  no permanent modifier; None is exclusive to the roulette and never appears as a regular modifier or pool option.
  The odds of landing on None depend on the chaos pace: **Calm 80%**, **Normal 50%**, **Wild 15%**; otherwise a
  modifier is picked evenly from the pool. The starting board is always normal until the roulette lands; the
  chosen modifier is then applied and stays active for the whole game (it never expires). It is shown as a
  full-width golden **PERMANENT MODIFIER** banner fixed to the bottom of the UI for the rest of the game — it only appears after the roulette has finished revealing the result (and stays hidden while the
  start screen or Settings is open), and it also appears in the Chaos tab.
  Which rules are eligible is chosen in Settings → *Permanent modifier pool*: by default only **Double Trouble**
  is ticked; the regular mid-game rules (Dice Combat, Forced Capture, Leapfrog, Crumbling Board, Shapeshifters,
  Portals, Self-Capture, Down with the Patriarchy, Double Move, No Guardrails) can be ticked in. Online games use
  the host's roll — both players see the same roulette (including None) and the guest receives the result in the
  synced state.
- **Double Trouble** (permanent-only): the match starts on a normal 8×8 board; nothing changes while the
  permanent roulette is spinning. **When the roulette actually selects Double Trouble**, the board and pieces
  animate outward into the doubled **16×8** board — the background expands while the left-half squares glide and
  scale into place and the duplicated right-half pieces fly out from their left-half counterparts. Every piece is
  duplicated with fresh, independent pieces, so each side has two full armies and **two royal kings** — losing
  either king loses the game (and both must be kept out of check). Castling works separately for each king, and
  the wide board gets extra width on screen. Online guests see the same normal board until the host's roulette
  lands, then receive the 16×8 state and play the same expansion animation.
- **Self-Capture** (rule): you may capture your own pieces (except kings and royal pieces) as if they were enemy
  pieces — including pawns capturing diagonally. Capturing your own piece uses your move, and captured pieces
  show in the tray with their real colour.
- **Dice Combat** (rule, updated): captures are decided by a d20 — **even rolls capture, odd rolls fail** (the
  turn passes). Rolling a **1** backfires: the defending piece captures the attacker automatically, moving onto
  the attacker's square.
- **Down with the Patriarchy** (rule): while active, each side's **queen is royal instead of its king** — check,
  checkmate and losing-a-royal all apply to the queen. The king is an ordinary piece (it can be attacked, left in
  check, or captured), but as soon as the rule wears off the king is royal again: if it was captured, or it is
  now in an unavoidable check, that side loses.
- **Double Move** (rule): each turn you may move **two different pieces**. After your first move, if it does not
  give check and does not end the game, you make a second move with another piece (the piece that moved first is
  excluded). Each move must be legal on its own; if no other piece can move the turn passes after one move. If the
  first move gives check (or checkmates) the turn ends immediately. The status bar shows when the second move is
  pending. Works in local, bot and online games (the pending second move is part of the synced state).
- **No Guardrails** (rule): switches off the king-safety rails. You may move into check, leave your king in check,
  ignore check, and castle while or through check; items and chaos events may also leave kings attacked. Capturing
  the king still ends the game; checkmate only happens when a side truly has no moves at all.
- **Grand Shuffle** (item + board event): every piece on both sides — pawns, kings and all — is scattered to a
  random square **anywhere on the board** (not just occupied squares); pawns that land on their last rank promote
  to queens. The original **Shuffle** event/item (mixing each side's non-king, non-pawn pieces) still exists.
- **Items** are rolled on the Item Roulette and used from your inventory on your turn (one per turn). Event items
  that hand out a benefit are personal: the **Reinforcements item** adds a random new piece to the user's own half
  only — if White uses it, White gets the piece. The Reinforcements **board event** is unchanged and still
  reinforces both sides.

## Planning tools (right mouse button)

- Hold the **right mouse button** on a square and release it on another square to draw an arrow; nothing is drawn
  while the button is still held (like Chess.com). Drawing the same arrow again removes it. Arrows are **thick and
  blocky** with sharp mitred corners and a chunky arrowhead, and their colour is **always Chess.com yellow** (any
  accent colour only affects the UI, not the arrows). Like Chess.com, the tail **starts near the edge of the
  source square** (so it doesn't cover the piece there), while the **arrowhead ends in the centre of the target
  square** — so even arrows between adjacent squares have a full shaft and a proper arrowhead. **Knight moves are
  drawn as a sharp "L"** — the two-square leg first, then the one-square leg with the arrowhead pointing into the
  target square. A
  plain **right-click** on a square toggles a highlight mark (red by default, or yellow when *Modifier-coloured
  arrows* is on). Multiple arrows and marks can be drawn at once.
- With **Modifier-coloured arrows** enabled (Settings → Sound & planning), hold **Shift** / **Ctrl** / **Alt** while
  drawing for green / red / blue arrows and marks; drawing an existing arrow with a different modifier recolours it.
- **Left-click** on the board, making a move, or pressing **Esc** clears the marks for the current position.
- Marks are **private**: they are drawn only on your screen and never sent over an online connection. They are
  remembered per position, so stepping through the move review keeps the plans you drew for each position.

## Move review (bot & online games)

In single-player and online games the **Moves** tab becomes navigable, so you can look back at earlier positions:

- Click any move in the list, or use the review bar above it: first / previous / next / latest and **Live**.
- Keyboard: **← / →** step back and forward, **Home / End** jump to the start / latest position, **Esc** returns
  to live. While reviewing, the board shows that past position read-only (the status bar says
  `Reviewing move X of Y`), the current move is highlighted, and a new move arriving (opponent moved online,
  bot replied) jumps back to live automatically.
- Online guests keep a local snapshot of every synced position, so review needs nothing extra over the network.
- Local hot-seat games keep using **Undo** instead of review.

## Settings

The gear button in the app bar (or on the start screen) opens **Settings**; everything is saved in
`localStorage` and there is a **Reset** button.

**Appearance & board**

- **Theme** — Light, Dark, or **System** (follow the OS). The quick Light/Dark switch was removed from the board
  screen; the theme now lives here only.
- **Accent colour** — the default green, seven preset swatches, or any custom colour. Each accent generates a
  full Material-style scheme: it deepens in light mode, lightens in dark mode, and tints the container roles,
  surfaces, selection/last-move highlights, focus rings and switches to match. Planning arrows stay yellow no
  matter which accent is chosen.
- **Layout** — Classic (board left, panel right), **Panel left** (mirrored), **Stacked** (board on top, panel
  below) and **Board focus** (large centred board; the panel slides in from a floating *Controls* button).
- **Board colour** — Green, Blue, Walnut, Slate, Purple or Sand. The board keeps its light colours in both themes.
- **Board size** — a 60–100% slider.
- **Coordinates**, **Legal-move hints** and **Reduce motion** — switches to hide the rank/file labels, hide the
  legal-move dots/rings, or turn off interface animations and transitions.

**Play & input**

- **Highlights** — tint the last move and a royal piece in check (the king, or the queen under *Down with the
  Patriarchy*; selection highlights are unchanged).
- **Captured pieces** — show or hide the captured-piece trays and material count under the player names.
- **Auto-queen promotion** — promote pawns to a queen automatically, skipping the promotion picker.
- **Click-to-move only** — disable drag-and-drop; move by clicking the piece and then its destination.
- **Auto-flip in local games** — in local multiplayer the board rotates so the side to move is at the bottom.
- **Confirm New Game / Menu** — ask before New Game or Menu interrupts a game in progress.
- **Remember last game setup** — the start screen restores your last bot difficulty, colour, chaos mode/pace
  and host colour.

**Sound & planning**

- **Sound effects** and **Volume** (0–100%) — mute or set the loudness of every sound (moves, captures, checks,
  the item roulette, game end).
- **Modifier-coloured arrows** — when on, hold **Shift** for green, **Ctrl** for red or **Alt** for blue while
  drawing an arrow or square mark (drawing the same arrow with a different modifier recolours it). Plain drags
  are always yellow; with the option off all arrows are yellow.

**Permanent modifiers**

- **Permanent modifier pool** — one switch per rule modifier. Only ticked modifiers are eligible for the
  match-start roulette (the roulette itself always spins while Chaos mode is on; landing on *None* means no
  permanent modifier, with odds Calm 80% / Normal 50% / Wild 15%). The default pool is just **Double Trouble**.
  The choices are saved with the other settings.

All Settings choices are saved immediately and persist between sessions: in `localStorage` (`chaos-settings`) in
the browser, and in both `localStorage` and a `settings.json` file in the desktop app's user-data folder (written
through the sandboxed preload bridge) so they survive app restarts even if web storage is cleared.

## Online multiplayer

1. **Host** picks the chaos rules on the start screen, clicks *Host a Game*, picks a colour and gets an
   **invite code** (a compressed copy of the WebRTC offer, roughly 600–900 characters). Send it to your friend
   however you like.
2. **Guest** clicks *Join a Game*, pastes the invite code and gets a **reply code** to send back.
3. Host pastes the reply code and presses **Connect** — the two apps connect directly and the match starts.

### How it stays secure

- **End-to-end encryption:** WebRTC data channels always use DTLS (encryption, integrity, forward secrecy)
  directly between the two apps. No game data passes through any server.
- **No signalling server and no TURN relay:** the only outside contact is public STUN servers, used purely to
  discover each player's public address for NAT traversal. They see an IP/port lookup, never any game data, and
  aren't contacted at all for players on the same network.
- **Safety code:** both screens show the same 6-digit code derived from *both* peers' DTLS certificate
  fingerprints (the app bar chip, and a toast on connect). If the two codes match, nobody sits in the middle of
  the connection — even if someone relayed the invite codes.
- **Host-authoritative, minimal protocol:** the host's app runs the game. The guest can only send a move on
  board squares or "use item slot 0–2". The host checks it against its own legal moves and whose turn it is,
  plays it, and sends back the new state. Every incoming message is size-capped, rate-limited, parsed as JSON
  and validated against a strict schema (exact keys, types, ranges, whitelisted ids) and rebuilt from scratch
  as plain data; anything unexpected closes the connection with a protocol error.
- **No payload surface:** remote data is only ever rendered through `textContent` and validated
  numeric/whitelisted state — never as HTML, never `eval`'d, never fetched, no chat or custom strings.
- **App hardening:** the Electron renderer is sandboxed (`contextIsolation`, no Node integration, `sandbox: true`);
  the only preload bridge exposes four window-chrome actions (minimize, maximize/restore, close, maximized state)
  through an allow-listed IPC module; the app is served from a custom `app://` scheme with a strict
  Content-Security-Policy (no remote scripts, styles, connections or frames; WebAssembly allowed only for the
  bundled Stockfish); every web permission is denied except clipboard-write for the "Copy code" buttons;
  navigation and popups are blocked.
- Online matches disable **Undo**; the guest cannot restart (the host can restart for both). Chaos settings are
  chosen before the match and locked, and rules/events are automatic for everyone. A guest using an item that turns
  out to be unusable is simply re-synced.
- **NAT caveat:** direct peer-to-peer connections work on the vast majority of home networks. A small share of
  strict/symmetric NATs (some mobile or corporate networks) cannot connect without a TURN relay, which would
  need a server — there the invite-code handshake simply reports a failure. Security is not affected.

## Play in a browser

Open `index.html`. No server and no internet connection are needed: fonts, sounds, piece images, the bot worker
and Stockfish are all bundled in `assets/`. (In a plain browser tab the bot falls back to the built-in engine if
workers are blocked from `file://`; the Electron desktop app is the primary way to play.)

## Desktop app (Electron)

The desktop build wraps the same web app in a native window (`electron/main.js`). Packaging is configured with
`electron-builder` in `package.json` → `"build"`.

- **Custom title bar:** instead of the system title bar, the window has an app-styled 40 px title bar that follows
  the chosen light/dark theme and accent colour. It is draggable, double-clicks to maximize/restore, and contains
  the app brand, the mode pill (in a game), the Settings button, and Minimize / Maximize / Close buttons — all
  icons come from the bundled **Material Symbols Rounded** font (fonts.google.com/icons): `crown`, `minimize`,
  `crop_square` (maximize) / `filter_none` (restore), `close` and `settings`.
  - Windows & Linux use a frameless window with these custom buttons.
  - macOS keeps its native traffic lights (with room reserved for them) over the same custom bar.
  - The page talks to Electron only through `electron/preload.js` (a sandboxed `contextBridge` with just the
    window-control functions) and `electron/window-controls.js` (allow-listed IPC, app:// top-level frame only).
  - In a plain browser (`index.html` opened directly) there is no native window to frame, so the title bar stays
    hidden and the regular in-app header is used.

### Requirements
- Node.js 22.12+ (or Bun). Dev dependencies: `electron` 45 and `electron-builder` 26.
- Linux builds need nothing extra; building a **Windows** installer from Linux additionally uses Wine
  (optional — the GitHub Actions workflow covers it too).
- **macOS** builds must be made on macOS (or via the CI workflow below).

### Develop / try it
```bash
npm install        # or: bun install
npm start          # opens the app in an Electron window
```

### Build
```bash
npm run dist:linux   # dist/ChaosChess-<version>-linux-x86_64.AppImage  +  -linux-amd64.deb
npm run dist:win     # dist/ChaosChess-<version>-windows-setup.exe      +  -windows-portable.exe
npm run dist:mac     # macOS .dmg for Intel + Apple Silicon — run on macOS
npm run dist         # Linux + Windows together
```
Artifacts are written to `dist/` (ignored by git).

| Platform | File | How to use |
|---|---|---|
| Linux | `ChaosChess-1.0.0-linux-x86_64.AppImage` | `chmod +x`, then double-click / run. Needs FUSE (on Ubuntu 22.04+: `sudo apt install libfuse2`), otherwise run with `--appimage-extract-and-run`. |
| Linux | `ChaosChess-1.0.0-linux-amd64.deb` | `sudo apt install ./ChaosChess-1.0.0-linux-amd64.deb` — adds “Chaos Chess” to your apps menu. |
| Windows | `ChaosChess-1.0.0-windows-setup.exe` | Installer: choose folder, creates Start-menu + desktop shortcuts. |
| Windows | `ChaosChess-1.0.0-windows-portable.exe` | Single-file portable app, no installation. |
| macOS | `ChaosChess-<version>-macos-<arch>.dmg` | Build on a Mac or via CI; drag to Applications. |

### Offline
- `assets/fonts/` holds Roboto (latin variable font) and Material Symbols Rounded (variable icon font);
  `css/style.css` declares the `@font-face` rules and there are no CDN links anywhere in the app.
- Sounds (`assets/audio/`), Chess.com “Neo” piece sprites (`assets/pieces/`), icons, the Stockfish WASM engine
  (`assets/vendor/stockfish/`) and the bot worker (`js/bot-worker.js`) are all packed inside the app archive
  (`resources/app.asar`).
- In the desktop app the page is served from the custom `app://chaos/` scheme (`electron/protocol.js`), which
  only reads files from inside the app folder and adds the Content-Security-Policy header.

### Signing & notes
- Builds are **unsigned**: Windows SmartScreen shows “More info → Run anyway”; on macOS, right-click → Open (or
  System Settings → “Open Anyway”). Removing those warnings needs a Windows code-signing certificate and an
  Apple Developer ID + notarization.
- `homepage` and `repository` in `package.json` point at <https://github.com/stellarisdev/ChaosChess>.
- App icon source: `build/icon.png` (1024 px) with generated sets in `build/icons/` (Linux), `build/icon.ico`
  (Windows); the runtime window icon is `assets/icons/icon.png`. The macOS `.icns` is generated by
  electron-builder during a Mac build.
- Changing the version number: edit `version` in `package.json` — artifact names follow it.

## Third-party assets & licences
- **Stockfish** — `assets/vendor/stockfish/` bundles the unmodified `stockfish.js` 10.0.2 WebAssembly build
  (single-threaded worker), licensed **GPL-3.0** (`assets/vendor/stockfish/Copying.txt`). It powers the bot on
  standard positions; the built-in engine (`js/bot.js`) handles chaos positions.
- **Chess.com “Neo” pieces and board sounds** — `assets/pieces/` and `assets/audio/chess/` originate from
  Chess.com and remain subject to Chess.com's terms.
- **Roboto** and **Material Symbols Rounded** — Apache License 2.0 (Google Fonts), bundled in `assets/fonts/`.
- **Chaos Chess item sounds** — `assets/audio/item-roulette.wav`, `assets/audio/item-decide.wav` (supplied
  locally; originally ripped from Mario Kart Wii, so keep that in mind if you redistribute the app).

## GitHub Actions (Linux + Windows + macOS)
`.github/workflows/build.yml` builds all three platforms on GitHub-hosted runners (run it manually from the
Actions tab, or push a tag like `v1.0.0`). Download the installers from the workflow run's artifacts. macOS
builds produced this way are unsigned, like the local ones.

## License
The original Chaos Chess source code is released under the MIT License (see `LICENSE`). Bundled third-party
assets (Stockfish, Chess.com pieces/sounds, fonts, item sounds) remain under their own licences and terms —
see “Third-party assets & licences” above.
