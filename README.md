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
- **Mistakes** are flagged instantly against the stored solution. Correct digits lock in place and clear matching pencil notes in their row, column and box.
- **Offline**: the service worker caches the app and all puzzles, so it works with no connection once visited, and can be installed to the home screen. Bump `VERSION` in `sw.js` when adding or renaming files.
- **Keyboard** (desktop): 1–9 to place, Backspace/0 to erase, arrows to move, N for notes.

Run locally with any static server, e.g. `python3 -m http.server`.

## Deployment

Cloudflare, connected to this repo:

- **Build command:** none
- **Output directory:** `/` (the repo root)
- **Project name:** pick something without a trailing hyphen, e.g. `sodoku`

`_headers` makes sure `sw.js` and the page are revalidated so updates reach players.
