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
// Guessing is a stack of layers. Layer 0 is the player's own solving; each
// guess pushes a layer, started by its "initiator" (one digit in one empty
// cell). Every edit lands in the top layer: owner[i] / noteOwner[i] record
// which layer last set a cell's value / notes, which decides its color.
// popGuess() restores the board exactly as it was before the top guess.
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
    this.owner = saved?.owner?.length === 81 ? [...saved.owner] : new Array(81).fill(0);
    this.noteOwner = saved?.noteOwner?.length === 81 ? [...saved.noteOwner] : new Array(81).fill(0);
    this.layers = (saved?.layers || []).map((l) => ({
      initiator: l.initiator || null,
      snapshot: { values: toDigits(l.snapshot.values), notes: [...l.snapshot.notes], owner: [...l.snapshot.owner], noteOwner: [...l.snapshot.noteOwner] },
    }));
    this.history = saved?.history ? [...saved.history] : [];
    // Saves from the old apply/discard guess mode become one layer without an initiator.
    if (!saved?.layers && saved?.guessBase?.values?.length === 81) {
      const base = toDigits(saved.guessBase.values);
      this.layers = [{ initiator: null, snapshot: { values: base, notes: [...saved.guessBase.notes], owner: new Array(81).fill(0), noteOwner: new Array(81).fill(0) } }];
      for (let i = 0; i < 81; i++) {
        if (this.values[i] !== base[i]) this.owner[i] = 1;
        if (this.notes[i] !== saved.guessBase.notes[i]) this.noteOwner[i] = 1;
      }
    }
  }

  isGiven(i) { return this.givens[i] !== 0; }
  isCorrect(i) { return this.values[i] !== 0 && this.values[i] === this.solution[i]; }
  isWrong(i) { return this.values[i] !== 0 && this.values[i] !== this.solution[i]; }
  // Shown as wrong only when mistakes are checked.
  showsWrong(i) { return this.checkMistakes && this.isWrong(i); }
  // Givens can't change; correct digits also lock, but only when mistakes are checked.
  isLocked(i) { return this.isGiven(i) || (this.checkMistakes && this.isCorrect(i)); }

  // ----- Guessing -----
  get depth() { return this.layers.length; }
  get topInitiator() { return this.layers.at(-1)?.initiator ?? null; }

  // Starts a new guess layer by placing `digit` in empty cell `i`.
  guess(i, digit) {
    if (this.solved || this.isGiven(i) || this.values[i] !== 0) return { changed: false };
    this.layers.push({
      initiator: { cell: i, digit },
      snapshot: { values: [...this.values], notes: [...this.notes], owner: [...this.owner], noteOwner: [...this.noteOwner] },
    });
    this.history.push({ cell: i, digit, depth: this.depth, at: Date.now(), undone: false });
    const r = this.place(i, digit);
    return { ...r, changed: true, guessed: true };
  }

  // Cells whose value would change if the top guess were undone.
  topLayerChanges() {
    const l = this.layers.at(-1);
    if (!l) return 0;
    let n = 0;
    for (let i = 0; i < 81; i++) if (this.values[i] !== l.snapshot.values[i]) n++;
    return n;
  }

  // Undoes the top guess: the board goes back to exactly how it was before it.
  popGuess() {
    const l = this.layers.pop();
    if (!l) return false;
    this.values = l.snapshot.values;
    this.notes = l.snapshot.notes;
    this.owner = l.snapshot.owner;
    this.noteOwner = l.snapshot.noteOwner;
    if (l.initiator) {
      const h = [...this.history].reverse().find((e) => !e.undone && e.cell === l.initiator.cell && e.digit === l.initiator.digit);
      if (h) { h.undone = true; h.undoneAt = Date.now(); }
    }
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
    this.owner[i] = this.depth;
    const wrong = digit !== this.solution[i];
    if (this.checkMistakes && wrong) {
      this.mistakes++;
      return { changed: true, correct: false };
    }
    // Clear this digit from notes in the same row, column and box.
    this.notes[i] = 0;
    this.noteOwner[i] = this.depth;
    const bit = 1 << digit;
    const clearedNotes = [];
    for (const j of PEERS[i]) {
      if (this.notes[j] & bit) { this.notes[j] &= ~bit; this.noteOwner[j] = this.depth; clearedNotes.push(j); }
    }
    const completedUnits = UNITS_OF[i].filter((u) => this.unitComplete(u));
    const digitDone = this.placedCount(digit) === 9;
    this.solved = this.values.every((v, j) => v === this.solution[j]);
    if (this.solved) {
      this.solvedAt = Date.now();
      this.layers = []; // a solved board keeps whatever was guessed (and its colors)
    }
    return {
      changed: true, correct: !wrong, clearedNotes, completedUnits, digitDone,
      solved: this.solved, full: this.isFull(),
    };
  }

  toggleNote(i, digit) {
    if (this.solved || this.values[i] !== 0) return false;
    this.notes[i] ^= 1 << digit;
    this.noteOwner[i] = this.depth;
    return true;
  }

  // Clears a digit, or the cell's notes. Returns true if anything changed.
  erase(i) {
    if (this.solved || this.isLocked(i)) return false;
    if (this.values[i] !== 0) { this.values[i] = 0; this.owner[i] = this.depth; return true; }
    if (this.notes[i]) { this.notes[i] = 0; this.noteOwner[i] = this.depth; return true; }
    return false;
  }

  toJSON() {
    return {
      puzzle: this.puzzle,
      values: digitsToString(this.values),
      notes: [...this.notes],
      mistakes: this.mistakes,
      elapsedMs: Math.round(this.elapsedMs),
      solved: this.solved,
      solvedAt: this.solvedAt,
      owner: [...this.owner],
      noteOwner: [...this.noteOwner],
      layers: this.layers.map((l) => ({
        initiator: l.initiator,
        snapshot: { values: digitsToString(l.snapshot.values), notes: [...l.snapshot.notes], owner: [...l.snapshot.owner], noteOwner: [...l.snapshot.noteOwner] },
      })),
      history: this.history.map((h) => ({ ...h })),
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
