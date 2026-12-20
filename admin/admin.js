// Ad admin: edit the list of ad rules and save it to the server.
// Rules are checked top to bottom; the first one that matches shows its ad.
// Every criterion left empty means "any".

import { AD_POINTS, AD_TYPES, DIFFICULTIES, COMMON_SETTINGS, EMPTY_CONFIG, newRule, allSettingsFor } from "/src/ad-registry.js";
import { checkRule, pickRule, parseLevels } from "/src/ad-rules.js";
import { showAd } from "/src/ad-overlay.js";

const root = document.getElementById("admin");
const TOKEN_KEY = "sodoku:admin:token";

let token = localStorage.getItem(TOKEN_KEY) || "";
let who = null;
let saved = null;      // config as last loaded/saved
let config = null;     // working copy
let open = new Set();  // expanded rule ids
let busy = false;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = (x) => JSON.parse(JSON.stringify(x));
const dirty = () => JSON.stringify(config) !== JSON.stringify(saved);
const pointLabel = (id) => (id === "any" || !id ? "Any point" : AD_POINTS.find((p) => p.id === id)?.label || id);
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");

// ---------- API ----------
async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...opts, headers, cache: "no-store" });
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok) {
    const err = new Error(body?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.details = body?.details;
    throw err;
  }
  return body;
}

// ---------- Toast ----------
function toast(msg, kind = "") {
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 2600);
}

// ---------- Start ----------
async function start() {
  root.innerHTML = `<p class="muted center">Loading…</p>`;
  try {
    who = await api("/api/admin/whoami");
  } catch (e) {
    return renderLogin(e.status === 401 ? e.message : `Can't reach the server: ${e.message}`);
  }
  const cfg = await api("/api/ads/config");
  saved = normalize(cfg);
  config = clone(saved);
  render();
}

// Fill in anything missing so the editor always has every field.
function normalize(cfg) {
  const c = { ...clone(EMPTY_CONFIG), ...cfg };
  c.rules = (c.rules || []).map((r) => ({ ...newRule(r.id || newId()), ...r, settings: { ...(r.settings || {}) } }));
  delete c.updatedAt; delete c.updatedBy;
  return c;
}

function renderLogin(message) {
  root.innerHTML = `
    <div class="login card">
      <h1>Ad admin</h1>
      <p>${esc(message)}</p>
      <p class="muted small">If the site uses Cloudflare Access, open this page through your Access login.
      Otherwise enter the admin token set on the server.</p>
      <form id="login-form">
        <input type="password" id="token" placeholder="Admin token" autocomplete="current-password" value="">
        <button class="btn primary wide" type="submit">Sign in</button>
      </form>
      <a class="btn wide" href="/">Back to the game</a>
    </div>`;
  document.getElementById("login-form").onsubmit = (e) => {
    e.preventDefault();
    token = document.getElementById("token").value.trim();
    localStorage.setItem(TOKEN_KEY, token);
    start();
  };
}

// ---------- Main render ----------
function render() {
  const warn = [];
  if (!who.kv) warn.push("The ADS_KV binding is missing, so saving won't work.");
  if (!who.media) warn.push("The ADS_MEDIA binding is missing, so image uploads won't work.");

  root.innerHTML = `
    <header class="topbar">
      <a class="icon-btn" href="/" aria-label="Back to the game">←</a>
      <h1 class="title">Ad admin</h1>
      <span class="who muted small">${esc(who.email || (who.via === "token" ? "token login" : ""))}</span>
      ${who.via === "token" ? `<button class="btn small-btn" id="logout">Sign out</button>` : ""}
    </header>
    ${warn.map((w) => `<div class="banner warn">${esc(w)}</div>`).join("")}

    <section class="card">
      <h2>How it works</h2>
      <p class="muted small">At each ad point the game checks the rules from top to bottom and shows the ad of the
      first rule whose criteria all match. Empty criteria mean <b>any</b>. Dates use the player's local time.</p>
      <label class="field inline">
        <span>Minimum minutes between any two ads</span>
        <input type="number" min="0" step="1" data-global="globalCooldownMinutes" value="${esc(config.globalCooldownMinutes || 0)}">
      </label>
    </section>

    <section>
      <div class="section-head">
        <h2>Rules <span class="muted">(${config.rules.length})</span></h2>
        <button class="btn primary" id="add-rule">+ Add rule</button>
      </div>
      <div id="rules">${config.rules.map(ruleCard).join("") || `<p class="muted empty">No rules yet, so no ads will show.</p>`}</div>
    </section>

    <section class="card" id="sim">${simulatorHtml()}</section>

    <div class="savebar ${dirty() ? "show" : ""}" id="savebar">
      <span>Unsaved changes</span>
      <button class="btn" id="discard">Discard</button>
      <button class="btn primary" id="save">Save</button>
    </div>`;
  wire();
}

function summary(r) {
  const bits = [pointLabel(r.point)];
  if (r.difficulty?.length) bits.push(r.difficulty.map((d) => DIFFICULTIES.find((x) => x.id === d)?.label || d).join("/"));
  if (r.levels) bits.push(`levels ${r.levels}`);
  if (Number(r.everyMoves) > 0) bits.push(`every ${r.everyMoves} moves`);
  if (r.from || r.to) bits.push("dated");
  if (Number(r.probability ?? 1) < 1) bits.push(`${Math.round(Number(r.probability) * 100)}%`);
  if (Number(r.cooldownMinutes) > 0) bits.push(`cooldown ${r.cooldownMinutes}m`);
  bits.push(AD_TYPES[r.ad]?.label || r.ad);
  return bits.join(" · ");
}

function ruleCard(r, i) {
  const isOpen = open.has(r.id);
  const pt = r.point && r.point !== "any" ? AD_POINTS.find((p) => p.id === r.point) : null;
  const q = (name) => !pt || pt.qualifiers.includes(name);
  const levelsBad = r.levels && !parseLevels(r.levels);
  return `
    <article class="rule card ${r.enabled ? "" : "disabled"} ${isOpen ? "open" : ""}" data-id="${r.id}">
      <div class="rule-head">
        <span class="rule-num">${i + 1}</span>
        <button class="rule-title" data-act="toggle">
          <strong>${esc(r.name || "Untitled rule")}</strong>
          <span class="muted small rule-summary">${esc(summary(r))}</span>
        </button>
        <label class="toggle mini" title="Enabled">
          <input type="checkbox" data-f="enabled" ${r.enabled ? "checked" : ""}><span class="switch"></span>
        </label>
      </div>
      ${isOpen ? `
      <div class="rule-body">
        <label class="field"><span>Name</span><input type="text" data-f="name" value="${esc(r.name)}"></label>

        <h3>When</h3>
        <label class="field"><span>Ad point</span>
          <select data-f="point" data-rerender>
            <option value="any" ${!pt ? "selected" : ""}>Any point</option>
            ${AD_POINTS.map((p) => `<option value="${p.id}" ${r.point === p.id ? "selected" : ""}>${p.label}</option>`).join("")}
          </select>
        </label>
        <div class="row2">
          <label class="field"><span>From <i class="muted">(empty = any)</i></span><input type="datetime-local" data-f="from" value="${esc(r.from)}"></label>
          <label class="field"><span>Until <i class="muted">(empty = any)</i></span><input type="datetime-local" data-f="to" value="${esc(r.to)}"></label>
        </div>
        <div class="row2">
          <label class="field"><span>Chance <b class="prob-out">${Math.round(Number(r.probability ?? 1) * 100)}%</b></span>
            <input type="range" min="0" max="1" step="0.01" data-f="probability" value="${esc(r.probability ?? 1)}">
          </label>
          <label class="field"><span>Cooldown, minutes <i class="muted">(0 = none)</i></span><input type="number" min="0" step="1" data-f="cooldownMinutes" value="${esc(r.cooldownMinutes || 0)}"></label>
        </div>
        ${q("difficulty") ? `
        <div class="field"><span>Difficulty <i class="muted">(none selected = any)</i></span>
          <div class="chips">${DIFFICULTIES.map((d) => `<label class="chip"><input type="checkbox" data-diff="${d.id}" ${r.difficulty?.includes(d.id) ? "checked" : ""}><span>${d.label}</span></label>`).join("")}</div>
        </div>` : ""}
        ${q("levels") ? `
        <label class="field"><span>Levels <i class="muted">(puzzle numbers like 1-10, 15; empty = any)</i></span>
          <input type="text" inputmode="numeric" data-f="levels" placeholder="any" value="${esc(r.levels)}" class="${levelsBad ? "bad" : ""}">
        </label>` : ""}
        ${q("everyMoves") ? `
        <label class="field"><span>Every N moves <i class="muted">(0 = every move)</i></span><input type="number" min="0" step="1" data-f="everyMoves" value="${esc(r.everyMoves || 0)}"></label>` : ""}
        ${!pt ? `<p class="muted small">Level criteria only match at points that have a level (not "App opened").</p>` : ""}

        <h3>Show</h3>
        <label class="field"><span>Ad</span>
          <select data-f="ad" data-rerender>
            ${Object.entries(AD_TYPES).map(([id, t]) => `<option value="${id}" ${r.ad === id ? "selected" : ""}>${t.label}</option>`).join("")}
          </select>
        </label>
        ${allSettingsFor(r.ad).map((s) => settingField(r, s)).join("")}

        <div class="rule-actions">
          <button class="btn" data-act="preview">▶ Preview</button>
          <button class="btn" data-act="up" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
          <button class="btn" data-act="down" ${i === config.rules.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
          <button class="btn" data-act="dup">Duplicate</button>
          <button class="btn danger" data-act="delete">Delete</button>
        </div>
      </div>` : ""}
    </article>`;
}

function settingField(r, s) {
  const v = r.settings?.[s.key];
  const val = v === undefined ? "" : v;
  const ph = s.default !== undefined && s.default !== "" ? `default: ${s.default}` : "";
  if (s.type === "image") {
    return `
      <div class="field"><span>${esc(s.label)}</span>
        <div class="image-field" data-img="${s.key}">
          ${val ? `<img src="${esc(val)}" alt="">` : `<div class="img-empty muted small">No image</div>`}
          <div class="image-btns">
            <label class="btn">Upload from gallery<input type="file" accept="image/*" data-upload="${s.key}" hidden></label>
            <button class="btn" data-pick="${s.key}">Choose uploaded</button>
            ${val ? `<button class="btn danger" data-clear-img="${s.key}">Remove</button>` : ""}
          </div>
        </div>
      </div>`;
  }
  if (s.type === "textarea") {
    return `<label class="field"><span>${esc(s.label)}</span><textarea rows="3" data-s="${s.key}" placeholder="${esc(ph)}">${esc(val)}</textarea></label>`;
  }
  const type = s.type === "number" ? "number" : s.type === "url" ? "url" : "text";
  const extra = s.type === "number" ? `min="${s.min ?? ""}" max="${s.max ?? ""}" step="1"` : "";
  return `<label class="field"><span>${esc(s.label)}</span><input type="${type}" ${extra} data-s="${s.key}" placeholder="${esc(ph)}" value="${esc(val)}"></label>`;
}

// ---------- Simulator ----------
let sim = { point: "enter-level", level: "easy", number: 1, moves: 1, ignore: true };
function simulatorHtml() {
  const pt = AD_POINTS.find((p) => p.id === sim.point);
  const ctx = {
    now: Date.now(), random: Math.random, lastShown: {}, ignoreChance: sim.ignore, ignoreCooldown: sim.ignore,
    ...(pt.qualifiers.includes("difficulty") ? { level: sim.level, number: Number(sim.number) || 0 } : {}),
    ...(pt.qualifiers.includes("everyMoves") ? { moves: Number(sim.moves) || 0 } : {}),
  };
  const winner = pickRule(config, sim.point, ctx);
  const rows = config.rules.map((r, i) => {
    const why = checkRule(r, sim.point, ctx);
    const isWin = winner && winner.id === r.id;
    return `<li class="${isWin ? "win" : why ? "" : "match"}">${i + 1}. ${esc(r.name || "Untitled")} — ${isWin ? "<b>shows</b>" : why ? esc(why) : "would match, but an earlier rule wins"}</li>`;
  }).join("");
  return `
    <h2>Try it</h2>
    <p class="muted small">Which rule would fire right now, for this situation?</p>
    <div class="sim-grid">
      <label class="field"><span>Ad point</span><select data-sim="point">${AD_POINTS.map((p) => `<option value="${p.id}" ${p.id === sim.point ? "selected" : ""}>${p.label}</option>`).join("")}</select></label>
      ${pt.qualifiers.includes("difficulty") ? `
      <label class="field"><span>Difficulty</span><select data-sim="level">${DIFFICULTIES.map((d) => `<option value="${d.id}" ${d.id === sim.level ? "selected" : ""}>${d.label}</option>`).join("")}</select></label>
      <label class="field"><span>Puzzle #</span><input type="number" min="1" data-sim="number" value="${esc(sim.number)}"></label>` : ""}
      ${pt.qualifiers.includes("everyMoves") ? `<label class="field"><span>Move count</span><input type="number" min="1" data-sim="moves" value="${esc(sim.moves)}"></label>` : ""}
    </div>
    <label class="checkline"><input type="checkbox" data-sim="ignore" ${sim.ignore ? "checked" : ""}> Ignore chance and cooldowns</label>
    <div class="sim-result ${winner ? "yes" : ""}">${winner ? `Shows <b>${esc(AD_TYPES[winner.ad]?.label)}</b> from rule ${config.rules.indexOf(winner) + 1}, “${esc(winner.name)}”` : "No ad would show."}</div>
    ${rows ? `<ol class="sim-list">${rows}</ol>` : ""}`;
}
function refreshSim() { document.getElementById("sim").innerHTML = simulatorHtml(); }

// ---------- Events ----------
function ruleOf(el) {
  const card = el.closest(".rule");
  return card ? config.rules.find((r) => r.id === card.dataset.id) : null;
}
function changed({ rerender = false, card = null } = {}) {
  if (rerender) { render(); return; }
  if (card) {
    const r = config.rules.find((x) => x.id === card.dataset.id);
    card.querySelector(".rule-summary").textContent = summary(r);
    card.querySelector(".rule-title strong").textContent = r.name || "Untitled rule";
    card.classList.toggle("disabled", !r.enabled);
  }
  document.getElementById("savebar").classList.toggle("show", dirty());
  refreshSim();
}

function wire() {
  document.getElementById("logout")?.addEventListener("click", () => {
    localStorage.removeItem(TOKEN_KEY); token = ""; start();
  });
  document.getElementById("add-rule").onclick = () => {
    const r = newRule(newId());
    r.name = `Rule ${config.rules.length + 1}`;
    config.rules.push(r);
    open.add(r.id);
    render();
    document.querySelector(`.rule[data-id="${r.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  document.getElementById("save").onclick = save;
  document.getElementById("discard").onclick = () => {
    if (confirm("Discard all unsaved changes?")) { config = clone(saved); render(); }
  };

}

function onInput(e) {
  const el = e.target;
  if (el.dataset.global) {
    config[el.dataset.global] = Math.max(0, Number(el.value) || 0);
    return changed();
  }
  if (el.dataset.sim) return; // handled on change
  const r = ruleOf(el);
  if (!r) return;
  const card = el.closest(".rule");
  if (el.dataset.f && !("rerender" in el.dataset)) {
    const f = el.dataset.f;
    if (f === "enabled") r.enabled = el.checked;
    else if (f === "probability") {
      r.probability = Number(el.value);
      card.querySelector(".prob-out").textContent = `${Math.round(r.probability * 100)}%`;
    } else if (f === "cooldownMinutes" || f === "everyMoves") r[f] = Math.max(0, Number(el.value) || 0);
    else if (f === "levels") { r.levels = el.value.trim(); el.classList.toggle("bad", !!r.levels && !parseLevels(r.levels)); }
    else r[f] = el.value;
    return changed({ card });
  }
  if (el.dataset.s) {
    const s = allSettingsFor(r.ad).find((x) => x.key === el.dataset.s);
    if (el.value === "") delete r.settings[s.key];
    else r.settings[s.key] = s.type === "number" ? Number(el.value) : el.value;
    return changed({ card });
  }
  if (el.dataset.diff) {
    const set = new Set(r.difficulty || []);
    el.checked ? set.add(el.dataset.diff) : set.delete(el.dataset.diff);
    r.difficulty = DIFFICULTIES.map((d) => d.id).filter((d) => set.has(d));
    return changed({ card });
  }
}

function onChange(e) {
  const el = e.target;
  if (el.dataset.sim) {
    sim[el.dataset.sim] = el.type === "checkbox" ? el.checked : el.value;
    return refreshSim();
  }
  const r = ruleOf(el);
  if (!r) return;
  if ("rerender" in el.dataset) {
    const f = el.dataset.f;
    if (f === "ad" && r.ad !== el.value) {
      // Keep common settings, drop ones that belonged to the old ad type.
      const keep = new Set(COMMON_SETTINGS.map((s) => s.key));
      r.settings = Object.fromEntries(Object.entries(r.settings).filter(([k]) => keep.has(k)));
    }
    r[f] = el.value;
    return changed({ rerender: true });
  }
  if (el.dataset.upload && el.files?.[0]) upload(r, el.dataset.upload, el.files[0]);
}

async function onClick(e) {
  const el = e.target.closest("[data-act], [data-pick], [data-clear-img]");
  if (!el) return;
  const r = ruleOf(el);
  if (!r) return;
  const i = config.rules.indexOf(r);
  if (el.dataset.clearImg) { delete r.settings[el.dataset.clearImg]; return changed({ rerender: true }); }
  if (el.dataset.pick) return pickImage(r, el.dataset.pick);
  switch (el.dataset.act) {
    case "toggle": open.has(r.id) ? open.delete(r.id) : open.add(r.id); return render();
    case "preview": return showAd(r.ad, r.settings);
    case "up": if (i > 0) [config.rules[i - 1], config.rules[i]] = [config.rules[i], config.rules[i - 1]]; return changed({ rerender: true });
    case "down": if (i < config.rules.length - 1) [config.rules[i + 1], config.rules[i]] = [config.rules[i], config.rules[i + 1]]; return changed({ rerender: true });
    case "dup": {
      const copy = { ...clone(r), id: newId(), name: `${r.name} (copy)` };
      config.rules.splice(i + 1, 0, copy);
      open.add(copy.id);
      return changed({ rerender: true });
    }
    case "delete":
      if (confirm(`Delete “${r.name}”?`)) { config.rules.splice(i, 1); open.delete(r.id); changed({ rerender: true }); }
      return;
  }
}

async function save() {
  if (busy) return;
  busy = true;
  const btn = document.getElementById("save");
  btn.disabled = true;
  btn.textContent = "Saving…";
  try {
    const result = await api("/api/admin/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
    saved = normalize(result);
    config = clone(saved);
    render();
    toast("Saved. Players get it the next time they open the app.", "ok");
  } catch (e) {
    toast(e.details ? `${e.message} ${e.details.join("; ")}` : e.message, "bad");
    btn.disabled = false;
    btn.textContent = "Save";
  } finally {
    busy = false;
  }
}

// ---------- Images ----------
// Shrinks big photos before upload: max 1600px on the long side.
async function prepareImage(file) {
  if (file.type === "image/gif") return file; // keep animations
  const MAX = 1600;
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { return file; }
  const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const toBlob = (type) => new Promise((res) => canvas.toBlob(res, type, 0.85));
  let blob = await toBlob("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg");
  return blob && blob.size < file.size ? blob : file;
}

async function upload(rule, key, file) {
  const status = document.querySelector(`.rule[data-id="${rule.id}"] [data-img="${key}"]`);
  status?.classList.add("uploading");
  try {
    const body = await prepareImage(file);
    const res = await api("/api/admin/media", { method: "POST", headers: { "Content-Type": body.type || file.type }, body });
    rule.settings[key] = res.url;
    changed({ rerender: true });
    toast("Image uploaded. Remember to save.", "ok");
  } catch (e) {
    status?.classList.remove("uploading");
    toast(e.message, "bad");
  }
}

async function pickImage(rule, key) {
  let items;
  try { items = (await api("/api/admin/media")).items; } catch (e) { return toast(e.message, "bad"); }
  const dlg = document.createElement("div");
  dlg.className = "overlay";
  dlg.innerHTML = `
    <div class="sheet picker">
      <h2>Uploaded images</h2>
      ${items.length ? `<div class="media-grid">${items.map((m) => `
        <div class="media-item" data-url="${esc(m.url)}" data-key="${esc(m.key)}">
          <img src="${esc(m.url)}" alt="" loading="lazy">
          <button class="media-del" aria-label="Delete image">✕</button>
        </div>`).join("")}</div>` : `<p class="muted">Nothing uploaded yet.</p>`}
      <button class="btn wide" id="picker-close">Cancel</button>
    </div>`;
  document.body.appendChild(dlg);
  requestAnimationFrame(() => dlg.classList.add("show"));
  const close = () => { dlg.classList.remove("show"); setTimeout(() => dlg.remove(), 200); };
  dlg.addEventListener("click", async (e) => {
    if (e.target === dlg || e.target.id === "picker-close") return close();
    const item = e.target.closest(".media-item");
    if (!item) return;
    if (e.target.closest(".media-del")) {
      const used = config.rules.some((r) => Object.values(r.settings || {}).includes(item.dataset.url));
      if (!confirm(used ? "A rule uses this image. Delete it anyway?" : "Delete this image?")) return;
      try { await api(`/api/admin/media/${item.dataset.key}`, { method: "DELETE" }); item.remove(); }
      catch (err) { toast(err.message, "bad"); }
      return;
    }
    rule.settings[key] = item.dataset.url;
    close();
    changed({ rerender: true });
  });
}

root.addEventListener("input", onInput);
root.addEventListener("change", onChange);
root.addEventListener("click", onClick);
window.addEventListener("beforeunload", (e) => { if (config && dirty()) e.preventDefault(); });
start();
