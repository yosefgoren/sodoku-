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

const copyLink = (l) => ({ a: { ...l.a }, b: { ...l.b }, layer: l.layer ?? 0 });
const digitsToString = (vals) => vals.map((v) => (v ? String(v) : ".")).join("");

// A game in progress. `values` holds every cell, givens included.
//
// Mistakes: a wrong digit placed in the player's own layer (layer 0) shows red
// and counts. Inside guess layers nothing is checked, so a guess and what
// follows from it never reveal whether it was right. Nothing locks.
//
// Guessing is a stack of layers. Layer 0 is the player's own solving; each
// guess pushes a layer, started by its "initiator" (one digit in one empty
// cell). Every edit lands in the top layer: owner[i] / noteOwner[i] record
// which layer last set a cell's value / notes, which decides its color.
// popGuess() restores the board exactly as it was before the top guess.
//
// Links: "at least one of these two placements is true", each side a
// {cell, digit}. A side is ruled out when its cell holds another digit or its
// digit is placed in the same row, column or box. Then the other side is
// filled automatically, as if placed by hand at that moment (so mistakes
// follow the usual layer rules), which can set off further links. A link
// whose side comes true is done and removed; one with both sides ruled out is
// "broken" (a contradiction) and stays until erased or undone. Links belong
// to the layer they were made in.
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
    this.owner = saved?.owner?.length === 81 ? [...saved.owner] : new Array(81).fill(0);
    this.noteOwner = saved?.noteOwner?.length === 81 ? [...saved.noteOwner] : new Array(81).fill(0);
    this.layers = (saved?.layers || []).map((l) => ({
      initiator: l.initiator || null,
      snapshot: { values: toDigits(l.snapshot.values), notes: [...l.snapshot.notes], owner: [...l.snapshot.owner], noteOwner: [...l.snapshot.noteOwner], links: (l.snapshot.links || []).map(copyLink) },
    }));
    this.history = saved?.history ? [...saved.history] : [];
    this.links = (saved?.links || []).map(copyLink);
    // Saves from the old apply/discard guess mode become one layer without an initiator.
    if (!saved?.layers && saved?.guessBase?.values?.length === 81) {
      const base = toDigits(saved.guessBase.values);
      this.layers = [{ initiator: null, snapshot: { values: base, notes: [...saved.guessBase.notes], owner: new Array(81).fill(0), noteOwner: new Array(81).fill(0), links: [] } }];
      for (let i = 0; i < 81; i++) {
        if (this.values[i] !== base[i]) this.owner[i] = 1;
        if (this.notes[i] !== saved.guessBase.notes[i]) this.noteOwner[i] = 1;
      }
    }
  }

  isGiven(i) { return this.givens[i] !== 0; }
  isCorrect(i) { return this.values[i] !== 0 && this.values[i] === this.solution[i]; }
  isWrong(i) { return this.values[i] !== 0 && this.values[i] !== this.solution[i]; }
  // Wrong digits show only if placed in the player's own layer, not in a guess.
  showsWrong(i) { return this.owner[i] === 0 && this.isWrong(i); }
  // Only givens are fixed.
  isLocked(i) { return this.isGiven(i); }

  // ----- Guessing -----
  get depth() { return this.layers.length; }
  get topInitiator() { return this.layers.at(-1)?.initiator ?? null; }

  // Starts a new guess layer by placing `digit` in empty cell `i`.
  guess(i, digit) {
    if (this.solved || this.isGiven(i) || this.values[i] !== 0) return { changed: false };
    this.layers.push({
      initiator: { cell: i, digit },
      snapshot: { values: [...this.values], notes: [...this.notes], owner: [...this.owner], noteOwner: [...this.noteOwner], links: this.links.map(copyLink) },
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
    this.links = l.snapshot.links || [];
    if (l.initiator) {
      const h = [...this.history].reverse().find((e) => !e.undone && e.cell === l.initiator.cell && e.digit === l.initiator.digit);
      if (h) { h.undone = true; h.undoneAt = Date.now(); }
    }
    return true;
  }

  // How many of `digit` are on the board (for the number pad).
  placedCount(digit) {
    let n = 0;
    for (let i = 0; i < 81; i++) if (this.values[i] === digit) n++;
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

  // A unit counts as complete when it holds nine different digits.
  unitComplete(unit) {
    return new Set(unit.map((j) => this.values[j]).filter(Boolean)).size === 9;
  }

  // Places a digit. Returns what happened, so the UI can react.
  // Places a digit, then lets links react. Returns what happened, so the UI
  // can react; autoFilled lists placements made by links ({cell, digit, mistake}).
  place(i, digit) {
    const r = this._place(i, digit);
    if (!r.changed) return r;
    const autoFilled = this._resolveLinks();
    return this._finish({ ...r, autoFilled });
  }

  // Recomputes the board-wide parts of a result after links have filled cells.
  _finish(r) {
    this.solved = this.values.every((v, j) => v === this.solution[j]);
    if (this.solved) {
      this.solvedAt = this.solvedAt || Date.now();
      this.layers = []; // a solved board keeps whatever was guessed (and its colors)
    }
    return { ...r, solved: this.solved, full: this.isFull() };
  }

  _place(i, digit) {
    if (this.solved || this.isLocked(i)) return { changed: false };
    if (this.values[i] === digit) return { changed: false };
    this.values[i] = digit;
    this.owner[i] = this.depth;
    const wrong = digit !== this.solution[i];
    // Mistakes count only in the player's own layer.
    const counted = wrong && this.depth === 0;
    if (counted) this.mistakes++;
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
    return { changed: true, correct: !wrong, mistake: counted, clearedNotes, completedUnits, digitDone };
  }

  // ----- Links -----
  // "satisfied", "ruled-out" or "open" for one side of a link.
  sideState({ cell, digit }) {
    const v = this.values[cell];
    if (v === digit) return "satisfied";
    if (v !== 0) return "ruled-out";
    return PEERS[cell].some((j) => this.values[j] === digit) ? "ruled-out" : "open";
  }
  isBroken(link) { return this.sideState(link.a) === "ruled-out" && this.sideState(link.b) === "ruled-out"; }

  // Adds a link between two placements. Both cells must be empty.
  addLink(a, b) {
    if (this.solved) return { changed: false, reason: "solved" };
    if (a.cell === b.cell && a.digit === b.digit) return { changed: false, reason: "same" };
    for (const s of [a, b]) {
      if (this.isGiven(s.cell) || this.values[s.cell] !== 0) return { changed: false, reason: "filled" };
    }
    const key = (l) => [`${l.a.cell}:${l.a.digit}`, `${l.b.cell}:${l.b.digit}`].sort().join("|");
    const k = key({ a, b });
    if (this.links.some((l) => key(l) === k)) return { changed: false, reason: "exists" };
    this.links.push({ a: { ...a }, b: { ...b }, layer: this.depth });
    // A side may already be ruled out, in which case its partner fills right away.
    const autoFilled = this._resolveLinks();
    return this._finish({ changed: true, linked: true, autoFilled });
  }

  removeLinksAt(cell) {
    const before = this.links.length;
    this.links = this.links.filter((l) => l.a.cell !== cell && l.b.cell !== cell);
    return this.links.length !== before;
  }

  // Applies links until nothing changes: drops satisfied ones and fills the
  // partner of any ruled-out side. Returns the placements it made.
  _resolveLinks() {
    const filled = [];
    for (let guard = 0; guard < 200; guard++) {
      let acted = false;
      this.links = this.links.filter((l) => this.sideState(l.a) !== "satisfied" && this.sideState(l.b) !== "satisfied");
      for (const l of this.links) {
        const sa = this.sideState(l.a), sb = this.sideState(l.b);
        const target = sa === "ruled-out" && sb === "open" ? l.b : sb === "ruled-out" && sa === "open" ? l.a : null;
        if (!target) continue;
        const r = this._place(target.cell, target.digit);
        if (r.changed) {
          filled.push({ cell: target.cell, digit: target.digit, mistake: r.mistake, completedUnits: r.completedUnits, digitDone: r.digitDone });
          acted = true;
          break; // the board changed: look at every link again
        }
      }
      if (!acted) break;
    }
    this.links = this.links.filter((l) => this.sideState(l.a) !== "satisfied" && this.sideState(l.b) !== "satisfied");
    return filled;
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
    // An empty cell: clear its notes and any links touching it.
    const hadNotes = this.notes[i] !== 0;
    if (hadNotes) { this.notes[i] = 0; this.noteOwner[i] = this.depth; }
    const hadLinks = this.removeLinksAt(i);
    return hadNotes || hadLinks;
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
        snapshot: { values: digitsToString(l.snapshot.values), notes: [...l.snapshot.notes], owner: [...l.snapshot.owner], noteOwner: [...l.snapshot.noteOwner], links: l.snapshot.links.map(copyLink) },
      })),
      history: this.history.map((h) => ({ ...h })),
      links: this.links.map(copyLink),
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
