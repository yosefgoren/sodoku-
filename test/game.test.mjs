import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Game } from "../src/game.js";

const entry = JSON.parse(fs.readFileSync(new URL("../puzzles/easy.json", import.meta.url))).puzzles[0];
const empties = [...entry.puzzle].map((ch, i) => (ch === "." ? i : -1)).filter((i) => i >= 0);
const sol = (i) => Number(entry.solution[i]);
const wrongFor = (i) => (sol(i) % 9) + 1;

test("own layer: wrong digits show and count; nothing locks", () => {
  const g = new Game(entry, null);
  const i = empties[0];
  const r = g.place(i, wrongFor(i));
  assert.equal(r.mistake, true);
  assert.equal(g.mistakes, 1);
  assert.equal(g.showsWrong(i), true);
  g.place(i, sol(i));
  assert.equal(g.showsWrong(i), false);
  assert.equal(g.isLocked(i), false); // correct digits don't lock
  assert.equal(g.erase(i), true);
  assert.equal(g.mistakes, 1);        // a mistake stays counted
});

test("guess layers: neither the initiator nor what follows is checked", () => {
  const g = new Game(entry, null);
  const [i, j] = empties;
  const r1 = g.guess(i, wrongFor(i));
  const r2 = g.place(j, wrongFor(j));
  assert.equal(r1.mistake, false);
  assert.equal(r2.mistake, false);
  assert.equal(g.mistakes, 0);
  assert.equal(g.showsWrong(i), false);
  assert.equal(g.showsWrong(j), false);
  g.popGuess();
  assert.equal(g.place(j, wrongFor(j)).mistake, true); // back in the own layer, checking resumes
  assert.equal(g.mistakes, 1);
});

test("a wrong own-layer digit stays red while guessing above it", () => {
  const g = new Game(entry, null);
  const [i, j] = empties;
  g.place(i, wrongFor(i));
  g.guess(j, sol(j));
  assert.equal(g.showsWrong(i), true);
});

test("number pad counts every placed digit, right or wrong", () => {
  const g = new Game(entry, null);
  const i = empties[0], d = wrongFor(i);
  const before = g.placedCount(d);
  g.place(i, d);
  assert.equal(g.placedCount(d), before + 1);
});

test("guesses stack: each layer owns its edits, popping restores the layer below exactly", () => {
  const g = new Game(entry, null);
  const [a, b, c, d, e] = empties;
  g.place(a, sol(a));
  g.toggleNote(c, 4);
  assert.equal(g.owner[a], 0);
  assert.equal(g.depth, 0);
  assert.equal(g.guess(a, 5).changed, false); // only empty cells can start a guess

  g.guess(b, sol(b));                         // layer 1
  assert.equal(g.depth, 1);
  assert.deepEqual(g.topInitiator, { cell: b, digit: sol(b) });
  assert.equal(g.owner[b], 1);
  g.toggleNote(c, 6);
  assert.equal(g.noteOwner[c], 1);
  g.erase(a);                                 // erasing a base cell is a layer-1 edit
  const afterLayer1 = g.toJSON();

  g.guess(d, wrongFor(d));                    // layer 2
  g.place(e, sol(e));
  assert.equal(g.depth, 2);
  assert.equal(g.owner[d], 2);
  assert.equal(g.owner[e], 2);
  assert.equal(g.topLayerChanges(), 2);

  const reloaded = new Game(entry, JSON.parse(JSON.stringify(g.toJSON())));
  assert.equal(reloaded.depth, 2);
  assert.deepEqual(reloaded.topInitiator, { cell: d, digit: wrongFor(d) });

  g.popGuess();
  const back = g.toJSON();
  for (const k of ["values", "notes", "owner", "noteOwner"]) assert.deepEqual(back[k], afterLayer1[k], k);
  assert.equal(g.depth, 1);

  g.popGuess();
  assert.equal(g.values[a], sol(a));
  assert.equal(g.values[b], 0);
  assert.equal(g.notes[c], 1 << 4);
  assert.equal(g.depth, 0);
  assert.equal(g.popGuess(), false);
});

test("guess history keeps every guess, marking undone ones", () => {
  const g = new Game(entry, null);
  const [a, b] = empties;
  g.guess(a, sol(a));
  g.guess(b, wrongFor(b));
  g.popGuess();
  assert.equal(g.history.length, 2);
  assert.equal(g.history[0].undone, false);
  assert.equal(g.history[1].undone, true);
  assert.equal(g.history[1].depth, 2);
  const reloaded = new Game(entry, JSON.parse(JSON.stringify(g.toJSON())));
  assert.equal(reloaded.history[1].undone, true);
});

test("peer notes cleared by a guessed digit come back when the guess is undone", () => {
  const g = new Game(entry, null);
  const i = empties[0];
  const peer = empties.find((j) => j !== i && Math.floor(j / 9) === Math.floor(i / 9));
  g.toggleNote(peer, sol(i));
  g.guess(i, sol(i));
  assert.equal(g.notes[peer] & (1 << sol(i)), 0);
  g.popGuess();
  assert.ok(g.notes[peer] & (1 << sol(i)));
});

test("old apply/discard saves become one layer without an initiator", () => {
  const g = new Game(entry, null);
  const [a, b] = empties;
  g.place(a, sol(a));
  const old = { ...g.toJSON(), layers: undefined, owner: undefined, noteOwner: undefined, history: undefined };
  old.guessBase = { values: old.values, notes: [...old.notes] };
  const vals = old.values.split(""); vals[b] = String(sol(b)); old.values = vals.join("");
  const m = new Game(entry, old);
  assert.equal(m.depth, 1);
  assert.equal(m.topInitiator, null);
  assert.equal(m.owner[b], 1);
  assert.equal(m.owner[a], 0);
  m.popGuess();
  assert.equal(m.values[b], 0);
  assert.equal(m.values[a], sol(a));
});

test("undoing a guess restores digits placed after it", () => {
  const g = new Game(entry, null);
  const [i, j] = empties;
  g.guess(i, sol(i));
  g.place(j, sol(j));
  g.popGuess();
  assert.equal(g.values[j], 0);
  assert.equal(g.values[i], 0);
});

test("solving inside guesses keeps the board and clears the stack", () => {
  const g = new Game(entry, null);
  g.guess(empties[0], sol(empties[0]));
  let last;
  for (const i of empties.slice(1)) last = g.place(i, sol(i));
  assert.equal(last.solved, true);
  assert.equal(g.depth, 0);
  assert.equal(g.owner[empties[0]], 1);
});

test("a full but wrong board is reported", () => {
  const w = new Game(entry, null);
  for (const i of empties.slice(0, -1)) w.place(i, sol(i));
  const end = empties.at(-1);
  const r = w.place(end, wrongFor(end));
  assert.equal(r.full, true);
  assert.equal(r.solved, false);
});

test("a unit completes when it holds nine different digits", () => {
  const g = new Game(entry, null);
  // fill row 0 correctly
  const row0 = empties.filter((i) => i < 9);
  let r;
  for (const i of row0) r = g.place(i, sol(i));
  assert.ok(r.completedUnits.some((u) => u.every((j) => j < 9)));
});
