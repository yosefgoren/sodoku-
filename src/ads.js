// Loads the ad config and decides, at each ad point, whether to show an ad.
// The config comes from the server; the last copy is kept for offline use.
// When each rule last showed is tracked on this device, for cooldowns.

import { pickRule } from "./ad-rules.js";
import { showAd } from "./ad-overlay.js";

const CONFIG_KEY = "sodoku:v1:ads:config";
const SHOWN_KEY = "sodoku:v1:ads:shown";

let config = null;
let showing = false;
let ready = null;

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export function initAds() {
  if (!ready) {
    ready = (async () => {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 4000);
        const res = await fetch("/api/ads/config", { cache: "no-store", signal: ctl.signal });
        clearTimeout(timer);
        if (res.ok) {
          config = await res.json();
          write(CONFIG_KEY, config);
        }
      } catch { /* offline or no server: use the saved copy */ }
      if (!config) config = read(CONFIG_KEY);
    })();
  }
  return ready;
}

export const adShowing = () => showing;

// ctx for level points: { level: "easy", number: 12, moves: 30 }.
// Resolves to true if an ad was shown (after it is closed).
export async function triggerAd(point, ctx = {}) {
  await initAds();
  if (!config || showing) return false;
  const shown = read(SHOWN_KEY) || { rules: {}, any: 0 };
  const now = Date.now();
  const rule = pickRule(config, point, {
    ...ctx, now, random: Math.random, lastShown: shown.rules, lastAny: shown.any,
  });
  if (!rule) return false;

  shown.rules[rule.id] = now;
  shown.any = now;
  write(SHOWN_KEY, shown);
  showing = true;
  try {
    await showAd(rule.ad, rule.settings);
  } finally {
    showing = false;
  }
  return true;
}
