// Pet Crush game rules: pure functions on a grid of tile types, no DOM.
// grid[r][c] is a tile type (0..types-1) or null while cells are empty.

export function makeRng(seed = Date.now()) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const at = (g, r, c) => (r >= 0 && r < g.length && c >= 0 && c < g[0].length ? g[r][c] : undefined);

// A new board with no ready-made matches and at least one possible move.
export function newBoard(size, types, rng) {
  for (;;) {
    const g = [];
    for (let r = 0; r < size; r++) {
      g.push([]);
      for (let c = 0; c < size; c++) {
        let t;
        do t = Math.floor(rng() * types);
        while ((at(g, r, c - 1) === t && at(g, r, c - 2) === t) || (at(g, r - 1, c) === t && at(g, r - 2, c) === t));
        g[r].push(t);
      }
    }
    if (findMove(g)) return g;
  }
}

// All runs of 3+ equal tiles. Returns { cells: Set of "r,c", runs: [{type, cells: [[r,c]...]}] }.
export function findMatches(g) {
  const size = g.length, runs = [], cells = new Set();
  const scan = (get, horizontal) => {
    for (let a = 0; a < size; a++) {
      let start = 0;
      for (let b = 1; b <= size; b++) {
        const cur = b < size ? get(a, b) : undefined;
        const prev = get(a, start);
        if (cur !== prev || cur === null) {
          if (prev !== null && prev !== undefined && b - start >= 3) {
            const run = [];
            for (let k = start; k < b; k++) run.push(horizontal ? [a, k] : [k, a]);
            runs.push({ type: prev, cells: run });
            run.forEach(([r, c]) => cells.add(`${r},${c}`));
          }
          start = b;
        }
      }
    }
  };
  scan((r, c) => g[r][c], true);
  scan((c, r) => g[r][c], false);
  return { cells, runs };
}

export const adjacent = ([r1, c1], [r2, c2]) => Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1;

export function swap(g, [r1, c1], [r2, c2]) {
  const t = g[r1][c1];
  g[r1][c1] = g[r2][c2];
  g[r2][c2] = t;
}

// Some swap that makes a match, as [[r,c],[r,c]], or null.
export function findMove(g) {
  const size = g.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const r2 = r + dr, c2 = c + dc;
        if (r2 >= size || c2 >= size) continue;
        swap(g, [r, c], [r2, c2]);
        const ok = findMatches(g).cells.size > 0;
        swap(g, [r, c], [r2, c2]);
        if (ok) return [[r, c], [r2, c2]];
      }
    }
  }
  return null;
}

// Points for one clearing step: 10 per tile, bonus for long runs, times the chain level.
export function scoreFor(match, chain) {
  let pts = match.cells.size * 10;
  for (const run of match.runs) {
    if (run.cells.length === 4) pts += 40;
    if (run.cells.length >= 5) pts += 100;
  }
  return pts * chain;
}

// Moves tiles down into empty cells. Returns moves [{from:[r,c], to:[r,c]}].
export function applyGravity(g) {
  const size = g.length, moves = [];
  for (let c = 0; c < size; c++) {
    let write = size - 1;
    for (let r = size - 1; r >= 0; r--) {
      if (g[r][c] !== null) {
        if (write !== r) {
          g[write][c] = g[r][c];
          g[r][c] = null;
          moves.push({ from: [r, c], to: [write, c] });
        }
        write--;
      }
    }
  }
  return moves;
}
