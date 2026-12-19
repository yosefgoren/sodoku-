# Sudoku

A web app for playing Sudoku.

## Plan

- **Puzzle bank:** puzzles are generated offline by a script, using a seeded PRNG, and committed to the repo as data files. The app never generates puzzles at runtime.
- **Append-only:** existing puzzle IDs never change, so saved and partially solved games stay valid across updates.
- **Guarantees:** every puzzle has exactly one solution and a difficulty rating. CI checks both.
- **Deployment:** Cloudflare, building from this repo.
