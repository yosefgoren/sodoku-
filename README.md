# Sudoku

A web app for playing Sudoku.

## Puzzle bank

Puzzles are generated offline and committed to `puzzles/` as data. The app never generates puzzles at runtime, and the committed files, not the generator, are the source of truth.

```
puzzles/
  manifest.json       format version, per-level counts and sha256, list of batches
  simple.json         one file per level, one puzzle per line
  easy.json
  intermediate.json
  expert.json
```

Each puzzle looks like this:

```json
{"id":"e-00001","puzzle":"4..3...","solution":"417...","givens":29,
 "stats":{"singles":40,"hiddenSingles":12,"nakedPairs":0,"hiddenPairs":0,"pointing":0,"boxLine":0,"guesses":0},
 "batch":1}
```

- `id`: level prefix (`s`, `e`, `i`, `x`) and a running number. Never changed or reused; saved games refer to it.
- `puzzle` / `solution`: 81 characters, row by row, `.` for an empty cell.
- `stats`: how many times QQWing's solver used each technique. Useful for ordering puzzles within a level.

### Rules

- **Exactly one solution** per puzzle.
- **Level** is QQWing's rating: Simple (singles only), Easy (hidden singles), Intermediate (pairs, pointing, box-line), Expert (needed a guess).
- **Symmetric givens**: 180° rotational symmetry.
- **Append-only**: new puzzles are added in batches; existing entries never change.

### Commands

```sh
git submodule update --init            # fetch QQWing (pinned commit in tools/qqwing)
npm run puzzles:generate -- --seed batch-2 --count 100   # append a batch
npm run puzzles:verify                 # check everything (CI runs this too)
npm run puzzles:reproduce -- 1         # regenerate batch 1 from its seed and compare
```

Generation is deterministic: QQWing runs with its `Math.random` replaced by a PRNG seeded from the batch seed. Each batch records its seed and the QQWing commit in the manifest.

`verify` checks every puzzle independently of QQWing (its own solution counter), re-rates it with QQWing, checks symmetry, ids, duplicates and the manifest hashes, and confirms nothing that existed in the base revision has changed.

### License note

QQWing (GPL-2.0) is used only as an offline tool via a git submodule. It is not part of the app.

## The app

Static files only, no build step and no backend: `index.html`, `src/` (plain JS modules and CSS), `sw.js`, `manifest.webmanifest`, `icons/`, and the `puzzles/` data.

- **Progress** is saved in `localStorage`, one key per puzzle id. Each save includes the puzzle string, so progress is never loaded onto a different board.
- **Mistakes** are always checked in the player's own layer: a wrong digit turns red and adds to the counter. Inside guess layers nothing is checked (the initiator and everything after it), so a guess never gives itself away; checking resumes after undoing back to the own layer. Nothing locks, the number pad counts every placed digit, and a row, column or box flashes when it holds nine different digits.
- **Guessing** is a stack of layers. Turn on **Guess** (one-shot, like Notes), pick an empty cell and a number: that "initiator" starts a new layer. Everything placed or noted afterwards belongs to the top layer and shows in its color (five colors that cycle, never the player's own); the latest initiator is lit up. **Undo guess** (after a confirmation) pops the top layer, restoring the board and notes exactly as they were before it. A small history button lists every guess, including undone ones. The stack survives reloads; saves from the earlier apply/discard guess mode load as one layer.
- **Links** say "at least one of these two placements is true" (digit d in cell A, or digit e in cell B; both may be the same cell). Make one with **Link** (one-shot: pick a cell and number, then the other cell and number), or for a *simple* link (the same digit on both sides) hold a cell for 0.3 s and drag to the other cell; the digit is the one highlighted when the press started. A side is ruled out when its cell holds another digit or its digit is placed in the cell's row, column or box; the other side is then filled as if placed by hand at that moment (checked for mistakes in the own layer, unchecked in guess layers), and fills cascade. Satisfied links disappear; a link with both sides ruled out turns red and dashed. Removing a note never triggers a link. Links belong to the layer they were made in and go away when that guess is undone. Erase on an empty cell clears its notes and links. Links sync in co-op.
- **Offline and updates**: the service worker fetches app code and puzzles from the network first (falling back to the cache after 3 s or offline), so a deploy shows up on the next load; images are cache-first. Bump `VERSION` in `sw.js` only when the precache list changes; a new version reloads open tabs once so none mixes old and new code. Settings has "Get latest version", which clears only the offline cache. Progress is in localStorage and is never touched by either.
- **Keyboard** (desktop): 1–9 to place, Backspace/0 to erase, arrows to move, N for notes, G for the Guess qualifier, L for Link.

Run locally with any static server, e.g. `python3 -m http.server`.

## Co-op

A player can share the puzzle they're on ("Play together" in the game header). A friend who opens the link sees the same board live and can play on it. It stays the host's game: every change is applied by the host's app and saved there; the friend's own progress is never touched. The friend can play while the host has the game open, and sees "Host away" otherwise.

- **Relay, not a game server.** `server/coop.js` is a stateless router: one room per session key (a Durable Object, available on the free plan) that holds only the open WebSockets and forwards messages between the host and guests. It stores nothing and never reads game data.
- **Session key = hash of a host secret.** `key = base64url(SHA-256(secret))[:22]` (`src/coop-keys.js`). The link carries only the key; to register as host, a client must show the secret, so the room can verify the host without remembering anything. The host's app keeps the secret per puzzle, so sharing survives reloads and reconnects until "Stop sharing", which closes everyone and forgets the secret.
- **Coherency.** The host keeps a version number that increases with every change. A guest sends actions (place, note, erase, guess, undo) naming the version it saw; the host applies one only if that is still the current version, otherwise it rejects it and sends the current board. Guests show changes only once the host confirms them.
- **Presence.** Each player's selected cell is shown to the others, outlined in that player's color.
- **Limits.** Up to 8 guests per game; message size and rate limits per connection.

Local: `npm run dev` includes a WebSocket relay with the same room code. `test/coop-relay.test.mjs` covers the relay protocol.

## Fake ads

Ads are ordinary HTML pages in `ads/<type>/`, shown full screen in an iframe with an "Ad" label and a skip countdown. **Which** ad shows **when** is set on the admin page (`/admin/`) and stored on Cloudflare, so it changes without touching code.

**Rules.** The config is an ordered list of rules. At each ad point the app checks them top to bottom and shows the ad of the first rule whose criteria all match. Every criterion left empty means *any*:

| Criterion | Notes |
|---|---|
| Ad point | App opened, Level entered, Puzzle solved, After moves |
| From / Until | Player's local time |
| Chance | 0–1, rolled last; a failed roll falls through to the next rule |
| Cooldown | Minimum minutes between showings of this rule, tracked per device |
| Difficulty, Levels | Only at points with a level; levels are puzzle numbers like `1-10, 15` |
| Every N moves | Only at the "After moves" point |

There is also a global minimum gap between any two ads. The admin page has a "Try it" panel that shows which rule would fire for a given situation.

**Ad types** are listed in `src/ad-registry.js` with their settings. The admin page builds each form from that list. To add a type: create `ads/<type>/index.html` (use `ads/ad-kit.js` for settings, `closeAd()` and per-ad storage) and add an entry to `AD_TYPES`. Current types: `pet-crush` (a 7×7 match-3 game with the characters in `ads/pet-crush/pets/`; goal score and move limit set per rule), `cinnabon-clicker` (stub), `image-popup` (image uploaded from the admin page, caption, optional link).

**Server** (`server/handler.js`, the only server code):

- `GET /api/ads/config`: public, the current rules
- `/api/admin/*`: save rules, upload, list and delete images (admin only)

Storage: rules and images both live in Workers KV (free plan: 1 GB, 1,000 writes and 100,000 reads a day, far more than this needs).
- `GET /media/<key>`: uploaded images

The app keeps the last config it fetched, so ads keep working offline. Rules are checked on the device; the server only stores them.

**Local development:** `npm run dev` serves the site and the API on http://localhost:8788 with in-memory KV. The admin token is `dev`. `npm test` runs the unit tests.

### Cloudflare setup for ads

The site is a Cloudflare **Worker with static assets** (`wrangler.jsonc`, entry `worker.js`). Bindings:

- `ADS_KV`: KV namespace `sodoku-ads` (configured in `wrangler.jsonc`).
- Uploaded images are stored in the same KV namespace (keys `media:*`), so everything fits the free plan with no payment method. An R2 bucket bound as `ADS_MEDIA` would be used instead if one is ever added.
- **Admin login**, either:
  - **Cloudflare Access (recommended):** a self-hosted Access application covering `/admin` and `/api/admin` with a policy allowing your email, plus the variables `ACCESS_TEAM_DOMAIN` (e.g. `myteam.cloudflareaccess.com`) and `ACCESS_AUD` (the application's Audience tag) set on the Worker. The server checks the Access token on every admin request.
  - **Shared token (free, no setup beyond this):** a Worker secret `ADMIN_TOKEN`, entered on the admin page.

`keep_vars` is on, so variables set in the dashboard survive deploys. Secrets always do.

## Deployment

Cloudflare Workers Builds deploys every push to `main` with `npx wrangler deploy`. `.assetsignore` keeps tooling and server code out of the static files. `_headers` makes sure `sw.js` and the page are revalidated so updates reach players.
