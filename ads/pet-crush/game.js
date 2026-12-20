// Pet Crush: swap neighbouring tiles to line up 3 or more. Rules live in logic.js;
// this file draws the board, handles input and plays the animations.

import { settings, closeAd, store } from "../ad-kit.js";
import { newBoard, findMatches, findMove, applyGravity, scoreFor, makeRng, swap, adjacent } from "./logic.js";

const SIZE = 7;
const TILES = [
  { id: "dog", say: "Woof! 🐾" },
  { id: "cat", say: "Meow! 😼" },
  { id: "person1", say: "Yay! 💛" },
  { id: "person2", say: "STONKS 📈", cls: "stonks" },
  { id: "mushroom", say: "Shroom boom! 🍄" },
  { id: "cinnabon", say: "Yum! 🤤" },
];
const GOAL = Math.max(1, Number(settings.goal) || 1500);
const MAX_MOVES = Math.max(1, Number(settings.moves) || 20);

const $ = (id) => document.getElementById(id);
const boardEl = $("board");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let grid, els, score, moves, busy, selected, rng, over, cell = 50, hintTimer;

// ---------- Layout ----------
function layout() {
  const wrap = boardEl.parentElement.getBoundingClientRect();
  const size = Math.floor(Math.max(200, Math.min(wrap.width, wrap.height, 460)));
  document.documentElement.style.setProperty("--board", `${size}px`);
  cell = (size - 12) / SIZE;
  document.documentElement.style.setProperty("--cell", `${cell}px`);
  boardEl.querySelectorAll(".slot").forEach((s) => s.remove());
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const s = document.createElement("div");
      s.className = `slot ${(r + c) % 2 ? "dark" : ""}`;
      Object.assign(s.style, { left: `${6 + c * cell + 2}px`, top: `${6 + r * cell + 2}px`, width: `${cell - 4}px`, height: `${cell - 4}px` });
      boardEl.prepend(s);
    }
  }
  if (els) els.forEach((row, r) => row.forEach((el, c) => el && place(el, r, c, false)));
}

function place(el, r, c, animate = true) {
  el.classList.toggle("no-anim", !animate);
  el.style.transform = `translate(${c * cell}px, ${r * cell}px)`;
}

function makeTile(type, r, c, fromRow) {
  const el = document.createElement("div");
  el.className = "tile";
  el.dataset.type = TILES[type].id;
  const img = document.createElement("img");
  img.src = `pets/${TILES[type].id}.webp`;
  img.alt = TILES[type].id;
  img.draggable = false;
  el.appendChild(img);
  boardEl.appendChild(el);
  place(el, fromRow, c, false);
  return el;
}

const cellOf = (el) => {
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (els[r][c] === el) return [r, c];
  return null;
};

// ---------- HUD ----------
function hud(bump) {
  $("score").textContent = score;
  $("moves").textContent = moves;
  $("moves").classList.toggle("low", moves <= 3);
  $("bar").style.width = `${Math.min(100, (score / GOAL) * 100)}%`;
  $("goal-text").textContent = score >= GOAL ? "Goal reached! 🎉" : `Goal: ${GOAL}`;
  if (bump) for (const id of bump) { const e = $(id); e.classList.remove("bump"); void e.offsetWidth; e.classList.add("bump"); }
  $("best").textContent = `Best: ${store.get("best", 0)}`;
}

function float(text, cls = "", x = 50, y = 45) {
  const f = document.createElement("div");
  f.className = `float ${cls}`;
  f.textContent = text;
  f.style.left = `${x}%`;
  f.style.top = `${y}%`;
  $("floats").appendChild(f);
  f.addEventListener("animationend", () => f.remove());
}
// Position of a board cell as a percentage of the floats layer.
function cellPct(r, c) {
  const wrap = $("floats").getBoundingClientRect(), b = boardEl.getBoundingClientRect();
  return [((b.left - wrap.left + 6 + (c + 0.5) * cell) / wrap.width) * 100, ((b.top - wrap.top + 6 + (r + 0.5) * cell) / wrap.height) * 100];
}

// ---------- Hints ----------
function clearHint() {
  clearTimeout(hintTimer);
  boardEl.querySelectorAll(".hint").forEach((e) => e.classList.remove("hint"));
}
function scheduleHint() {
  clearHint();
  if (over) return;
  hintTimer = setTimeout(() => {
    const m = findMove(grid);
    if (m && !busy) m.forEach(([r, c]) => els[r][c].classList.add("hint"));
  }, 5000);
}

// ---------- Selection and input ----------
function select(rc) {
  if (selected) els[selected[0]][selected[1]]?.classList.remove("selected");
  selected = rc;
  if (rc) els[rc[0]][rc[1]].classList.add("selected");
}

function tap(rc) {
  if (busy || over) return;
  if (!selected) return select(rc);
  if (selected[0] === rc[0] && selected[1] === rc[1]) return select(null);
  if (adjacent(selected, rc)) { const a = selected; select(null); return attempt(a, rc); }
  select(rc);
}

let drag = null;
boardEl.addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".tile");
  if (!el || busy || over) return;
  const rc = cellOf(el);
  if (!rc) return;
  drag = { x: e.clientX, y: e.clientY, rc, moved: false };
  boardEl.setPointerCapture(e.pointerId);
  clearHint();
});
boardEl.addEventListener("pointermove", (e) => {
  if (!drag || drag.moved) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < cell * 0.35) return;
  drag.moved = true;
  const [r, c] = drag.rc;
  const to = Math.abs(dx) > Math.abs(dy) ? [r, c + Math.sign(dx)] : [r + Math.sign(dy), c];
  if (to[0] < 0 || to[0] >= SIZE || to[1] < 0 || to[1] >= SIZE) return;
  select(null);
  attempt(drag.rc, to);
});
boardEl.addEventListener("pointerup", () => {
  if (drag && !drag.moved) tap(drag.rc);
  drag = null;
});
boardEl.addEventListener("pointercancel", () => { drag = null; });

// ---------- Turns ----------
function swapEls(a, b) {
  const t = els[a[0]][a[1]];
  els[a[0]][a[1]] = els[b[0]][b[1]];
  els[b[0]][b[1]] = t;
  place(els[a[0]][a[1]], a[0], a[1]);
  place(els[b[0]][b[1]], b[0], b[1]);
}

async function attempt(a, b) {
  if (busy || over) return;
  busy = true;
  clearHint();
  swap(grid, a, b);
  swapEls(a, b);
  await wait(230);
  let m = findMatches(grid);
  if (!m.cells.size) {
    swap(grid, a, b);
    swapEls(a, b);
    await wait(230);
    [a, b].forEach(([r, c]) => { const el = els[r][c]; el.classList.remove("nope"); void el.offsetWidth; el.classList.add("nope"); });
    busy = false;
    scheduleHint();
    return;
  }
  moves--;
  hud(["moves"]);

  let chain = 1;
  while (m.cells.size) {
    const pts = scoreFor(m, chain);
    score += pts;
    const cells = [...m.cells].map((k) => k.split(",").map(Number));
    const avg = cells.reduce((s, [r, c]) => [s[0] + r, s[1] + c], [0, 0]).map((v) => v / cells.length);
    const [px, py] = cellPct(avg[0], avg[1]);
    float(`+${pts}`, "points", px, py);

    // One fun line per step: STONKS always wins, then combos, then long runs.
    const stonks = m.runs.some((run) => TILES[run.type].id === "person2");
    const long = m.runs.find((run) => run.cells.length >= 4);
    if (stonks) float("STONKS 📈", "stonks", 50, 30);
    else if (chain >= 2) float(`Combo x${chain}!`, "", 50, 30);
    else if (long) float(TILES[long.type].say, "", 50, 30);
    navigator.vibrate?.(12 * chain);

    for (const [r, c] of cells) { els[r][c].classList.add("pop"); grid[r][c] = null; }
    await wait(270);
    for (const [r, c] of cells) { els[r][c].remove(); els[r][c] = null; }

    for (const { from, to } of applyGravity(grid)) {
      els[to[0]][to[1]] = els[from[0]][from[1]];
      els[from[0]][from[1]] = null;
    }
    for (let c = 0; c < SIZE; c++) {
      let empty = 0;
      while (empty < SIZE && grid[empty][c] === null) empty++;
      for (let r = 0; r < empty; r++) {
        grid[r][c] = Math.floor(rng() * TILES.length);
        els[r][c] = makeTile(grid[r][c], r, c, r - empty);
      }
    }
    void boardEl.offsetWidth; // let new tiles start above the board before they fall
    els.forEach((row, r) => row.forEach((el, c) => { el.classList.add("falling"); place(el, r, c); }));
    hud(["score"]);
    await wait(360);
    boardEl.querySelectorAll(".falling").forEach((e) => e.classList.remove("falling"));
    chain++;
    m = findMatches(grid);
  }

  if (!findMove(grid)) {
    float("Shuffle! 🔀", "", 50, 30);
    await reshuffle();
  }
  busy = false;
  checkEnd();
  scheduleHint();
}

async function reshuffle() {
  const fresh = newBoard(SIZE, TILES.length, rng);
  els.forEach((row) => row.forEach((el) => el.classList.add("pop")));
  await wait(270);
  boardEl.querySelectorAll(".tile").forEach((e) => e.remove());
  grid = fresh;
  els = grid.map((row, r) => row.map((t, c) => makeTile(t, r, c, r - SIZE)));
  void boardEl.offsetWidth;
  els.forEach((row, r) => row.forEach((el, c) => { el.classList.add("falling"); place(el, r, c); }));
  await wait(380);
  boardEl.querySelectorAll(".falling").forEach((e) => e.classList.remove("falling"));
}

function checkEnd() {
  const won = score >= GOAL;
  if (!won && moves > 0) return;
  over = true;
  clearHint();
  const best = Math.max(store.get("best", 0), score);
  store.set("best", best);
  hud();
  $("end-emoji").textContent = won ? "🏆" : "😿";
  $("end-title").textContent = won ? "You crushed it!" : "Out of moves!";
  $("end-text").textContent = won
    ? `${score} points in ${MAX_MOVES - moves} moves.`
    : score >= GOAL * 0.7 ? `${score} / ${GOAL} points. So close!` : `${score} / ${GOAL} points. The pets believe in you.`;
  setTimeout(() => { $("end").hidden = false; }, won ? 500 : 300);
  if (won) navigator.vibrate?.([30, 40, 30, 40, 80]);
}

// ---------- Start ----------
function start() {
  over = false;
  busy = false;
  selected = null;
  score = 0;
  moves = MAX_MOVES;
  rng = makeRng();
  $("end").hidden = true;
  boardEl.querySelectorAll(".tile").forEach((e) => e.remove());
  grid = newBoard(SIZE, TILES.length, rng);
  els = grid.map((row, r) => row.map((t, c) => makeTile(t, r, c, r - SIZE - 1)));
  void boardEl.offsetWidth;
  els.forEach((row, r) => row.forEach((el, c) => {
    el.style.transitionDelay = `${(SIZE - r) * 30 + c * 12}ms`;
    el.classList.add("falling");
    place(el, r, c);
  }));
  setTimeout(() => els.flat().forEach((el) => { el.style.transitionDelay = ""; el.classList.remove("falling"); }), 700);
  hud();
  scheduleHint();
}

$("headline").textContent = settings.headline || "";
$("again").onclick = start;
$("close").onclick = () => { if (window.parent !== window) closeAd(); else start(); };
window.addEventListener("resize", layout);

// Wait for the tile images so the board doesn't appear half-drawn.
await Promise.all(TILES.map((t) => new Promise((res) => { const i = new Image(); i.onload = i.onerror = res; i.src = `pets/${t.id}.webp`; })));
layout();
start();

// Read-only hook for automated tests.
window.__petCrush = {
  get grid() { return grid.map((row) => row.slice()); },
  get score() { return score; },
  get moves() { return moves; },
  get busy() { return busy; },
  get over() { return over; },
  get cell() { return cell; },
  types: TILES.map((t) => t.id),
};
