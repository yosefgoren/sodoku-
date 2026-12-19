#!/usr/bin/env node
// Checks the committed puzzle bank. Exits non-zero on any problem.
//
//   node generator/verify.mjs [--base <git-ref>]
//
// --base (default HEAD) is the git revision to compare against for the
// append-only check: every puzzle and batch that existed there must be
// unchanged. Use e.g. --base origin/main in CI.

import fs from "node:fs";
import { execFileSync } from "node:child_process";
import {
  LEVELS, FORMAT_VERSION, ROOT, levelFile,
  readManifest, readLevel, sha256,
  countSolutions, isValidSolution, isRotate180Symmetric,
  loadQQWing, seededRandom,
} from "./lib.mjs";

const args = process.argv.slice(2);
const base = args[0] === "--base" ? args[1] : "HEAD";

const errors = [];
const err = (msg) => errors.push(msg);

const manifest = readManifest();
if (manifest.formatVersion !== FORMAT_VERSION) err(`manifest: formatVersion ${manifest.formatVersion}, expected ${FORMAT_VERSION}`);

const batches = new Map(manifest.batches.map((b) => [b.batch, b]));
manifest.batches.forEach((b, i) => { if (b.batch !== i + 1) err(`manifest: batch #${i} is numbered ${b.batch}`); });

// Re-rate every puzzle with QQWing (fixed seed, so this is deterministic).
const Q = loadQQWing(seededRandom("verify"));
const rater = new Q();
rater.setRecordHistory(true);

const allPuzzles = new Map();
const addedPerBatch = new Map();
let total = 0;

for (const level of LEVELS) {
  const file = levelFile(level.name);
  if (!fs.existsSync(file)) { err(`${level.name}: file missing`); continue; }
  const text = fs.readFileSync(file, "utf8");
  const data = JSON.parse(text);
  const m = manifest.levels[level.name];
  if (!m) err(`${level.name}: not in manifest`);
  else {
    if (m.sha256 !== sha256(text)) err(`${level.name}: sha256 does not match manifest`);
    if (m.count !== data.puzzles.length) err(`${level.name}: manifest count ${m.count}, file has ${data.puzzles.length}`);
  }
  if (data.level !== level.name) err(`${level.name}: file says level "${data.level}"`);

  data.puzzles.forEach((p, i) => {
    const where = `${level.name}[${i}] ${p.id}`;
    total++;
    const expectedId = `${level.prefix}-${String(i + 1).padStart(5, "0")}`;
    if (p.id !== expectedId) err(`${where}: id should be ${expectedId}`);
    if (!/^[1-9.]{81}$/.test(p.puzzle)) { err(`${where}: malformed puzzle string`); return; }
    if (!isValidSolution(p.solution)) { err(`${where}: solution is not a valid grid`); return; }
    for (let c = 0; c < 81; c++) {
      if (p.puzzle[c] !== "." && p.puzzle[c] !== p.solution[c]) { err(`${where}: solution contradicts given at cell ${c}`); break; }
    }
    const givens = [...p.puzzle].filter((ch) => ch !== ".").length;
    if (p.givens !== givens) err(`${where}: givens is ${p.givens}, actual ${givens}`);
    const n = countSolutions(p.puzzle, 2);
    if (n !== 1) err(`${where}: has ${n === 0 ? "no" : "more than one"} solution`);

    const b = batches.get(p.batch);
    if (!b) err(`${where}: unknown batch ${p.batch}`);
    else {
      if (b.symmetry === "rotate180" && !isRotate180Symmetric(p.puzzle)) err(`${where}: givens not rotationally symmetric`);
      const key = `${p.batch}:${level.name}`;
      addedPerBatch.set(key, (addedPerBatch.get(key) || 0) + 1);
    }

    rater.setPuzzle([...p.puzzle].map((ch) => (ch === "." ? 0 : Number(ch))));
    rater.solve();
    if (rater.getDifficulty() !== level.qqwing) err(`${where}: QQWing rates it ${rater.getDifficultyAsString()}`);

    if (allPuzzles.has(p.puzzle)) err(`${where}: duplicate of ${allPuzzles.get(p.puzzle)}`);
    allPuzzles.set(p.puzzle, p.id);
  });
}

for (const b of manifest.batches) {
  for (const level of LEVELS) {
    const actual = addedPerBatch.get(`${b.batch}:${level.name}`) || 0;
    if ((b.added?.[level.name] ?? 0) !== actual) err(`batch ${b.batch}: manifest says ${b.added?.[level.name]} ${level.name}, files have ${actual}`);
  }
}

// Append-only check against the base revision.
function gitShow(path) {
  try {
    return execFileSync("git", ["-C", ROOT, "show", `${base}:${path}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch { return null; }
}
let compared = false;
const baseManifestText = gitShow("puzzles/manifest.json");
if (baseManifestText) {
  compared = true;
  const baseManifest = JSON.parse(baseManifestText);
  baseManifest.batches.forEach((b, i) => {
    if (JSON.stringify(b) !== JSON.stringify(manifest.batches[i])) err(`append-only: batch ${b.batch} changed since ${base}`);
  });
  for (const level of LEVELS) {
    const baseText = gitShow(`puzzles/${level.name}.json`);
    if (!baseText) continue;
    const before = JSON.parse(baseText).puzzles;
    const now = readLevel(level.name).puzzles;
    before.forEach((p, i) => {
      if (JSON.stringify(p) !== JSON.stringify(now[i])) err(`append-only: ${level.name} ${p.id} changed or removed since ${base}`);
    });
  }
}

if (errors.length) {
  console.error(errors.slice(0, 50).join("\n"));
  if (errors.length > 50) console.error(`...and ${errors.length - 50} more`);
  console.error(`\nFAILED: ${errors.length} problem(s).`);
  process.exit(1);
}
console.log(`OK: ${total} puzzles in ${manifest.batches.length} batch(es); unique solutions, levels, symmetry and hashes check out` +
  (compared ? `; nothing changed since ${base}.` : `; no earlier version at ${base} to compare.`));
