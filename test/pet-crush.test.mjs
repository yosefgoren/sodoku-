import { test } from "node:test";
import assert from "node:assert/strict";
import { newBoard, findMatches, findMove, applyGravity, scoreFor, makeRng, swap } from "../ads/pet-crush/logic.js";

test("new boards have no matches and at least one move", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const g = newBoard(7, 6, makeRng(seed));
    assert.equal(findMatches(g).cells.size, 0, `seed ${seed}`);
    assert.ok(findMove(g), `seed ${seed}`);
  }
});

test("finds horizontal, vertical and crossing runs", () => {
  const g = [
    [0, 0, 0, 1],
    [2, 1, 3, 1],
    [2, 4, 5, 1],
    [2, 3, 4, 5],
  ];
  const m = findMatches(g);
  assert.equal(m.runs.length, 3);
  assert.equal(m.cells.size, 9);
  assert.equal(scoreFor(m, 1), 90);
  assert.equal(scoreFor(m, 2), 180);
});

test("long runs score bonuses", () => {
  const g = [[1, 1, 1, 1, 1], [0, 2, 3, 4, 0], [2, 3, 4, 0, 2], [3, 4, 0, 2, 3], [4, 0, 2, 3, 4]];
  const m = findMatches(g);
  assert.equal(m.runs[0].cells.length, 5);
  assert.equal(scoreFor(m, 1), 50 + 100);
});

test("the move found really makes a match", () => {
  const g = newBoard(7, 6, makeRng(42));
  const [a, b] = findMove(g);
  swap(g, a, b);
  assert.ok(findMatches(g).cells.size >= 3);
});

test("gravity drops tiles and leaves gaps on top", () => {
  const g = [[1, 2], [null, 3], [4, null]];
  const moves = applyGravity(g);
  assert.deepEqual(g, [[null, null], [1, 2], [4, 3]]);
  assert.equal(moves.length, 3);
});
