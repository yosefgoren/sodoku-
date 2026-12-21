import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Game } from "../src/game.js";

const entry = JSON.parse(fs.readFileSync(new URL("../puzzles/easy.json", import.meta.url))).puzzles[0];
const empties = [...entry.puzzle].map((ch, i) => (ch === "." ? i : -1)).filter((i) => i >= 0);
const sol = (i) => Number(entry.solution[i]);
const wrongFor = (i) => (sol(i) % 9) + 1;

test("mistakes off: wrong digits are not flagged, counted or locked", () => {
  const g = new Game(entry, null);
  const i = empties[0];
  const r = g.place(i, wrongFor(i));
  assert.equal(r.changed, true);
  assert.equal(g.mistakes, 0);
  assert.equal(g.showsWrong(i), false);
  // a correct digit doesn't lock either, so nothing reveals it
  g.place(i, sol(i));
  assert.equal(g.isLocked(i), false);
  assert.equal(g.erase(i), true);
});

test("mistakes on: wrong digits count and correct ones lock", () => {
  const g = new Game(entry, null, { checkMistakes: true });
  const i = empties[0];
  assert.equal(g.place(i, wrongFor(i)).correct, false);
  assert.equal(g.mistakes, 1);
  assert.equal(g.showsWrong(i), true);
  g.place(i, sol(i));
  assert.equal(g.isLocked(i), true);
});

test("number pad counts placed digits, not correct ones, when mistakes are off", () => {
  const g = new Game(entry, null);
  const i = empties[0], d = wrongFor(i);
  const before = g.placedCount(d);
  g.place(i, d);
  assert.equal(g.placedCount(d), before + 1);
  const checked = new Game(entry, null, { checkMistakes: true });
  checked.place(i, d);
  assert.equal(checked.placedCount(d), before);
});

test("guess: guessed cells are tracked, apply keeps them, discard restores everything", () => {
  const g = new Game(entry, null);
  const [a, b, c] = empties;
  g.place(a, sol(a));          // before guessing
  g.toggleNote(c, 4);
  assert.equal(g.startGuess(), true);
  assert.equal(g.startGuess(), false); // already guessing
  g.place(b, sol(b));
  g.erase(a);                   // changing a pre-guess cell is part of the guess too
  g.toggleNote(c, 5);
  assert.equal(g.isGuessCell(b), true);
  assert.equal(g.guessCount(), 2);
  assert.equal(g.guessChanged(), true);
  const snapshot = JSON.stringify(g.toJSON().guessBase);

  // saved and reloaded mid-guess
  const reloaded = new Game(entry, JSON.parse(JSON.stringify(g.toJSON())));
  assert.equal(reloaded.guessing, true);
  assert.equal(JSON.stringify(reloaded.toJSON().guessBase), snapshot);

  assert.equal(g.discardGuess(), true);
  assert.equal(g.values[a], sol(a));
  assert.equal(g.values[b], 0);
  assert.equal(g.notes[c], 1 << 4);
  assert.equal(g.guessing, false);

  g.startGuess();
  g.place(b, sol(b));
  g.applyGuess();
  assert.equal(g.values[b], sol(b));
  assert.equal(g.isGuessCell(b), false);
  assert.equal(g.guessing, false);
});

test("discard restores even correct digits that locked during the guess", () => {
  const g = new Game(entry, null, { checkMistakes: true });
  const i = empties[0];
  g.startGuess();
  g.place(i, sol(i));
  assert.equal(g.isLocked(i), true);
  g.discardGuess();
  assert.equal(g.values[i], 0);
});

test("solving while guessing applies the guess; a full wrong board is reported", () => {
  const g = new Game(entry, null);
  g.startGuess();
  let last;
  for (const i of empties) last = g.place(i, sol(i));
  assert.equal(last.solved, true);
  assert.equal(g.guessing, false);

  const w = new Game(entry, null);
  for (const i of empties.slice(0, -1)) w.place(i, sol(i));
  const end = empties.at(-1);
  const r = w.place(end, wrongFor(end));
  assert.equal(r.full, true);
  assert.equal(r.solved, false);
});

test("unit completion without checking means nine different digits", () => {
  const g = new Game(entry, null);
  // fill row 0 correctly
  const row0 = empties.filter((i) => i < 9);
  let r;
  for (const i of row0) r = g.place(i, sol(i));
  assert.ok(r.completedUnits.some((u) => u.every((j) => j < 9)));
});
