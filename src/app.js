import { LEVELS, levelByName, levelOfId, Game, PEERS, rowOf, colOf, formatTime } from "./game.js";
import {
  loadSettings, saveSettings, loadGame, saveGame, deleteGame, allGames, lastGameId,
  resetAll, requestPersistence, DIGIT_COLORS,
} from "./store.js";
import { initAds, triggerAd, adShowing } from "./ads.js";
import { Link, createSession, loadSession, forgetSession, shareLink, presenceColor, validAction } from "./coop.js";
import { KEY_RE } from "./coop-keys.js";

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
  share: icon('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16.5 14.2A5 5 0 0 1 22 19"/>'),
  copy: icon('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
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
    else if (view === "coop" && arg) await coopGuestView(arg);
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
// `remote` is set when playing as a co-op guest: the host's app owns the game,
// this screen shows the host's board and sends actions to it.
async function gameView(id, remote = null) {
  const level = levelOfId(id);
  const list = await loadLevel(level.name);
  const index = list.findIndex((p) => p.id === id);
  if (index < 0) { location.hash = "#/"; return; }
  const entry = list[index];
  const guest = !!remote;
  const saved = guest ? null : loadGame(entry);
  let game = new Game(entry, guest ? remote.initial.game : saved);
  let touched = !!saved;

  // ----- co-op state -----
  const me = () => (guest ? remote.myId : "host");
  let version = guest ? remote.initial.v : 1; // bumps on every change; guests' actions name the version they saw
  let pending = null;      // guest: an action waiting for the host's answer
  let hostPresent = true;  // guest: is the host's app connected?
  let presence = {};       // who has which cell selected: { id: cell }
  let hosting = null;      // host: { session, link, guests:Set, connected }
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
        <a class="icon-btn" href="${guest ? "#/" : `#/level/${level.name}`}" aria-label="Back">${ICONS.back}</a>
        <div class="game-title">
          <strong>${level.label} #${index + 1}</strong>
          <span class="muted"><span id="timer">${formatTime(game.elapsedMs)}</span> · <span id="mistakes"></span><span class="depth-chip" id="depth-chip" hidden></span><span class="coop-chip" id="coop-chip" hidden></span></span>
        </div>
        <div class="topbar-actions">
          <button class="icon-btn small" id="history-btn" aria-label="Guess history" hidden>${ICONS.history}</button>
          ${guest ? "" : `<button class="icon-btn small" id="share-btn" aria-label="Play together">${ICONS.share}</button>
          <button class="icon-btn" id="restart" aria-label="Restart puzzle">${ICONS.restart}</button>`}
        </div>
      </header>
      <div class="board-wrap"><div class="board" id="board" role="grid">${cellHtml}</div></div>
      <div class="coop-banner" id="coop-banner" hidden></div>
      <div class="tools">
        <button class="tool" id="notes-btn" aria-pressed="false">${ICONS.pencil}<span>Notes</span><span class="badge">Off</span></button>
        <button class="tool" id="erase-btn">${ICONS.eraser}<span>Erase</span></button>
        <button class="tool guess-btn" id="guess-btn" aria-pressed="false">${ICONS.guess}<span>Guess</span><span class="badge">Off</span></button>
        <button class="tool undo-guess" id="undo-guess" hidden>${ICONS.undo}<span>Undo guess</span><span class="badge" id="depth-badge"></span></button>
      </div>
      <div class="pad" id="pad">${padHtml}</div>
      <div class="solved-bar" id="solved-bar" hidden>
        <span>${ICONS.check} ${guest ? "Solved together in" : "Solved in"} <strong id="solved-time"></strong></span>
        ${guest ? `<a class="btn" href="#/">Home</a>` : `<button class="btn" id="again">Play again</button>`}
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
    // Other players' selected cells, outlined in their color.
    const others = new Map();
    for (const [who, cell] of Object.entries(presence)) {
      if (who !== me() && Number.isInteger(cell) && cell >= 0) others.set(cell, presenceColor(who));
    }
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
      cl.toggle("other-sel", others.has(i));
      if (others.has(i)) el.style.setProperty("--pc", others.get(i));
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
      // A "done" digit may include wrong ones, so it stays tappable.
      b.classList.toggle("soft", left === 0);
      b.disabled = game.solved || blocked();
    }
    if (mistakesEl) {
      mistakesEl.textContent = game.mistakes === 1 ? "1 mistake" : `${game.mistakes} mistakes`;
      mistakesEl.classList.toggle("has", game.mistakes > 0);
    }
    const depth = game.depth;
    const topLc = layerClass(depth);
    const guessBtn = document.getElementById("guess-btn");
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
    renderCoop();
  }

  // Guests can't change anything while the host's app is away.
  const blocked = () => guest && !hostPresent;

  function renderCoop() {
    const chip = document.getElementById("coop-chip");
    const banner = document.getElementById("coop-banner");
    if (guest) {
      chip.hidden = false;
      chip.className = `coop-chip ${hostPresent ? "on" : "away"}`;
      chip.textContent = hostPresent ? "Co-op" : "Host away";
      banner.hidden = hostPresent || game.solved;
      banner.textContent = "Your friend's game is closed right now. You can look, and play again as soon as they open it.";
    } else if (hosting) {
      const n = hosting.guests.size;
      chip.hidden = false;
      chip.className = `coop-chip ${hosting.connected ? "on" : "away"}`;
      chip.textContent = !hosting.connected ? "Sharing…" : n ? `Sharing · ${n === 1 ? "1 friend" : `${n} friends`}` : "Sharing";
      banner.hidden = true;
    } else {
      chip.hidden = true;
      banner.hidden = true;
    }
    document.querySelector(".tools").classList.toggle("blocked", blocked());
    document.getElementById("share-btn")?.classList.toggle("on", !!hosting);
    updateShareSheet();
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
    if (!guest && touched) saveGame(game);
  }

  function input(digit) {
    if (selected < 0 || game.solved || blocked()) return;
    if (guessMode) {
      if (game.isGiven(selected) || game.values[selected] !== 0) {
        toast("A guess starts in an empty cell. Pick one, then a number.");
        animate(selected, "shake");
        return;
      }
      guessMode = false; // one-shot
      return perform({ type: "guess", cell: selected, digit });
    }
    if (notesMode && game.values[selected] === 0) {
      if (game.isLocked(selected)) return;
      return perform({ type: "note", cell: selected, digit });
    }
    return perform({ type: "place", cell: selected, digit });
  }

  function erase() {
    if (selected < 0 || blocked()) return;
    perform({ type: "erase", cell: selected });
  }

  // Applies an action to the game (solo or host). Guests never call this.
  function applyAction(a) {
    switch (a.type) {
      case "place": { const r = game.place(a.cell, a.digit); return { changed: r.changed, r }; }
      case "guess": {
        if (game.isGiven(a.cell) || game.values[a.cell] !== 0) return { changed: false };
        const r = game.guess(a.cell, a.digit);
        return { changed: r.changed, r };
      }
      case "note":
        if (game.isGiven(a.cell) || game.values[a.cell] !== 0) return { changed: false };
        return { changed: game.toggleNote(a.cell, a.digit) };
      case "erase": return { changed: game.erase(a.cell) };
      case "undo": return { changed: game.popGuess() };
    }
    return { changed: false };
  }
  const slim = (r) => r && { mistake: r.mistake, solved: r.solved, full: r.full, digitDone: r.digitDone, completedUnits: r.completedUnits };

  // Every change goes through here. Solo and host apply it; a guest sends it
  // to the host, naming the version it saw, and waits for the answer.
  function perform(action) {
    if (guest) {
      if (pending || !hostPresent) return;
      pending = setTimeout(() => { pending = null; render(); }, 5000);
      remote.link.send({ t: "data", data: { t: "act", base: version, action } });
      return;
    }
    const res = applyAction(action);
    if (!res.changed) return;
    touched = true;
    version++;
    const fx = { by: me(), action, r: slim(res.r) };
    playFx(fx);
    save();
    broadcastState(fx);
  }

  // Animations and sounds for a change, on every screen. Some only for whoever made it.
  function playFx(fx) {
    const { action: a, r } = fx;
    const mine = fx.by === me();
    render();
    if (!r) return;
    const at = a.cell;
    if (r.mistake) {
      animate(at, "shake");
      if (mine) {
        navigator.vibrate?.(60);
        if (r.full) toast("The board is full, but it isn't solved yet.");
      }
    } else if (r.solved) {
      tick();
      selected = -1;
      render();
      for (let i = 0; i < 81; i++) animate(i, "win", dist(i, at) * 70);
      navigator.vibrate?.([30, 50, 30, 50, 80]);
      setTimeout(async () => {
        await triggerAd("puzzle-solved", adCtx);
        if (alive) (guest ? showGuestWin() : showWin());
      }, 1100);
    } else {
      animate(at, "pop");
      for (const unit of r.completedUnits || []) {
        for (const j of unit) animate(j, "flash", dist(j, at) * 45);
      }
      if (mine && r.completedUnits?.length) navigator.vibrate?.(25);
      if (r.digitDone) {
        const btn = padBtns[a.digit - 1];
        btn.classList.add("celebrate");
        btn.addEventListener("animationend", () => btn.classList.remove("celebrate"), { once: true });
      }
      if (mine && r.full) {
        toast(game.depth ? "The board is full, but it isn't solved yet. Maybe undo a guess?" : "The board is full, but it isn't solved yet.");
      }
    }
    if (mine && !r.solved) {
      moveCount++;
      triggerAd("moves", { ...adCtx, moves: moveCount });
    }
  }

  function select(i) {
    selected = i;
    render();
    sendPresence();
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
    if (game.solved) return;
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
    if (!ok || !alive || blocked()) return;
    if (init) selected = init.cell;
    perform({ type: "undo" });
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
    // Leaving the screen saves the game, so stop that first or the deleted
    // progress gets written straight back.
    touched = false;
    deleteGame(game.id);
    route();
  };
  if (!guest) {
    document.getElementById("restart").onclick = () => {
      if (!touched || confirm("Restart this puzzle? Your progress on it will be cleared.")) restart();
    };
    document.getElementById("again").onclick = restart;
    document.getElementById("share-btn").onclick = openShare;
  }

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
    if (!game.solved && !document.hidden && !adShowing() && !blocked()) game.elapsedMs += now - lastTick;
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
        <div class="win-stats">
          <div><strong>${formatTime(game.elapsedMs)}</strong><span class="muted">${isBest ? "New best!" : "Time"}</span></div>
          <div><strong>${game.mistakes}</strong><span class="muted">${game.mistakes === 1 ? "Mistake" : "Mistakes"}</span></div>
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

  // ---------- Co-op: host side ----------
  const stateMsg = () => ({ t: "state", v: version, puzzle: id, game: game.toJSON() });
  const presenceMsg = () => ({ t: "presence", sel: { ...presence, host: selected } });
  function sendTo(to, data) { hosting?.link.send({ t: "to", to, data }); }
  function broadcastState(fx) { if (hosting?.guests.size) sendTo("*", { ...stateMsg(), fx }); }
  function broadcastPresence() { if (hosting?.guests.size) sendTo("*", presenceMsg()); }
  function sendPresence() {
    if (guest) remote.link.send({ t: "data", data: { t: "sel", cell: selected } });
    else if (hosting) { presence.host = selected; broadcastPresence(); }
  }

  function startHosting(session) {
    hosting = { session, guests: new Set(), connected: false, link: null };
    const h = hosting;
    h.link = new Link(session.key, "host", {
      onOpen: () => h.link.send({ t: "auth", secret: session.secret }),
      onMessage: (m) => { if (hosting === h) onHostMessage(m); },
      onDown: () => { h.connected = false; h.guests.clear(); presence = {}; render(); },
      onFinal: (why) => {
        if (hosting !== h) return;
        hosting = null;
        presence = {};
        if (why === "replaced") toast("This game is now shared from another tab or device.");
        render();
      },
    });
    render();
  }

  function onHostMessage(m) {
    if (m.t === "ready") {
      hosting.connected = true;
      hosting.guests = new Set(m.guests);
      presence = { host: selected };
      if (hosting.guests.size) { sendTo("*", stateMsg()); broadcastPresence(); }
    } else if (m.t === "join") {
      hosting.guests.add(m.id);
      sendTo(m.id, stateMsg());
      sendTo(m.id, presenceMsg());
      toast("A friend joined your game.");
    } else if (m.t === "leave") {
      hosting.guests.delete(m.id);
      delete presence[m.id];
      broadcastPresence();
    } else if (m.t === "data") {
      onGuestData(m.from, m.data);
    }
    render();
  }

  function onGuestData(from, d) {
    if (!d || typeof d !== "object") return;
    if (d.t === "sync") return sendTo(from, stateMsg());
    if (d.t === "sel") {
      presence[from] = Number.isInteger(d.cell) ? d.cell : -1;
      broadcastPresence();
      return;
    }
    if (d.t !== "act") return;
    // Coherency: apply only if the guest saw the current version of the board.
    if (d.base !== version || !validAction(d.action) || game.solved) return sendTo(from, { ...stateMsg(), t: "reject" });
    const res = applyAction(d.action);
    if (!res.changed) return sendTo(from, { ...stateMsg(), fx: { by: from, action: d.action, r: null, noop: true } });
    touched = true;
    version++;
    const fx = { by: from, action: d.action, r: slim(res.r) };
    save();
    playFx(fx);
    broadcastState(fx);
  }

  function stopSharing() {
    if (!hosting) return;
    hosting.link.send({ t: "end" });
    const link = hosting.link;
    setTimeout(() => link.close(), 300);
    hosting = null;
    presence = {};
    forgetSession(id);
    render();
    toast("Stopped sharing. The old link no longer works.");
  }

  // The share sheet, kept up to date while open.
  let shareSheet = null;
  function openShare() {
    const dlg = document.createElement("div");
    dlg.className = "overlay";
    dlg.innerHTML = `<div class="sheet share" role="dialog" aria-label="Play together"></div>`;
    document.body.appendChild(dlg);
    shareSheet = dlg;
    updateShareSheet();
    requestAnimationFrame(() => dlg.classList.add("show"));
    dlg.addEventListener("click", async (e) => {
      const close = () => { dlg.classList.remove("show"); setTimeout(() => dlg.remove(), 200); shareSheet = null; };
      if (e.target === dlg || e.target.closest("[data-close]")) return close();
      if (e.target.closest("[data-start]")) {
        startHosting(loadSession(id) || (await createSession(id)));
      } else if (e.target.closest("[data-copy]")) {
        try { await navigator.clipboard.writeText(shareLink(hosting.session.key)); toast("Link copied."); }
        catch { dlg.querySelector("input")?.select(); toast("Select the link and copy it."); }
      } else if (e.target.closest("[data-native-share]")) {
        try { await navigator.share({ title: "Sudoku together", text: `Play ${level.label} #${index + 1} with me`, url: shareLink(hosting.session.key) }); } catch {}
      } else if (e.target.closest("[data-stop]")) {
        stopSharing();
      }
    });
  }
  function updateShareSheet() {
    const box = shareSheet?.querySelector(".sheet");
    if (!box) return;
    if (!hosting) {
      box.innerHTML = `
        <h2>Play together</h2>
        <p class="muted">Share a link and a friend can see this puzzle and play on it with you, live. It stays your game: progress, mistakes and the solve are saved here. They can play while you have it open.</p>
        <button class="btn primary wide" data-start>${ICONS.share} Start sharing</button>
        <button class="btn wide" data-close>Close</button>`;
      return;
    }
    const n = hosting.guests.size;
    const status = !hosting.connected ? "Connecting…" : n ? `${n === 1 ? "1 friend is" : `${n} friends are`} playing with you.` : "Waiting for a friend to open the link.";
    box.innerHTML = `
      <h2>Play together</h2>
      <p class="share-status ${hosting.connected ? "ok" : ""}"><span class="dot"></span>${status}</p>
      <input class="share-link" readonly value="${esc(shareLink(hosting.session.key))}" aria-label="Share link">
      <div class="share-actions">
        <button class="btn primary" data-copy>${ICONS.copy} Copy link</button>
        ${navigator.share ? `<button class="btn" data-native-share>Share…</button>` : ""}
      </div>
      <p class="muted small">Anyone with this link can play on this puzzle while you have it open.</p>
      <button class="btn danger wide" data-stop>Stop sharing</button>
      <button class="btn wide" data-close>Done</button>`;
  }

  // ---------- Co-op: guest side ----------
  function showGuestWin() {
    const dlg = document.createElement("div");
    dlg.className = "overlay";
    dlg.innerHTML = `
      <div class="sheet win-card" role="dialog" aria-label="Puzzle solved">
        <div class="win-badge">${ICONS.check}</div>
        <h2>Solved together!</h2>
        <p class="muted">${level.label} #${index + 1}</p>
        <div class="win-stats two">
          <div><strong>${formatTime(game.elapsedMs)}</strong><span class="muted">Time</span></div>
          <div><strong>${game.mistakes}</strong><span class="muted">${game.mistakes === 1 ? "Mistake" : "Mistakes"}</span></div>
        </div>
        <a class="btn primary wide" href="#/">Home</a>
        <button class="btn wide" id="win-close">View board</button>
      </div>`;
    document.body.appendChild(dlg);
    requestAnimationFrame(() => dlg.classList.add("show"));
    const close = () => { dlg.classList.remove("show"); setTimeout(() => dlg.remove(), 200); };
    dlg.querySelector("#win-close").onclick = close;
    dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("a")) close(); });
  }

  if (guest) {
    remote.onData = (d) => {
      if (!d || typeof d !== "object") return;
      if (d.t === "state" || d.t === "reject") {
        if (d.puzzle !== id || !d.game) return;
        game = new Game(entry, d.game);
        version = d.v;
        if (d.t === "reject" || d.fx?.by === me()) { clearTimeout(pending); pending = null; }
        if (d.t === "reject") toast("The board changed just before your move, so it wasn't applied.");
        if (d.fx && !d.fx.noop) playFx(d.fx); else render();
        lastTick = performance.now();
      } else if (d.t === "presence") {
        presence = d.sel || {};
        render();
      }
    };
    remote.onHost = (present) => {
      hostPresent = present;
      if (present) { remote.link.send({ t: "data", data: { t: "sync" } }); sendPresence(); }
      render();
    };
    remote.onDown = () => { hostPresent = false; render(); };
    remote.onFinal = (why) => {
      if (!alive) return;
      hostPresent = false;
      render();
      showCoopGone(why);
    };
  } else {
    const session = loadSession(id);
    if (session) startHosting(session); // keep sharing across visits until stopped
  }

  render();
  triggerAd("enter-level", adCtx);
  if (guest) { remote.link.send({ t: "data", data: { t: "sync" } }); sendPresence(); }
  cleanup = () => {
    alive = false;
    hosting?.link.close(); // just "away": the link keeps working when the game is opened again
    remote?.link.close();
    clearTimeout(pending);
    tick();
    save();
    clearInterval(interval);
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", save);
    document.querySelectorAll(".overlay").forEach((o) => o.remove());
  };
}

// ---------- Co-op guest entry ----------
// Opening a shared link: connect to the relay, wait for the host's board,
// then show it in the normal game screen in guest mode.
async function coopGuestView(key) {
  if (!KEY_RE.test(key)) return showCoopGone("bad");
  app.innerHTML = `
    <div class="screen">
      <header class="topbar">
        <a class="icon-btn" href="#/" aria-label="Back">${ICONS.back}</a>
        <h1 class="title">Play together</h1>
      </header>
      <div class="coop-wait">
        <div class="spinner" aria-hidden="true"></div>
        <p id="coop-status">Connecting…</p>
        <a class="btn wide" href="#/">Back home</a>
      </div>
    </div>`;
  const setStatus = (t) => { const el = document.getElementById("coop-status"); if (el) el.textContent = t; };
  const remote = { myId: null, initial: null, link: null, onData: null, onHost: null, onDown: null, onFinal: null };
  let started = false;
  const sync = () => remote.link.send({ t: "data", data: { t: "sync" } });
  remote.link = new Link(key, "guest", {
    onMessage: (m) => {
      if (m.t === "hello") {
        remote.myId = m.id;
        if (started) return remote.onHost?.(m.host);
        if (m.host) sync(); else setStatus("Waiting for your friend to open the game…");
      } else if (m.t === "host") {
        if (started) return remote.onHost?.(m.present);
        if (m.present) sync(); else setStatus("Waiting for your friend to open the game…");
      } else if (m.t === "data") {
        const d = m.data;
        if (started) return remote.onData?.(d);
        if (d?.t === "state" && typeof d.puzzle === "string" && levelOfId(d.puzzle) && d.game) {
          started = true;
          remote.initial = d;
          gameView(d.puzzle, remote).catch((e) => { console.error(e); showCoopGone("bad"); });
        }
      }
    },
    onDown: () => { if (started) remote.onDown?.(); else setStatus("Reconnecting…"); },
    onFinal: (why) => { if (started) remote.onFinal?.(why); else showCoopGone(why); },
  });
  cleanup = () => remote.link.close();
}

function showCoopGone(why) {
  const text = {
    ended: "Your friend stopped sharing this game.",
    full: "This game already has the most players it can take.",
    bad: "This link doesn't look right. Ask your friend to send it again.",
  }[why] || "This shared game isn't available.";
  document.querySelectorAll(".overlay").forEach((o) => o.remove());
  const dlg = document.createElement("div");
  dlg.className = "overlay";
  dlg.innerHTML = `
    <div class="sheet" role="alertdialog" aria-label="Shared game unavailable">
      <h2>${why === "ended" ? "Sharing ended" : "Can't join this game"}</h2>
      <p class="muted">${esc(text)}</p>
      <a class="btn primary wide" href="#/">Back home</a>
    </div>`;
  document.body.appendChild(dlg);
  requestAnimationFrame(() => dlg.classList.add("show"));
  dlg.addEventListener("click", (e) => { if (e.target.closest("a")) dlg.remove(); });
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
