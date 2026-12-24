import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Game, PEERS } from "../src/game.js";

const entry = JSON.parse(fs.readFileSync(new URL("../puzzles/easy.json", import.meta.url))).puzzles[0];
const sol = (i) => Number(entry.solution[i]);
const empty = (g, i) => g.values[i] === 0;
const isPeer = (a, b) => a !== b && PEERS[a].includes(b);

// Finds empty cells a, b that don't see each other, and an empty c that sees b but not a.
function pickCells(g, digit) {
  const free = [...Array(81).keys()].filter((i) => empty(g, i));
  const canTake = (i) => !PEERS[i].some((j) => g.values[j] === digit);
  for (const a of free) for (const b of free) {
    if (a === b || isPeer(a, b) || !canTake(a) || !canTake(b)) continue;
    const c = free.find((x) => x !== a && isPeer(x, b) && !isPeer(x, a) && canTake(x));
    if (c !== undefined) return { a, b, c };
  }
  throw new Error("no cells found");
}
function freeDigit(g) {
  for (let d = 1; d <= 9; d++) { try { return { d, ...pickCells(g, d) }; } catch {} }
  throw new Error("no digit");
}

test("links: only empty cells, no duplicates, two different sides", () => {
  const g = new Game(entry, null);
  const { d, a, b } = freeDigit(g);
  const given = entry.puzzle.indexOf(entry.puzzle.match(/[1-9]/)[0]);
  assert.equal(g.addLink({ cell: given, digit: d }, { cell: b, digit: d }).changed, false);
  assert.equal(g.addLink({ cell: a, digit: d }, { cell: a, digit: d }).changed, false);
  assert.equal(g.addLink({ cell: a, digit: d }, { cell: b, digit: d }).changed, true);
  assert.equal(g.addLink({ cell: b, digit: d }, { cell: a, digit: d }).reason, "exists");
  assert.equal(g.links.length, 1);
});

test("a side ruled out by a peer fills its partner, and the link is done", () => {
  const g = new Game(entry, null);
  const { d, a, b, c } = freeDigit(g);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  const r = g.place(c, d); // c sees b: b can't be d any more
  assert.equal(g.values[a], d);
  assert.deepEqual(r.autoFilled.map((x) => [x.cell, x.digit]), [[a, d]]);
  assert.equal(g.links.length, 0);
});

test("a side ruled out by its own cell getting another digit fills its partner", () => {
  const g = new Game(entry, null);
  const { d, a, b } = freeDigit(g);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  const other = d % 9 + 1;
  g.place(b, other);
  assert.equal(g.values[a], d);
});

test("a side coming true just ends the link", () => {
  const g = new Game(entry, null);
  const { d, a, b } = freeDigit(g);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  const r = g.place(a, d);
  assert.equal(r.autoFilled.length, 0);
  assert.equal(g.values[b], 0);
  assert.equal(g.links.length, 0);
});

test("both sides ruled out: the link is broken, stays, and erase removes it", () => {
  const g = new Game(entry, null);
  const { d, a, b } = freeDigit(g);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  const other = d % 9 + 1;
  // Rule out both sides at once (direct edits; in play this happens through
  // conflicting placements, e.g. inside a wrong guess).
  g.values[a] = other; g.values[b] = other;
  assert.equal(g.isBroken(g.links[0]), true);
  g._resolveLinks();
  assert.equal(g.links.length, 1, "broken link should stay");
  g.values[a] = 0;
  assert.equal(g.erase(a), true);
  assert.equal(g.links.length, 0);
});

test("links cascade: a filled side rules out a side of another link", () => {
  const g = new Game(entry, null);
  const { d, a, b, c } = freeDigit(g);
  // second link: (p, d) where p sees a, or (q, e)
  const free = [...Array(81).keys()].filter((i) => empty(g, i) && ![a, b, c].includes(i));
  const p = free.find((x) => isPeer(x, a) && !isPeer(x, c) && !PEERS[x].some((j) => g.values[j] === d));
  const q = free.find((x) => x !== p && !isPeer(x, a) && !isPeer(x, b) && !isPeer(x, c));
  assert.ok(p !== undefined && q !== undefined);
  const e = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((x) => !PEERS[q].some((j) => g.values[j] === x) && x !== d);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  g.addLink({ cell: p, digit: d }, { cell: q, digit: e });
  const r = g.place(c, d);
  assert.equal(g.values[a], d);
  assert.equal(g.values[q], e);
  assert.deepEqual(r.autoFilled.map((x) => x.cell), [a, q]);
});

test("a link inside one cell: two digits, one must be it", () => {
  const g = new Game(entry, null);
  const { d, a, c } = (() => { const x = freeDigit(g); return { d: x.d, a: x.b, c: x.c }; })();
  const e = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((x) => x !== d && !PEERS[a].some((j) => g.values[j] === x));
  assert.equal(g.addLink({ cell: a, digit: d }, { cell: a, digit: e }).changed, true);
  g.place(c, d); // c sees a: a can't be d
  assert.equal(g.values[a], e);
});

test("auto-fills follow layer rules: counted in the own layer, unchecked in a guess, undone with it", () => {
  const g = new Game(entry, null);
  // build a link whose auto-fill is wrong
  const { d, a, b, c } = freeDigit(g);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  const wrongFill = sol(a) !== d;
  g.place(c, d);
  assert.equal(g.mistakes, (sol(c) !== d ? 1 : 0) + (wrongFill ? 1 : 0));

  const h = new Game(entry, null);
  const x = freeDigit(h);
  const free = [...Array(81).keys()].filter((i) => empty(h, i) && ![x.a, x.b, x.c].includes(i) && !isPeer(i, x.a) && !isPeer(i, x.b) && !isPeer(i, x.c));
  h.guess(free[0], sol(free[0]));             // layer 1
  h.addLink({ cell: x.a, digit: x.d }, { cell: x.b, digit: x.d });
  assert.equal(h.links[0].layer, 1);
  h.place(x.c, x.d);
  assert.equal(h.mistakes, 0);
  assert.equal(h.owner[x.a], 1);
  h.popGuess();
  assert.equal(h.values[x.a], 0);
  assert.equal(h.links.length, 0);            // the link was made in the guess
});

test("links made before a guess come back when the guess is undone", () => {
  const g = new Game(entry, null);
  const { d, a, b, c } = freeDigit(g);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  const free = [...Array(81).keys()].filter((i) => empty(g, i) && ![a, b, c].includes(i) && !isPeer(i, a) && !isPeer(i, b) && !isPeer(i, c));
  g.guess(free[0], sol(free[0]));
  g.place(c, d);                               // the link fires inside the guess
  assert.equal(g.links.length, 0);
  g.popGuess();
  assert.equal(g.links.length, 1);
  assert.equal(g.values[a], 0);
});

test("links survive saving and loading", () => {
  const g = new Game(entry, null);
  const { d, a, b } = freeDigit(g);
  g.addLink({ cell: a, digit: d }, { cell: b, digit: d });
  const r = new Game(entry, JSON.parse(JSON.stringify(g.toJSON())));
  assert.deepEqual(r.links, [{ a: { cell: a, digit: d }, b: { cell: b, digit: d }, layer: 0 }]);
});
