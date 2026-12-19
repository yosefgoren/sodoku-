// Shared helpers for the puzzle generator and verifier.
// No dependencies beyond Node's standard library.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PUZZLE_DIR = path.join(ROOT, "puzzles");
export const MANIFEST_PATH = path.join(PUZZLE_DIR, "manifest.json");
export const QQWING_DIR = path.join(ROOT, "tools", "qqwing");

export const FORMAT_VERSION = 1;

// Level names match QQWing's difficulty ratings. The id prefix is permanent.
export const LEVELS = [
  { name: "simple", prefix: "s", qqwing: 1 },
  { name: "easy", prefix: "e", qqwing: 2 },
  { name: "intermediate", prefix: "i", qqwing: 3 },
  { name: "expert", prefix: "x", qqwing: 4 },
];

export const levelFile = (name) => path.join(PUZZLE_DIR, `${name}.json`);

// ---------- Seeded randomness ----------

// cyrb128: turns any seed string into four 32-bit words.
function cyrb128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

// sfc32: small, fast PRNG returning floats in [0, 1), like Math.random.
export function seededRandom(seed) {
  let [a, b, c, d] = cyrb128(String(seed));
  return function () {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

// ---------- QQWing loading ----------

// Same file order as QQWing's own build/js_build.sh.
const QQWING_FILES = [
  "qqwing-object-start.js",
  "qqwing-private-static.js",
  "qqwing-private-instance.js",
  "qqwing-public-instance.js",
  "qqwing-object-end.js",
  "qqwing-public-static.js",
];

// Loads QQWing with `Math` shadowed by an object whose random() is the given
// seeded function, so generation is fully determined by the seed. Nothing
// global is patched. (A function scope is used rather than node:vm, which
// was ~35x slower because of cross-context calls.)
export function loadQQWing(random) {
  const src = QQWING_FILES.map((f) => {
    const p = path.join(QQWING_DIR, "src", "js", f);
    if (!fs.existsSync(p)) {
      throw new Error(`Missing ${p}. Run: git submodule update --init`);
    }
    return fs.readFileSync(p, "utf8");
  }).join("\n");
  const sandboxMath = Object.create(Math, { random: { value: random } });
  return new Function("Math", src + "\nreturn qqwing;")(sandboxMath);
}

export function qqwingInfo() {
  const commit = execFileSync("git", ["-C", QQWING_DIR, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const configure = fs.readFileSync(path.join(QQWING_DIR, "build", "configure.ac"), "utf8");
  const version = (configure.match(/AC_INIT\([^)]*?(\d+\.\d+\.[\d.]+)/) || [])[1] || "unknown";
  return { name: "qqwing", version, commit };
}

// ---------- Puzzle helpers ----------

export const ROWS = [...Array(9)].map((_, r) => [...Array(9)].map((_, c) => r * 9 + c));
export const COLS = [...Array(9)].map((_, c) => [...Array(9)].map((_, r) => r * 9 + c));
export const BOXES = [...Array(9)].map((_, b) =>
  [...Array(9)].map((_, i) => (Math.floor(b / 3) * 3 + Math.floor(i / 3)) * 9 + (b % 3) * 3 + (i % 3))
);
export const UNITS = [...ROWS, ...COLS, ...BOXES];

// Counts solutions, stopping at `limit`. Independent of QQWing:
// plain bitmask backtracking, choosing the cell with the fewest candidates.
export function countSolutions(puzzle, limit = 2) {
  const grid = [...puzzle].map((ch) => (ch === "." ? 0 : Number(ch)));
  const rowM = new Array(9).fill(0), colM = new Array(9).fill(0), boxM = new Array(9).fill(0);
  const boxOf = (i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3);
  for (let i = 0; i < 81; i++) {
    const v = grid[i];
    if (!v) continue;
    const bit = 1 << v, r = Math.floor(i / 9), c = i % 9, b = boxOf(i);
    if ((rowM[r] | colM[c] | boxM[b]) & bit) return 0; // givens conflict
    rowM[r] |= bit; colM[c] |= bit; boxM[b] |= bit;
  }
  let count = 0;
  const popcount = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };
  (function search() {
    let best = -1, bestMask = 0, bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (grid[i]) continue;
      const mask = ~(rowM[Math.floor(i / 9)] | colM[i % 9] | boxM[boxOf(i)]) & 0x3fe;
      const n = popcount(mask);
      if (n < bestN) { best = i; bestMask = mask; bestN = n; if (n <= 1) break; }
    }
    if (best === -1) { count++; return; }
    const r = Math.floor(best / 9), c = best % 9, b = boxOf(best);
    for (let v = 1; v <= 9 && count < limit; v++) {
      const bit = 1 << v;
      if (!(bestMask & bit)) continue;
      grid[best] = v; rowM[r] |= bit; colM[c] |= bit; boxM[b] |= bit;
      search();
      grid[best] = 0; rowM[r] &= ~bit; colM[c] &= ~bit; boxM[b] &= ~bit;
    }
  })();
  return count;
}

export function isValidSolution(solution) {
  if (!/^[1-9]{81}$/.test(solution)) return false;
  return UNITS.every((u) => new Set(u.map((i) => solution[i])).size === 9);
}

// Givens are symmetric under 180-degree rotation: cell i and cell 80-i match.
export function isRotate180Symmetric(puzzle) {
  for (let i = 0; i < 81; i++) {
    if ((puzzle[i] === ".") !== (puzzle[80 - i] === ".")) return false;
  }
  return true;
}

// ---------- File IO ----------

export const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

export function readLevel(name) {
  const p = levelFile(name);
  if (!fs.existsSync(p)) return { level: name, puzzles: [] };
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

// One puzzle per line so that appending a batch shows up as added lines in git.
export function serializeLevel(name, puzzles) {
  const lines = puzzles.map((p) => "    " + JSON.stringify(p));
  return `{\n  "level": ${JSON.stringify(name)},\n  "puzzles": [\n${lines.join(",\n")}\n  ]\n}\n`;
}

export function readManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    return { formatVersion: FORMAT_VERSION, levels: {}, batches: [] };
  }
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}
