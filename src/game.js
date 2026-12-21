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

const digitsToString = (vals) => vals.map((v) => (v ? String(v) : ".")).join("");

// A game in progress. `values` holds every cell, givens included.
//
// checkMistakes (a setting, off by default) decides whether the game reveals
// right and wrong: with it on, wrong digits count as mistakes and correct
// digits lock in place; with it off, nothing about the solution leaks until
// the board is solved.
//
// Guessing: startGuess() snapshots values and notes. Cells that differ from
// the snapshot are "guess" cells. applyGuess() keeps them; discardGuess()
// restores the snapshot exactly.
export class Game {
  constructor(entry, saved, { checkMistakes = false } = {}) {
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
    this.checkMistakes = checkMistakes;
    this.guessBase = saved?.guessBase?.values?.length === 81
      ? { values: toDigits(saved.guessBase.values), notes: [...saved.guessBase.notes] }
      : null;
  }

  isGiven(i) { return this.givens[i] !== 0; }
  isCorrect(i) { return this.values[i] !== 0 && this.values[i] === this.solution[i]; }
  isWrong(i) { return this.values[i] !== 0 && this.values[i] !== this.solution[i]; }
  // Shown as wrong only when mistakes are checked.
  showsWrong(i) { return this.checkMistakes && this.isWrong(i); }
  // Givens can't change; correct digits also lock, but only when mistakes are checked.
  isLocked(i) { return this.isGiven(i) || (this.checkMistakes && this.isCorrect(i)); }

  // ----- Guessing -----
  get guessing() { return this.guessBase !== null; }
  isGuessCell(i) { return this.guessing && this.values[i] !== 0 && this.values[i] !== this.guessBase.values[i]; }
  guessCount() {
    if (!this.guessing) return 0;
    let n = 0;
    for (let i = 0; i < 81; i++) if (this.values[i] !== this.guessBase.values[i]) n++;
    return n;
  }
  // True if discarding would change anything (values or notes).
  guessChanged() {
    if (!this.guessing) return false;
    return this.guessCount() > 0 || this.notes.some((n, i) => n !== this.guessBase.notes[i]);
  }
  startGuess() {
    if (this.solved || this.guessing) return false;
    this.guessBase = { values: [...this.values], notes: [...this.notes] };
    return true;
  }
  applyGuess() {
    if (!this.guessing) return false;
    this.guessBase = null;
    return true;
  }
  discardGuess() {
    if (!this.guessing) return false;
    this.values = [...this.guessBase.values];
    this.notes = [...this.guessBase.notes];
    this.guessBase = null;
    return true;
  }

  // How many of `digit` count as placed for the number pad: correct ones when
  // mistakes are checked, otherwise every one on the board.
  placedCount(digit) {
    let n = 0;
    for (let i = 0; i < 81; i++) {
      if (this.values[i] === digit && (!this.checkMistakes || this.solution[i] === digit)) n++;
    }
    return n;
  }

  // Share of the cells to fill that have a number in them, for progress bars.
  progress() {
    let toFill = 0, filled = 0;
    for (let i = 0; i < 81; i++) {
      if (this.isGiven(i)) continue;
      toFill++;
      if (this.values[i] !== 0) filled++;
    }
    return toFill ? filled / toFill : 1;
  }

  isFull() { return this.values.every((v) => v !== 0); }

  // A unit counts as complete when it holds nine different digits (all
  // correct, when mistakes are checked).
  unitComplete(unit) {
    if (this.checkMistakes) return unit.every((j) => this.isCorrect(j));
    return new Set(unit.map((j) => this.values[j]).filter(Boolean)).size === 9;
  }

  // Places a digit. Returns what happened, so the UI can react.
  place(i, digit) {
    if (this.solved || this.isLocked(i)) return { changed: false };
    if (this.values[i] === digit) return { changed: false };
    this.values[i] = digit;
    const wrong = digit !== this.solution[i];
    if (this.checkMistakes && wrong) {
      this.mistakes++;
      return { changed: true, correct: false };
    }
    // Clear this digit from notes in the same row, column and box.
    this.notes[i] = 0;
    const bit = 1 << digit;
    const clearedNotes = [];
    for (const j of PEERS[i]) {
      if (this.notes[j] & bit) { this.notes[j] &= ~bit; clearedNotes.push(j); }
    }
    const completedUnits = UNITS_OF[i].filter((u) => this.unitComplete(u));
    const digitDone = this.placedCount(digit) === 9;
    this.solved = this.values.every((v, j) => v === this.solution[j]);
    if (this.solved) {
      this.solvedAt = Date.now();
      this.guessBase = null; // a solved board keeps whatever was guessed
    }
    return {
      changed: true, correct: !wrong, clearedNotes, completedUnits, digitDone,
      solved: this.solved, full: this.isFull(),
    };
  }

  toggleNote(i, digit) {
    if (this.solved || this.values[i] !== 0) return false;
    this.notes[i] ^= 1 << digit;
    return true;
  }

  // Clears a digit, or the cell's notes. Returns true if anything changed.
  erase(i) {
    if (this.solved || this.isLocked(i)) return false;
    if (this.values[i] !== 0) { this.values[i] = 0; return true; }
    if (this.notes[i]) { this.notes[i] = 0; return true; }
    return false;
  }

  toJSON() {
    return {
      puzzle: this.puzzle,
      values: digitsToString(this.values),
      notes: this.notes,
      mistakes: this.mistakes,
      elapsedMs: Math.round(this.elapsedMs),
      solved: this.solved,
      solvedAt: this.solvedAt,
      guessBase: this.guessBase ? { values: digitsToString(this.guessBase.values), notes: this.guessBase.notes } : null,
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
