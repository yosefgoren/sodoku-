#!/usr/bin/env node
// Generates a new batch of puzzles and appends it to puzzles/*.json.
//
//   node generator/generate.mjs --seed <seed> [--count 100]
//       Append a batch with `count` new puzzles per level.
//   node generator/generate.mjs --reproduce <batch>
//       Regenerate an existing batch from its recorded seed and check it
//       matches the committed puzzles. Writes nothing.
//
// Existing puzzles are never changed or renumbered.

import fs from "node:fs";
import {
  LEVELS, FORMAT_VERSION, MANIFEST_PATH, PUZZLE_DIR,
  seededRandom, loadQQWing, qqwingInfo,
  readLevel, serializeLevel, readManifest, levelFile, sha256,
} from "./lib.mjs";

const SYMMETRY = "rotate180";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`Unexpected argument: ${a}`);
    args[a.slice(2)] = argv[i + 1];
    i++;
  }
  return args;
}

// Core generation. Fully determined by `seed`, `count` and the set of
// puzzle strings that already exist (which are skipped as duplicates).
export function generateBatch({ seed, count, existingPuzzles }) {
  const Q = loadQQWing(seededRandom(seed));
  const ss = new Q();
  ss.setRecordHistory(true);
  ss.setPrintStyle(Q.PrintStyle.ONE_LINE);

  const seen = new Set(existingPuzzles);
  const out = Object.fromEntries(LEVELS.map((l) => [l.name, []]));
  const byQQ = Object.fromEntries(LEVELS.map((l) => [l.qqwing, l]));
  let attempts = 0;

  const done = () => LEVELS.every((l) => out[l.name].length >= count);
  while (!done()) {
    attempts++;
    if (!ss.generatePuzzleSymmetry(Q.Symmetry.ROTATE180)) continue;
    ss.solve();
    const level = byQQ[ss.getDifficulty()];
    if (!level || out[level.name].length >= count) continue;

    const puzzle = ss.getPuzzleString().trim();
    const solution = ss.getSolutionString().trim();
    if (seen.has(puzzle)) continue;
    seen.add(puzzle);

    out[level.name].push({
      puzzle,
      solution,
      givens: ss.getGivenCount(),
      stats: {
        singles: ss.getSingleCount(),
        hiddenSingles: ss.getHiddenSingleCount(),
        nakedPairs: ss.getNakedPairCount(),
        hiddenPairs: ss.getHiddenPairCount(),
        pointing: ss.getPointingPairTripleCount(),
        boxLine: ss.getBoxLineReductionCount(),
        guesses: ss.getGuessCount(),
      },
    });
  }
  return { puzzles: out, attempts };
}

function appendBatch(seed, count) {
  const manifest = readManifest();
  const levels = Object.fromEntries(LEVELS.map((l) => [l.name, readLevel(l.name).puzzles]));
  const existingPuzzles = Object.values(levels).flat().map((p) => p.puzzle);
  const batch = manifest.batches.length + 1;
  if (manifest.batches.some((b) => b.seed === seed)) {
    throw new Error(`Seed ${JSON.stringify(seed)} was already used; pick a new one.`);
  }

  const t0 = Date.now();
  const { puzzles, attempts } = generateBatch({ seed, count, existingPuzzles });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);

  fs.mkdirSync(PUZZLE_DIR, { recursive: true });
  const added = {};
  for (const l of LEVELS) {
    const list = levels[l.name];
    for (const p of puzzles[l.name]) {
      const id = `${l.prefix}-${String(list.length + 1).padStart(5, "0")}`;
      list.push({ id, ...p, batch });
    }
    added[l.name] = puzzles[l.name].length;
    const text = serializeLevel(l.name, list);
    fs.writeFileSync(levelFile(l.name), text);
    manifest.levels[l.name] = { file: `${l.name}.json`, count: list.length, sha256: sha256(text) };
  }

  manifest.formatVersion = FORMAT_VERSION;
  manifest.batches.push({
    batch,
    seed,
    countPerLevel: count,
    symmetry: SYMMETRY,
    generator: qqwingInfo(),
    added,
    date: new Date().toISOString().slice(0, 10),
  });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`Batch ${batch}: added ${JSON.stringify(added)} from ${attempts} generated puzzles in ${secs}s.`);
}

function reproduce(batchNo) {
  const manifest = readManifest();
  const b = manifest.batches.find((x) => x.batch === batchNo);
  if (!b) throw new Error(`No batch ${batchNo} in manifest.`);
  const info = qqwingInfo();
  if (info.commit !== b.generator.commit) {
    console.warn(`Warning: QQWing is at ${info.commit}, batch used ${b.generator.commit}.`);
  }
  const levels = Object.fromEntries(LEVELS.map((l) => [l.name, readLevel(l.name).puzzles]));
  const earlier = Object.values(levels).flat().filter((p) => p.batch < batchNo).map((p) => p.puzzle);
  const { puzzles } = generateBatch({ seed: b.seed, count: b.countPerLevel, existingPuzzles: earlier });

  let ok = true;
  for (const l of LEVELS) {
    const stored = levels[l.name].filter((p) => p.batch === batchNo).map(({ id, batch, ...rest }) => rest);
    if (JSON.stringify(stored) !== JSON.stringify(puzzles[l.name])) {
      ok = false;
      console.error(`Batch ${batchNo} ${l.name}: regenerated puzzles differ from committed ones.`);
    }
  }
  if (!ok) process.exit(1);
  console.log(`Batch ${batchNo} reproduced exactly from seed ${JSON.stringify(b.seed)}.`);
}

const args = parseArgs(process.argv.slice(2));
if (args.reproduce !== undefined) {
  reproduce(Number(args.reproduce));
} else if (args.seed !== undefined) {
  const count = Number(args.count ?? 100);
  if (!Number.isInteger(count) || count < 1) throw new Error("--count must be a positive integer");
  appendBatch(String(args.seed), count);
} else {
  console.error("Usage: generate.mjs --seed <seed> [--count 100] | --reproduce <batch>");
  process.exit(2);
}
