// Co-op client side: hosting sessions and a self-reconnecting relay connection.
//
// The host keeps a secret per shared puzzle (in localStorage); the session key
// is derived from it and is the only thing in the shared link. See
// server/coop.js for the relay protocol.

import { keyForSecret, newSecret } from "./coop-keys.js";

const PREFIX = "sodoku:v1:coop:";

export async function createSession(puzzleId) {
  const secret = newSecret();
  const session = { secret, key: await keyForSecret(secret) };
  try { localStorage.setItem(PREFIX + puzzleId, JSON.stringify(session)); } catch {}
  return session;
}
export function loadSession(puzzleId) {
  try { return JSON.parse(localStorage.getItem(PREFIX + puzzleId)); } catch { return null; }
}
export function forgetSession(puzzleId) {
  try { localStorage.removeItem(PREFIX + puzzleId); } catch {}
}

export const shareLink = (key) => `${location.origin}/#/coop/${key}`;
const wsUrl = (key, role) => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/coop/${key}?role=${role}`;

// Close codes that mean "don't reconnect".
export const FINAL = { 4000: "ended", 4001: "replaced", 4003: "auth", 4009: "full" };

// A WebSocket to the relay that reconnects with backoff until closed on purpose
// or told something final. onOpen runs on every (re)connection.
export class Link {
  constructor(key, role, { onOpen, onMessage, onDown, onFinal } = {}) {
    Object.assign(this, { key, role, onOpen, onMessage, onDown, onFinal });
    this.stopped = false;
    this.attempt = 0;
    this.connect();
  }

  connect() {
    if (this.stopped) return;
    const ws = (this.ws = new WebSocket(wsUrl(this.key, this.role)));
    ws.onopen = () => {
      this.attempt = 0;
      clearInterval(this.ping);
      this.ping = setInterval(() => this.raw("ping"), 25000);
      this.onOpen?.();
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      this.onMessage?.(m);
    };
    ws.onclose = (e) => {
      clearInterval(this.ping);
      if (this.ws !== ws || this.stopped) return;
      if (FINAL[e.code]) { this.stopped = true; this.onFinal?.(FINAL[e.code]); return; }
      this.onDown?.();
      const delay = [1000, 2000, 4000, 8000, 15000][Math.min(this.attempt++, 4)];
      this.retry = setTimeout(() => this.connect(), delay);
    };
  }

  raw(text) {
    if (this.ws?.readyState === 1) { this.ws.send(text); return true; }
    return false;
  }
  send(obj) { return this.raw(JSON.stringify(obj)); }

  close() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.ping);
    try { this.ws?.close(1000, "bye"); } catch {}
  }
}

// Colors for other players' selected cells.
const PRESENCE = ["#f59f00", "#12b886", "#e64980", "#4c6ef5", "#fd7e14", "#7950f2", "#15aabf", "#82c91e", "#fa5252"];
export function presenceColor(id) {
  if (id === "host") return PRESENCE[0];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PRESENCE[1 + (h % (PRESENCE.length - 1))];
}

// Checks an action coming from a guest before the host applies it.
export function validAction(a) {
  if (!a || typeof a !== "object") return false;
  const cellOk = Number.isInteger(a.cell) && a.cell >= 0 && a.cell < 81;
  const digitOk = Number.isInteger(a.digit) && a.digit >= 1 && a.digit <= 9;
  switch (a.type) {
    case "place": case "guess": case "note": return cellOk && digitOk;
    case "erase": return cellOk;
    case "undo": return true;
    case "link": {
      const side = (x) => x && Number.isInteger(x.cell) && x.cell >= 0 && x.cell < 81 && Number.isInteger(x.digit) && x.digit >= 1 && x.digit <= 9;
      return side(a.a) && side(a.b);
    }
    default: return false;
  }
}
