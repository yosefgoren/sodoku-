import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRule, pickRule, parseLevels, validateConfig } from "../src/ad-rules.js";
import { newRule, resolveSettings } from "../src/ad-registry.js";

const NOW = new Date("2026-12-24T12:00").getTime();
const ctx = (extra = {}) => ({ now: NOW, random: () => 0.5, lastShown: {}, ...extra });
const rule = (over = {}) => ({ ...newRule(over.id || "r1"), ...over });

test("a new rule matches everywhere (all criteria default to any)", () => {
  for (const p of ["app-open", "enter-level", "puzzle-solved", "moves"]) {
    assert.equal(checkRule(rule(), p, ctx({ level: "easy", number: 3, moves: 7 })), null);
  }
  assert.equal(checkRule(rule(), "app-open", ctx()), null);
});

test("ad point", () => {
  assert.equal(checkRule(rule({ point: "enter-level" }), "enter-level", ctx({ level: "easy", number: 1 })), null);
  assert.equal(checkRule(rule({ point: "enter-level" }), "app-open", ctx()), "different ad point");
});

test("date range in local time", () => {
  assert.equal(checkRule(rule({ from: "2026-12-24T11:00", to: "2026-12-24T13:00" }), "app-open", ctx()), null);
  assert.equal(checkRule(rule({ from: "2026-12-24T12:01" }), "app-open", ctx()), "before start date");
  assert.equal(checkRule(rule({ to: "2026-12-24T11:59" }), "app-open", ctx()), "after end date");
});

test("probability", () => {
  assert.equal(checkRule(rule({ probability: 0.6 }), "app-open", ctx({ random: () => 0.59 })), null);
  assert.equal(checkRule(rule({ probability: 0.6 }), "app-open", ctx({ random: () => 0.6 })), "chance roll failed");
  assert.equal(checkRule(rule({ probability: 0 }), "app-open", ctx({ random: () => 0 })), "chance roll failed");
  assert.equal(checkRule(rule({ probability: 1 }), "app-open", ctx({ random: () => 0.9999 })), null);
});

test("difficulty and levels need a level context", () => {
  const r = rule({ difficulty: ["expert"], levels: "1-5, 9" });
  assert.equal(checkRule(r, "enter-level", ctx({ level: "expert", number: 9 })), null);
  assert.equal(checkRule(r, "enter-level", ctx({ level: "expert", number: 6 })), "level not in list");
  assert.equal(checkRule(r, "enter-level", ctx({ level: "easy", number: 2 })), "different difficulty");
  assert.match(checkRule(r, "app-open", ctx()), /no level here/);
});

test("every N moves", () => {
  const r = rule({ everyMoves: 5 });
  assert.equal(checkRule(r, "moves", ctx({ moves: 10 })), null);
  assert.equal(checkRule(r, "moves", ctx({ moves: 11 })), "not on an Nth move");
});

test("rule cooldown and global cooldown", () => {
  const r = rule({ cooldownMinutes: 10 });
  assert.equal(checkRule(r, "app-open", ctx({ lastShown: { r1: NOW - 9 * 60000 } })), "cooling down");
  assert.equal(checkRule(r, "app-open", ctx({ lastShown: { r1: NOW - 11 * 60000 } })), null);
  const cfg = { globalCooldownMinutes: 5, rules: [rule()] };
  assert.equal(pickRule(cfg, "app-open", ctx({ lastAny: NOW - 60000 })), null);
  assert.equal(pickRule(cfg, "app-open", ctx({ lastAny: NOW - 6 * 60000 })).id, "r1");
});

test("first match wins, failed chance falls through to the next rule", () => {
  const cfg = { rules: [rule({ id: "a", probability: 0.1 }), rule({ id: "b" }), rule({ id: "c" })] };
  assert.equal(pickRule(cfg, "app-open", ctx({ random: () => 0.5 })).id, "b");
  assert.equal(pickRule(cfg, "app-open", ctx({ random: () => 0.05 })).id, "a");
  assert.equal(pickRule({ rules: [rule({ enabled: false })] }, "app-open", ctx()), null);
});

test("levels parsing and validation", () => {
  assert.deepEqual(parseLevels("3, 10-8"), [[3, 3], [8, 10]]);
  assert.equal(parseLevels("1-x"), null);
  assert.deepEqual(validateConfig({ rules: [rule()] }), []);
  assert.ok(validateConfig({ rules: [rule({ probability: 2 })] }).length);
  assert.ok(validateConfig({ rules: [rule(), rule()] }).some((e) => e.includes("duplicate")));
});

test("settings fall back to defaults", () => {
  const s = resolveSettings("cinnabon-clicker", { headline: "" });
  assert.equal(s.headline, "Click. Bake. Repeat.");
  assert.equal(s.skipAfter, 3);
});
