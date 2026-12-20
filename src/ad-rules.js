// Rule evaluation: pure functions, no DOM or storage. Shared by app and admin.
//
// Rules are checked in order and the first one whose criteria all match wins.
// Every criterion left empty means "any".

import { AD_TYPES } from "./ad-registry.js";

// "1-10, 15, 20-22" -> matches puzzle numbers. Empty string matches everything.
export function parseLevels(text) {
  const parts = String(text || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ranges = [];
  for (const p of parts) {
    const m = p.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) return null; // invalid
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    ranges.push([Math.min(a, b), Math.max(a, b)]);
  }
  return ranges;
}
export const levelsMatch = (ranges, n) => ranges.some(([a, b]) => n >= a && n <= b);

// "2026-12-24T18:00" is read in the player's local time zone.
export function parseLocal(s) {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d) ? null : d.getTime();
}

const has = (v) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);

// Returns null if the rule matches, or the reason it doesn't (for the admin simulator).
// ctx: { now, level, number, moves, lastShown: {ruleId: ms}, random, ignoreChance, ignoreCooldown }
export function checkRule(rule, point, ctx) {
  if (!rule.enabled) return "disabled";
  if (!AD_TYPES[rule.ad]) return `unknown ad "${rule.ad}"`;
  if (has(rule.point) && rule.point !== "any" && rule.point !== point) return "different ad point";

  const from = parseLocal(rule.from), to = parseLocal(rule.to);
  if (from !== null && ctx.now < from) return "before start date";
  if (to !== null && ctx.now > to) return "after end date";

  if (has(rule.difficulty)) {
    if (!ctx.level) return "no level here (difficulty set)";
    if (!rule.difficulty.includes(ctx.level)) return "different difficulty";
  }
  if (has(rule.levels)) {
    const ranges = parseLevels(rule.levels);
    if (!ranges) return "invalid level list";
    if (!ctx.number) return "no level here (levels set)";
    if (!levelsMatch(ranges, ctx.number)) return "level not in list";
  }
  if (Number(rule.everyMoves) > 0) {
    if (!ctx.moves) return "no moves here (every N moves set)";
    if (ctx.moves % Number(rule.everyMoves) !== 0) return "not on an Nth move";
  }
  if (!ctx.ignoreCooldown && Number(rule.cooldownMinutes) > 0) {
    const last = ctx.lastShown?.[rule.id];
    if (last && ctx.now - last < Number(rule.cooldownMinutes) * 60000) return "cooling down";
  }
  // Chance is checked last so it only rolls when everything else matched.
  const p = has(rule.probability) ? Number(rule.probability) : 1;
  if (!ctx.ignoreChance && !(ctx.random() < p)) return "chance roll failed";
  return null;
}

// First matching rule, or null. Also applies the global cooldown.
export function pickRule(config, point, ctx) {
  const g = Number(config?.globalCooldownMinutes) || 0;
  if (!ctx.ignoreCooldown && g > 0 && ctx.lastAny && ctx.now - ctx.lastAny < g * 60000) return null;
  for (const rule of config?.rules || []) {
    if (checkRule(rule, point, ctx) === null) return rule;
  }
  return null;
}

// Basic shape check used by the server before saving. Returns a list of problems.
export function validateConfig(config) {
  const errors = [];
  if (!config || typeof config !== "object" || Array.isArray(config)) return ["config must be an object"];
  if (!Array.isArray(config.rules)) errors.push("rules must be a list");
  const ids = new Set();
  (config.rules || []).forEach((r, i) => {
    const at = `rule ${i + 1}`;
    if (!r || typeof r !== "object") { errors.push(`${at}: not an object`); return; }
    if (!r.id || typeof r.id !== "string") errors.push(`${at}: missing id`);
    else if (ids.has(r.id)) errors.push(`${at}: duplicate id`);
    ids.add(r.id);
    if (!AD_TYPES[r.ad]) errors.push(`${at}: unknown ad "${r.ad}"`);
    const p = Number(r.probability ?? 1);
    if (!(p >= 0 && p <= 1)) errors.push(`${at}: probability must be between 0 and 1`);
    if (has(r.levels) && !parseLevels(r.levels)) errors.push(`${at}: levels must look like "1-10, 15"`);
    if (has(r.from) && parseLocal(r.from) === null) errors.push(`${at}: bad start date`);
    if (has(r.to) && parseLocal(r.to) === null) errors.push(`${at}: bad end date`);
  });
  return errors;
}
