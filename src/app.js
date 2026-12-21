import { LEVELS, levelByName, levelOfId, Game, PEERS, rowOf, colOf, formatTime } from "./game.js";
import {
  loadSettings, saveSettings, loadGame, saveGame, deleteGame, allGames, lastGameId,
  resetAll, requestPersistence, DIGIT_COLORS,
} from "./store.js";
import { initAds, triggerAd, adShowing } from "./ads.js";

const app = document.getElementById("app");
let settings = loadSettings();
let cleanup = null;

// ---------- Icons ----------
const icon = (path, extra = "") =>
  `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${path}</svg>`;
const ICONS = {
  back: icon('<path d="M15 18l-6-6 6-6"/>'),
  gear: icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  pencil: icon('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  eraser: icon('<path d="M20 20H9L4 15a2 2 0 0 1 0-2.8L13.2 3a2 2 0 0 1 2.8 0L21 8a2 2 0 0 1 0 2.8L12 20"/><path d="M7.5 9.5l7 7"/>'),
  restart: icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  check: icon('<path d="M20 6L9 17l-5-5"/>', 'stroke-width="3"'),
  play: icon('<path d="M7 4l13 8-13 8z"/>', 'fill="currentColor" stroke="none"'),
  guess: icon('<path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5"/><circle cx="12" cy="18.5" r="0.6" fill="currentColor"/><circle cx="12" cy="12" r="10"/>'),
  x: icon('<path d="M18 6L6 18M6 6l12 12"/>', 'stroke-width="2.5"'),
  undo: icon('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  history: icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>'),
};

// ---------- Data ----------
const levelCache = {};
async function loadLevel(name) {
  if (!levelCache[name]) {
    const res = await fetch(`puzzles/${name}.json`);
    if (!res.ok) throw new Error(`Could not load ${name} puzzles`);
    levelCache[name] = (await res.json()).puzzles;
  }
  return levelCache[name];
}
const loadAllLevels = () => Promise.all(LEVELS.map((l) => loadLevel(l.name)));

function levelStats(level, puzzles, games) {
  let solved = 0, started = 0, best = null, total = 0;
  for (const p of puzzles) {
    const g = games[p.id];
    if (!g || g.puzzle !== p.puzzle) continue;
    if (g.solved) {
      solved++;
      total += g.elapsedMs;
      if (best === null || g.elapsedMs < best) best = g.elapsedMs;
    } else started++;
  }
  return { solved, started, count: puzzles.length, best, avg: solved ? total / solved : null };
}

function applySettings() {
  document.documentElement.style.setProperty("--accent", settings.digitColor);
  // Guess layers cycle through colors that stand apart from the player's own.
  layerColors().forEach((c, k) => document.documentElement.style.setProperty(`--layer-${k + 1}`, c));
  document.documentElement.classList.toggle("no-same", !settings.highlightSame);
}

const LAYER_PALETTE = ["#e8590c", "#7c4ddb", "#0e9488", "#d63384", "#2f9e44", "#2f6fde"];
const LAYER_COUNT = 5;
// The five colors used for guess layers 1, 2, 3... (cycling), never the player's own.
function layerColors() {
  return LAYER_PALETTE.filter((c) => c !== settings.digitColor).slice(0, LAYER_COUNT);
}
const layerClass = (layer) => (layer > 0 ? `lc-${((layer - 1) % LAYER_COUNT) + 1}` : "");

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------- Toast and confirm ----------
function toast(text) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = document.createElement("div");
  t.className = "toast";
  t.setAttribute("role", "status");
  t.textContent = text;
  // In a game, sit in the gap just above the buttons, clear of the board and pad.
  const anchor = document.querySelector(".game .tools:not([hidden]), .game .solved-bar:not([hidden])");
  if (anchor) t.style.bottom = `${window.innerHeight - anchor.getBoundingClientRect().top + 10}px`;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 2800);
}

// A bottom sheet asking to confirm. Resolves true for ok, false otherwise.
function confirmSheet({ title, text, ok = "OK", cancel = "Cancel" }) {
  return new Promise((resolve) => {
    const dlg = document.createElement("div");
    dlg.className = "overlay";
    dlg.innerHTML = `
      <div class="sheet confirm" role="alertdialog" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        <p class="muted">${esc(text)}</p>
        <button class="btn danger-solid wide" data-ok>${esc(ok)}</button>
        <button class="btn wide" data-cancel>${esc(cancel)}</button>
      </div>`;
    document.body.appendChild(dlg);
    requestAnimationFrame(() => dlg.classList.add("show"));
    const done = (v) => { dlg.classList.remove("show"); setTimeout(() => dlg.remove(), 200); resolve(v); };
    dlg.addEventListener("click", (e) => {
      if (e.target.closest("[data-ok]")) done(true);
      else if (e.target === dlg || e.target.closest("[data-cancel]")) done(false);
    });
  });
}

// ---------- Router ----------
async function route() {
  cleanup?.();
  cleanup = null;
  const [, view, arg] = (location.hash.slice(1) || "/").split("/");
  window.scrollTo(0, 0);
  try {
    if (view === "level" && levelByName(arg)) await levelView(levelByName(arg));
    else if (view === "play" && arg && levelOfId(arg)) await gameView(arg);
    else await homeView();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="screen"><div class="error"><p>Something went wrong loading puzzles.</p><p class="muted">${esc(e.message)}</p><a class="btn primary" href="#/">Back home</a></div></div>`;
  }
}
window.addEventListener("hashchange", route);

// ---------- Home ----------
async function homeView() {
  const lists = await loadAllLevels();
  const games = allGames();
  const lastId = lastGameId();
  const last = lastId && games[lastId] && !games[lastId].solved ? lastId : null;

  let cont = "";
  if (last) {
    const level = levelOfId(last);
    const list = lists[LEVELS.indexOf(level)];
    const index = list.findIndex((p) => p.id === last);
    if (index >= 0) {
      const g = new Game(list[index], games[last]);
      cont = `
        <a class="continue" href="#/play/${last}">
          <span class="continue-play">${ICONS.play}</span>
          <span class="continue-text">
            <strong>Continue</strong>
            <span class="muted">${level.label} #${index + 1} · ${formatTime(g.elapsedMs)}</span>
          </span>
          <span class="ring" style="--p:${g.progress()}"><span>${Math.round(g.progress() * 100)}%</span></span>
        </a>`;
    }
  }

  const cards = LEVELS.map((level, k) => {
    const s = levelStats(level, lists[k], games);
    return `
      <a class="level-card lv-${level.name}" href="#/level/${level.name}">
        <div class="level-head">
          <span class="level-name">${level.label}</span>
          <span class="level-count">${s.solved}<span class="muted"> / ${s.count}</span></span>
        </div>
        <div class="bar"><span style="width:${(s.solved / s.count) * 100}%"></span></div>
        <div class="level-meta muted">
          <span>Best ${s.best === null ? "–" : formatTime(s.best)}</span>
          <span>Avg ${s.avg === null ? "–" : formatTime(s.avg)}</span>
          ${s.started ? `<span>${s.started} in progress</span>` : ""}
        </div>
      </a>`;
  }).join("");

  app.innerHTML = `
    <div class="screen home">
      <header class="topbar">
        <h1 class="logo">Sudoku</h1>
        <button class="icon-btn" id="settings-btn" aria-label="Settings">${ICONS.gear}</button>
      </header>
      ${cont}
      <div class="levels">${cards}</div>
    </div>`;
  document.getElementById("settings-btn").onclick = () => openSettings(route);
}

// ---------- Level ----------
async function levelView(level) {
  const list = await loadLevel(level.name);
  const games = allGames();
  const next = list.findIndex((p) => !games[p.id]?.solved);

  const tiles = list.map((p, i) => {
    const g = games[p.id]?.puzzle === p.puzzle ? games[p.id] : null;
    let state = "new", extra = "";
    if (g?.solved) { state = "solved"; extra = `<span class="tile-time">${formatTime(g.elapsedMs)}</span>`; }
    else if (g) {
      state = "started";
      const pr = new Game(p, g).progress();
      extra = `<span class="tile-bar"><span style="width:${pr * 100}%"></span></span>`;
    }
    return `<a class="tile ${state}" href="#/play/${p.id}" aria-label="Puzzle ${i + 1}, ${state}">
      <span class="tile-num">${state === "solved" ? ICONS.check : i + 1}</span>${extra}</a>`;
  }).join("");

  const s = levelStats(level, list, games);
  app.innerHTML = `
    <div class="screen">
      <header class="topbar">
        <a class="icon-btn" href="#/" aria-label="Back">${ICONS.back}</a>
        <h1 class="title">${level.label}</h1>
        <span class="topbar-right muted">${s.solved}/${s.count}</span>
      </header>
      ${next >= 0 ? `<a class="btn primary wide" href="#/play/${list[next].id}">${ICONS.play} Play #${next + 1}</a>` : `<p class="all-done">Every ${level.label.toLowerCase()} puzzle solved!</p>`}
      <div class="tiles">${tiles}</div>
    </div>`;
}

// ---------- Settings ----------
function openSettings(onClose) {
  const dlg = document.createElement("div");
  dlg.className = "overlay";
  const swatches = DIGIT_COLORS.map((c) =>
    `<button class="swatch ${c.value === settings.digitColor ? "on" : ""}" data-color="${c.value}" style="--c:${c.value}" aria-label="${c.name}"></button>`
  ).join("");
  dlg.innerHTML = `
    <div class="sheet" role="dialog" aria-label="Settings">
      <h2>Settings</h2>
      <div class="setting">
        <span>Your numbers</span>
        <div class="swatches">${swatches}</div>
      </div>
      <div class="preview-row">
        ${[5, 3, 8].map((d) => `<span class="preview given">${d}</span>`).join("")}
        ${[1, 7, 4].map((d) => `<span class="preview mine">${d}</span>`).join("")}
      </div>
      <label class="setting toggle">
        <span>Show mistakes<small class="muted">Mark wrong numbers in red and count them</small></span>
        <input type="checkbox" id="mistakes-setting" ${settings.showMistakes ? "checked" : ""}>
        <span class="switch"></span>
      </label>
      <label class="setting toggle">
        <span>Highlight matching numbers</span>
        <input type="checkbox" id="hl" ${settings.highlightSame ? "checked" : ""}>
        <span class="switch"></span>
      </label>
      <button class="btn wide" id="update">Get latest version</button>
      <button class="btn danger wide" id="reset">Reset all progress</button>
      <button class="btn primary wide" id="close">Done</button>
    </div>`;
  document.body.appendChild(dlg);
  requestAnimationFrame(() => dlg.classList.add("show"));

  const close = () => {
    dlg.classList.remove("show");
    setTimeout(() => dlg.remove(), 200);
    onClose?.();
  };
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) return close();
    const sw = e.target.closest(".swatch");
    if (sw) {
      settings.digitColor = sw.dataset.color;
      saveSettings(settings);
      applySettings();
      dlg.querySelectorAll(".swatch").forEach((b) => b.classList.toggle("on", b === sw));
    }
  });
  dlg.querySelector("#hl").onchange = (e) => {
    settings.highlightSame = e.target.checked;
    saveSettings(settings);
    applySettings();
  };
  dlg.querySelector("#mistakes-setting").onchange = (e) => {
    settings.showMistakes = e.target.checked;
    saveSettings(settings);
  };
  // Clears only the offline cache (never progress, which lives in localStorage) and reloads.
  dlg.querySelector("#update").onclick = async (e) => {
    e.currentTarget.textContent = "Updating…";
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("sodoku-")).map((k) => caches.delete(k)));
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
    } catch {}
    location.reload();
  };
  dlg.querySelector("#reset").onclick = () => {
    if (confirm("Erase all saved games and stats? This can't be undone.")) {
      resetAll();
      settings = loadSettings();
      applySettings();
      close();
    }
  };
  dlg.querySelector("#close").onclick = close;
}

// ---------- Game ----------
async function gameView(id) {
  const level = levelOfId(id);
  const list = await loadLevel(level.name);
  const index = list.findIndex((p) => p.id === id);
  if (index < 0) { location.hash = "#/"; return; }
  const entry = list[index];
  const saved = loadGame(entry);
  const game = new Game(entry, saved, { checkMistakes: !!settings.showMistakes });
  let touched = !!saved;
  let notesMode = false;
  let guessMode = false; // one-shot: the next digit starts a new guess layer
  let selected = game.solved ? -1 : firstOpenCell();
  let moveCount = 0;
  let alive = true;
  const adCtx = { level: level.name, number: index + 1, id };

  function firstOpenCell() {
    for (let i = 0; i < 81; i++) if (!game.isLocked(i)) return i;
    return -1;
  }

  const cellHtml = [...Array(81).keys()].map((i) => {
    const cls = ["cell", `r${rowOf(i)}`, `c${colOf(i)}`];
    return `<div class="${cls.join(" ")}" data-i="${i}" role="gridcell"></div>`;
  }).join("");
  const padHtml = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) =>
    `<button class="pad-btn" data-d="${d}"><span class="pad-digit">${d}</span><span class="pad-left"></span></button>`
  ).join("");

  app.innerHTML = `
    <div class="screen game">
      <header class="topbar">
        <a class="icon-btn" href="#/level/${level.name}" aria-label="Back">${ICONS.back}</a>
        <div class="game-title">
          <strong>${level.label} #${index + 1}</strong>
          <span class="muted"><span id="timer">${formatTime(game.elapsedMs)}</span>${game.checkMistakes ? ` · <span id="mistakes"></span>` : ""}<span class="depth-chip" id="depth-chip" hidden></span></span>
        </div>
        <div class="topbar-actions">
          <button class="icon-btn small" id="history-btn" aria-label="Guess history" hidden>${ICONS.history}</button>
          <button class="icon-btn" id="restart" aria-label="Restart puzzle">${ICONS.restart}</button>
        </div>
      </header>
      <div class="board-wrap"><div class="board" id="board" role="grid">${cellHtml}</div></div>
      <div class="tools">
        <button class="tool" id="notes-btn" aria-pressed="false">${ICONS.pencil}<span>Notes</span><span class="badge">Off</span></button>
        <button class="tool" id="erase-btn">${ICONS.eraser}<span>Erase</span></button>
        <button class="tool guess-btn" id="guess-btn" aria-pressed="false">${ICONS.guess}<span>Guess</span><span class="badge">Off</span></button>
        <button class="tool undo-guess" id="undo-guess" hidden>${ICONS.undo}<span>Undo guess</span><span class="badge" id="depth-badge"></span></button>
      </div>
      <div class="pad" id="pad">${padHtml}</div>
      <div class="solved-bar" id="solved-bar" hidden>
        <span>${ICONS.check} Solved in <strong id="solved-time"></strong></span>
        <button class="btn" id="again">Play again</button>
      </div>
    </div>`;

  const board = document.getElementById("board");
  const cells = [...board.children];
  const padBtns = [...document.querySelectorAll(".pad-btn")];
  const timerEl = document.getElementById("timer");
  const mistakesEl = document.getElementById("mistakes");
  const notesBtn = document.getElementById("notes-btn");

  function render() {
    const sel = selected;
    const selVal = sel >= 0 ? game.values[sel] : 0;
    const peerSet = sel >= 0 ? new Set(PEERS[sel]) : new Set();
    const init = game.topInitiator;
    for (let i = 0; i < 81; i++) {
      const el = cells[i];
      const v = game.values[i];
      const cl = el.classList;
      cl.toggle("given", game.isGiven(i));
      cl.toggle("mine", v !== 0 && !game.isGiven(i));
      cl.toggle("wrong", game.showsWrong(i));
      // Color comes from the layer that last set what the cell shows.
      const lc = game.isGiven(i) ? "" : layerClass(v ? game.owner[i] : game.noteOwner[i]);
      if (el.dataset.lc !== lc) {
        if (el.dataset.lc) cl.remove(el.dataset.lc);
        if (lc) cl.add(lc);
        el.dataset.lc = lc;
      }
      cl.toggle("initiator", !!init && init.cell === i && v !== 0);
      cl.toggle("selected", i === sel);
      cl.toggle("peer", peerSet.has(i));
      cl.toggle("same", selVal !== 0 && v === selVal && i !== sel && !game.showsWrong(i));
      cl.toggle("conflict", selVal !== 0 && game.showsWrong(sel) && peerSet.has(i) && v === selVal);
      const key = v ? `v${v}` : `n${game.notes[i]}:${selVal}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        if (v) el.innerHTML = `<span class="digit">${v}</span>`;
        else if (game.notes[i]) {
          let h = '<span class="notes">';
          for (let d = 1; d <= 9; d++) {
            const on = game.notes[i] & (1 << d);
            h += `<span class="${on && d === selVal ? "hl" : ""}">${on ? d : ""}</span>`;
          }
          el.innerHTML = h + "</span>";
        } else el.innerHTML = "";
      }
    }
    for (const b of padBtns) {
      const d = Number(b.dataset.d);
      // With mistakes hidden there can be more than nine of a digit on the board.
      const left = Math.max(0, 9 - game.placedCount(d));
      b.querySelector(".pad-left").textContent = left || "";
      b.classList.toggle("done", left === 0);
      // With mistakes hidden, a "done" digit may include wrong ones, so keep it tappable.
      b.classList.toggle("soft", left === 0 && !game.checkMistakes);
      b.disabled = game.solved;
    }
    if (mistakesEl) {
      mistakesEl.textContent = game.mistakes === 1 ? "1 mistake" : `${game.mistakes} mistakes`;
      mistakesEl.classList.toggle("has", game.mistakes > 0);
    }
    // Guessing gives away nothing only when mistakes are hidden, so the Guess
    // button is offered only then. Undo stays available for existing layers.
    const depth = game.depth;
    const topLc = layerClass(depth);
    const guessBtn = document.getElementById("guess-btn");
    guessBtn.hidden = game.checkMistakes;
    guessBtn.classList.toggle("on", guessMode);
    guessBtn.setAttribute("aria-pressed", String(guessMode));
    guessBtn.querySelector(".badge").textContent = guessMode ? "On" : "Off";
    guessBtn.className = guessBtn.className.replace(/\blc-\d\b/g, "").trim() + " " + layerClass(depth + 1);
    const undoBtn = document.getElementById("undo-guess");
    undoBtn.hidden = depth === 0;
    undoBtn.className = `tool undo-guess ${topLc}`;
    document.getElementById("depth-badge").textContent = depth;
    const chip = document.getElementById("depth-chip");
    chip.hidden = depth === 0;
    chip.className = `depth-chip ${topLc}`;
    chip.textContent = `Guess ${depth}`;
    board.className = `board ${depth ? `guessing ${topLc}` : ""}`;
    document.getElementById("history-btn").hidden = game.history.length === 0;
    const pad = document.querySelector(".pad");
    pad.className = `pad ${notesMode ? "notes-mode" : ""} ${guessMode ? `guess-mode ${layerClass(depth + 1)}` : ""}`;
    notesBtn.classList.toggle("on", notesMode);
    notesBtn.setAttribute("aria-pressed", String(notesMode));
    notesBtn.querySelector(".badge").textContent = notesMode ? "On" : "Off";
    const bar = document.getElementById("solved-bar");
    bar.hidden = !game.solved;
    document.querySelector(".tools").hidden = game.solved;
    document.getElementById("pad").hidden = game.solved;
    if (game.solved) document.getElementById("solved-time").textContent = formatTime(game.elapsedMs);
  }

  // One-shot CSS animation on a cell, with an optional delay.
  function animate(i, name, delayMs = 0) {
    const el = cells[i];
    el.classList.remove(name);
    void el.offsetWidth; // restart the animation if it's already applied
    el.style.setProperty("--delay", `${delayMs}ms`);
    el.classList.add(name);
    el.addEventListener("animationend", () => el.classList.remove(name), { once: true });
  }
  const dist = (a, b) => Math.max(Math.abs(rowOf(a) - rowOf(b)), Math.abs(colOf(a) - colOf(b)));

  function save() {
    if (touched) saveGame(game);
  }

  function input(digit) {
    if (selected < 0 || game.solved) return;
    if (guessMode) {
      if (game.isGiven(selected) || game.values[selected] !== 0) {
        toast("A guess starts in an empty cell. Pick one, then a number.");
        animate(selected, "shake");
        return;
      }
      guessMode = false; // one-shot
      const r = game.guess(selected, digit);
      touched = true;
      afterPlace(r, digit);
      return;
    }
    if (notesMode && game.values[selected] === 0) {
      if (game.isLocked(selected)) return;
      game.toggleNote(selected, digit);
      touched = true;
      render(); save();
      return;
    }
    const r = game.place(selected, digit);
    if (!r.changed) return;
    touched = true;
    afterPlace(r, digit);
  }

  function afterPlace(r, digit) {
    render();
    if (game.checkMistakes && !r.correct) {
      animate(selected, "shake");
      navigator.vibrate?.(60);
    } else if (r.solved) {
      tick();
      const origin = selected;
      selected = -1;
      render();
      for (let i = 0; i < 81; i++) animate(i, "win", dist(i, origin) * 70);
      navigator.vibrate?.([30, 50, 30, 50, 80]);
      setTimeout(async () => {
        await triggerAd("puzzle-solved", adCtx);
        if (alive) showWin();
      }, 1100);
    } else {
      animate(selected, "pop");
      for (const unit of r.completedUnits) {
        for (const j of unit) animate(j, "flash", dist(j, selected) * 45);
      }
      if (r.completedUnits.length) navigator.vibrate?.(25);
      if (r.digitDone) {
        const btn = padBtns[digit - 1];
        btn.classList.add("celebrate");
        btn.addEventListener("animationend", () => btn.classList.remove("celebrate"), { once: true });
      }
      if (r.full && !r.solved) {
        toast(game.depth ? "The board is full, but it isn't solved yet. Maybe undo a guess?" : "The board is full, but it isn't solved yet.");
      }
    }
    save();
    if (!r.solved) {
      moveCount++;
      triggerAd("moves", { ...adCtx, moves: moveCount });
    }
  }

  function erase() {
    if (selected < 0) return;
    if (game.erase(selected)) { touched = true; render(); save(); }
  }

  function select(i) {
    selected = i;
    render();
  }

  board.addEventListener("pointerdown", (e) => {
    const c = e.target.closest(".cell");
    if (c) select(Number(c.dataset.i));
  });
  document.getElementById("pad").addEventListener("click", (e) => {
    const b = e.target.closest(".pad-btn");
    if (b) input(Number(b.dataset.d));
  });
  notesBtn.onclick = () => { notesMode = !notesMode; if (notesMode) guessMode = false; render(); };

  // ----- Guessing -----
  const cellName = (i) => `row ${rowOf(i) + 1}, column ${colOf(i) + 1}`;
  function toggleGuessMode() {
    if (game.checkMistakes || game.solved) return;
    guessMode = !guessMode;
    if (guessMode) notesMode = false;
    render();
  }
  async function undoGuess() {
    if (!game.depth) return;
    const init = game.topInitiator;
    const n = game.topLayerChanges();
    const what = init ? `the ${init.digit} in ${cellName(init.cell)}` : "this guess";
    const ok = await confirmSheet({
      title: `Undo guess ${game.depth}?`,
      text: `This removes ${what}${n > 1 ? ` and the ${n - 1 === 1 ? "number" : `${n - 1} numbers`} placed after it` : ""}. Notes go back to how they were before the guess.`,
      ok: "Undo guess",
      cancel: "Keep it",
    });
    if (!ok || !alive) return;
    game.popGuess();
    if (init) selected = init.cell;
    render(); save();
  }
  function showHistory() {
    const rows = [...game.history].reverse().map((h) => `
      <li class="${h.undone ? "undone" : ""}">
        <span class="hist-dot ${layerClass(h.depth)}"></span>
        <span><b>${h.digit}</b> in ${cellName(h.cell)}</span>
        <span class="muted">guess ${h.depth} · ${h.undone ? "undone" : "active"}</span>
      </li>`).join("");
    const dlg = document.createElement("div");
    dlg.className = "overlay";
    dlg.innerHTML = `
      <div class="sheet history" role="dialog" aria-label="Guess history">
        <h2>Guess history</h2>
        <p class="muted small">Every guess on this puzzle, newest first.</p>
        <ul class="hist-list">${rows}</ul>
        <button class="btn wide" data-close>Close</button>
      </div>`;
    document.body.appendChild(dlg);
    requestAnimationFrame(() => dlg.classList.add("show"));
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg || e.target.closest("[data-close]")) { dlg.classList.remove("show"); setTimeout(() => dlg.remove(), 200); }
    });
  }
  document.getElementById("guess-btn").onclick = toggleGuessMode;
  document.getElementById("undo-guess").onclick = undoGuess;
  document.getElementById("history-btn").onclick = showHistory;
  document.getElementById("erase-btn").onclick = erase;
  const restart = () => {
    deleteGame(game.id);
    route();
  };
  document.getElementById("restart").onclick = () => {
    if (!touched || confirm("Restart this puzzle? Your progress on it will be cleared.")) restart();
  };
  document.getElementById("again").onclick = restart;

  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector(".overlay, .ad-overlay")) return;
    const k = e.key;
    if (/^[1-9]$/.test(k)) { input(Number(k)); e.preventDefault(); }
    else if (k === "Backspace" || k === "Delete" || k === "0") { erase(); e.preventDefault(); }
    else if (k === "n" || k === "N") { notesMode = !notesMode; if (notesMode) guessMode = false; render(); }
    else if (k === "g" || k === "G") { toggleGuessMode(); }
    else if (k.startsWith("Arrow")) {
      if (selected < 0) selected = 0;
      let r = rowOf(selected), c = colOf(selected);
      if (k === "ArrowUp") r = (r + 8) % 9;
      if (k === "ArrowDown") r = (r + 1) % 9;
      if (k === "ArrowLeft") c = (c + 8) % 9;
      if (k === "ArrowRight") c = (c + 1) % 9;
      select(r * 9 + c);
      e.preventDefault();
    }
  }
  document.addEventListener("keydown", onKey);

  // Timer: counts only while the game is on screen and unsolved.
  let lastTick = performance.now();
  function tick() {
    const now = performance.now();
    if (!game.solved && !document.hidden && !adShowing()) game.elapsedMs += now - lastTick;
    lastTick = now;
    timerEl.textContent = formatTime(game.elapsedMs);
  }
  let saveCounter = 0;
  const interval = setInterval(() => {
    tick();
    if (++saveCounter % 5 === 0) save();
  }, 1000);
  function onVisibility() {
    if (document.hidden) { tick(); save(); }
    else lastTick = performance.now();
  }
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", save);

  function showWin() {
    const games = allGames();
    const s = levelStats(level, list, games);
    const isBest = s.best !== null && Math.round(game.elapsedMs) <= s.best && s.solved > 1;
    const nextIdx = [...list.keys()].map((k) => (index + 1 + k) % list.length).find((k) => !games[list[k].id]?.solved);
    const dlg = document.createElement("div");
    dlg.className = "overlay";
    dlg.innerHTML = `
      <div class="sheet win-card" role="dialog" aria-label="Puzzle solved">
        <div class="win-badge">${ICONS.check}</div>
        <h2>Solved!</h2>
        <p class="muted">${level.label} #${index + 1}</p>
        <div class="win-stats ${game.checkMistakes ? "" : "two"}">
          <div><strong>${formatTime(game.elapsedMs)}</strong><span class="muted">${isBest ? "New best!" : "Time"}</span></div>
          ${game.checkMistakes ? `<div><strong>${game.mistakes}</strong><span class="muted">${game.mistakes === 1 ? "Mistake" : "Mistakes"}</span></div>` : ""}
          <div><strong>${s.solved}/${s.count}</strong><span class="muted">Solved</span></div>
        </div>
        ${nextIdx !== undefined ? `<a class="btn primary wide" href="#/play/${list[nextIdx].id}">Next puzzle</a>` : ""}
        <button class="btn wide" id="win-close">View board</button>
      </div>`;
    document.body.appendChild(dlg);
    requestAnimationFrame(() => dlg.classList.add("show"));
    const close = () => { dlg.classList.remove("show"); setTimeout(() => dlg.remove(), 200); };
    dlg.querySelector("#win-close").onclick = close;
    dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("a")) close(); });
  }

  render();
  triggerAd("enter-level", adCtx);
  cleanup = () => {
    alive = false;
    tick();
    save();
    clearInterval(interval);
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", save);
    document.querySelectorAll(".overlay").forEach((o) => o.remove());
  };
}

// ---------- Start ----------
applySettings();
requestPersistence();
initAds();
route();
triggerAd("app-open");

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
