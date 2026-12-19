// Progress and settings in localStorage. Every game is its own key, keyed by
// puzzle id, and stores its puzzle string so a mismatch is detected rather
// than loading progress onto the wrong board.

const PREFIX = "sodoku:v1:";
const GAME = PREFIX + "game:";
const SETTINGS = PREFIX + "settings";
const LAST = PREFIX + "last";

export const DIGIT_COLORS = [
  { name: "Blue", value: "#2f6fde" },
  { name: "Teal", value: "#0e9488" },
  { name: "Green", value: "#2f9e44" },
  { name: "Purple", value: "#7c4ddb" },
  { name: "Pink", value: "#d63384" },
  { name: "Orange", value: "#e8590c" },
];

const DEFAULT_SETTINGS = { digitColor: DIGIT_COLORS[0].value, highlightSame: true };

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export function loadSettings() { return { ...DEFAULT_SETTINGS, ...(read(SETTINGS) || {}) }; }
export function saveSettings(s) { write(SETTINGS, s); }

// Returns saved progress for this puzzle, or null if none (or it belongs to a different puzzle).
export function loadGame(entry) {
  const saved = read(GAME + entry.id);
  return saved && saved.puzzle === entry.puzzle ? saved : null;
}
export function saveGame(game) {
  write(GAME + game.id, game.toJSON());
  write(LAST, game.id);
}
export function deleteGame(id) {
  try { localStorage.removeItem(GAME + id); } catch {}
}
export function lastGameId() { return read(LAST); }

// All saved games, as { id: savedState }.
export function allGames() {
  const out = {};
  try {
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k);
      if (key && key.startsWith(GAME)) {
        const v = read(key);
        if (v) out[key.slice(GAME.length)] = v;
      }
    }
  } catch {}
  return out;
}

export function resetAll() {
  try {
    const keys = [];
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

// Ask the browser not to evict our storage (helps on browsers that honor it).
export function requestPersistence() {
  try { navigator.storage?.persist?.(); } catch {}
}
