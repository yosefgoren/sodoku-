// Tiny helper for ad pages.
//   import { settings, closeAd, store } from "../ad-kit.js";
// settings: this ad's settings from the admin rule, with defaults filled in.
// closeAd(): asks the game to close the ad (e.g. after "You win!").
// store: per-ad localStorage helpers, for things like high scores.

export const settings = (() => {
  try { return JSON.parse(decodeURIComponent(location.hash.slice(1)) || "{}"); } catch { return {}; }
})();

export function closeAd() {
  if (window.parent !== window) window.parent.postMessage({ kind: "sodoku-ad-close" }, location.origin);
}

const adId = location.pathname.split("/").filter(Boolean).slice(-2, -1)[0] || "ad";
export const store = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(`sodoku:v1:ad:${adId}:${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`sodoku:v1:ad:${adId}:${key}`, JSON.stringify(value)); } catch {}
  },
};

export const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
