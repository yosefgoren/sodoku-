// Shows one ad full screen in an iframe, with an "Ad" label and a close
// button that unlocks after a countdown. Used by the app and the admin preview.
// Ad pages get their settings in the URL hash and can close themselves by
// posting { kind: "sodoku-ad-close" } to the parent (see ads/ad-kit.js).

import { AD_TYPES, resolveSettings } from "./ad-registry.js";

const REMOVE_ADS_JOKES = [
  "Remove ads – $49.99",
  "Payment declined 💳",
  "Card melted 🫠",
  "Ads are forever",
  "Have you tried Sudoku Premium Ultra? 💎",
  "Remove ads – $49.99",
];

export function showAd(type, settings = {}) {
  const def = AD_TYPES[type];
  if (!def) return Promise.resolve();
  const s = resolveSettings(type, settings);

  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "ad-overlay";
    overlay.innerHTML = `
      <div class="ad-box" role="dialog" aria-label="Advertisement">
        <div class="ad-top">
          <span class="ad-label">Ad</span>
          <span class="ad-name">${def.label}</span>
          <button class="ad-close" disabled aria-label="Close ad"></button>
        </div>
        <iframe class="ad-frame" title="${def.label}"></iframe>
        <button class="ad-remove">${REMOVE_ADS_JOKES[0]}</button>
      </div>`;
    const frame = overlay.querySelector(".ad-frame");
    const closeBtn = overlay.querySelector(".ad-close");
    frame.src = "/" + def.path + "#" + encodeURIComponent(JSON.stringify(s));
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add("show"));

    let left = Math.max(0, Math.round(Number(s.skipAfter) || 0));
    const update = () => {
      closeBtn.disabled = left > 0;
      closeBtn.textContent = left > 0 ? `Skip in ${left}` : "✕";
      closeBtn.classList.toggle("ready", left === 0);
    };
    update();
    const countdown = setInterval(() => {
      if (left > 0) { left--; update(); }
      if (left === 0) clearInterval(countdown);
    }, 1000);

    let joke = 0;
    overlay.querySelector(".ad-remove").onclick = (e) => {
      joke = (joke + 1) % REMOVE_ADS_JOKES.length;
      e.currentTarget.textContent = REMOVE_ADS_JOKES[joke];
      e.currentTarget.classList.remove("nope");
      void e.currentTarget.offsetWidth;
      e.currentTarget.classList.add("nope");
    };

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearInterval(countdown);
      window.removeEventListener("message", onMessage);
      document.removeEventListener("keydown", onKey, true);
      overlay.classList.remove("show");
      setTimeout(() => { overlay.remove(); resolve(); }, 200);
    }
    function onMessage(e) {
      if (e.source === frame.contentWindow && e.data?.kind === "sodoku-ad-close") close();
    }
    function onKey(e) {
      e.stopPropagation(); // the game underneath shouldn't react while an ad is up
      if (e.key === "Escape" && left === 0) close();
    }
    window.addEventListener("message", onMessage);
    document.addEventListener("keydown", onKey, true);
    closeBtn.onclick = () => { if (left === 0) close(); };
  });
}
