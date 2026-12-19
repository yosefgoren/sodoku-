// Pure Sudoku logic: board geometry and game state. No DOM, no storage.

export const LEVELS = [
  { name: "simple", label: "Simple", prefix: "s" },
  { name: "easy", label: "Easy", prefix: "e" },
  { name: "intermediate", label: "Intermediate", prefix: "i" },
  { name: "expert", label: "Expert", prefix: "x" },
];
export const levelByName = (name) => LEVELS.find((l) => l.name === name);
export const levelOfId = (id) => LEVELS.find((l) => id.startsWith(l.prefix + "-"));

export const rowOf = (i) => Math.floor(i / 9);
export const colOf = (i) => i % 9;
export const boxOf = (i) => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);

const range9 = [...Array(9).keys()];
export const ROWS = range9.map((r) => range9.map((c) => r * 9 + c));
export const COLS = range9.map((c) => range9.map((r) => r * 9 + c));
export const BOXES = range9.map((b) =>
  range9.map((k) => (Math.floor(b / 3) * 3 + Math.floor(k / 3)) * 9 + (b % 3) * 3 + (k % 3))
);
// For each cell: its row, column and box (each a list of 9 cell indexes).
export const UNITS_OF = [...Array(81).keys()].map((i) => [ROWS[rowOf(i)], COLS[colOf(i)], BOXES[boxOf(i)]]);
export const PEERS = UNITS_OF.map((units, i) => [...new Set(units.flat())].filter((j) => j !== i));

const toDigits = (s) => [...s].map((ch) => (ch === "." ? 0 : Number(ch)));

// A game in progress. `values` holds every cell, givens included.
export class Game {
  constructor(entry, saved) {
    this.id = entry.id;
    this.puzzle = entry.puzzle;
    this.givens = toDigits(entry.puzzle);
    this.solution = toDigits(entry.solution);
    this.values = saved ? toDigits(saved.values) : [...this.givens];
    this.notes = saved?.notes?.length === 81 ? [...saved.notes] : new Array(81).fill(0);
    this.mistakes = saved?.mistakes ?? 0;
    this.elapsedMs = saved?.elapsedMs ?? 0;
    this.solved = saved?.solved ?? false;
    this.solvedAt = saved?.solvedAt ?? null;
  }

  isGiven(i) { return this.givens[i] !== 0; }
  isCorrect(i) { return this.values[i] !== 0 && this.values[i] === this.solution[i]; }
  isWrong(i) { return this.values[i] !== 0 && this.values[i] !== this.solution[i]; }
  // Givens and correct player digits can't be changed.
  isLocked(i) { return this.isGiven(i) || this.isCorrect(i); }

  // How many of `digit` are correctly placed.
  placedCount(digit) {
    let n = 0;
    for (let i = 0; i < 81; i++) if (this.values[i] === digit && this.solution[i] === digit) n++;
    return n;
  }

  // Number of correct player-filled cells out of those to fill, for progress bars.
  progress() {
    let toFill = 0, filled = 0;
    for (let i = 0; i < 81; i++) {
      if (this.isGiven(i)) continue;
      toFill++;
      if (this.isCorrect(i)) filled++;
    }
    return toFill ? filled / toFill : 1;
  }

  // Places a digit. Returns what happened, so the UI can react.
  place(i, digit) {
    if (this.solved || this.isLocked(i)) return { changed: false };
    if (this.values[i] === digit) return { changed: false };
    this.values[i] = digit;
    if (digit !== this.solution[i]) {
      this.mistakes++;
      return { changed: true, correct: false };
    }
    this.notes[i] = 0;
    const bit = 1 << digit;
    const clearedNotes = [];
    for (const j of PEERS[i]) {
      if (this.notes[j] & bit) { this.notes[j] &= ~bit; clearedNotes.push(j); }
    }
    const completedUnits = UNITS_OF[i].filter((u) => u.every((j) => this.isCorrect(j)));
    const digitDone = this.placedCount(digit) === 9;
    this.solved = this.values.every((v, j) => v === this.solution[j]);
    if (this.solved) this.solvedAt = Date.now();
    return { changed: true, correct: true, clearedNotes, completedUnits, digitDone, solved: this.solved };
  }

  toggleNote(i, digit) {
    if (this.solved || this.values[i] !== 0) return false;
    this.notes[i] ^= 1 << digit;
    return true;
  }

  // Clears a wrong digit, or the cell's notes. Returns true if anything changed.
  erase(i) {
    if (this.solved || this.isLocked(i)) return false;
    if (this.values[i] !== 0) { this.values[i] = 0; return true; }
    if (this.notes[i]) { this.notes[i] = 0; return true; }
    return false;
  }

  toJSON() {
    return {
      puzzle: this.puzzle,
      values: this.values.map((v) => (v ? String(v) : ".")).join(""),
      notes: this.notes,
      mistakes: this.mistakes,
      elapsedMs: Math.round(this.elapsedMs),
      solved: this.solved,
      solvedAt: this.solvedAt,
      updatedAt: Date.now(),
    };
  }
}

export function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return (h ? `${h}:` : "") + `${mm}:${String(sec).padStart(2, "0")}`;
}
