// Co-op relay: a stateless message router between one host and its guests.
//
// Each session key gets its own room (a Durable Object in production). The
// room stores nothing: the only "state" is the set of open WebSockets, each
// labelled with a small attachment ({ role, id, key }). When the host's socket
// closes, guests are told the host is away; nothing is left behind.
//
// The session key is derived from a secret only the host knows:
//   key = first 22 chars of base64url(SHA-256(secret))
// so the room can check that someone registering as host holds the secret
// without ever having to remember it. The shared link carries only the key.
//
// Protocol (JSON text frames; "ping" gets "pong"):
//   host  -> room  {t:"auth", secret}           first message, required
//   room  -> host  {t:"ready", guests:[id]}
//   room  -> host  {t:"join", id} / {t:"leave", id}
//   room  -> host  {t:"data", from:id, data}    a guest's message
//   host  -> room  {t:"to", to:id|"*", data}    to one guest or all
//   host  -> room  {t:"end"}                    stop sharing: closes everyone
//   room  -> guest {t:"hello", id, host:bool}
//   room  -> guest {t:"host", present:bool}
//   room  -> guest {t:"data", data}             from the host
//   guest -> room  {t:"data", data}             routed to the host
// The room never looks inside `data`.

import { KEY_RE, SECRET_RE, b64url, keyForSecret, newSecret } from "../src/coop-keys.js";
export { KEY_RE, SECRET_RE, keyForSecret, newSecret };

export const CLOSE = { ENDED: 4000, REPLACED: 4001, AUTH: 4003, FULL: 4009, TOO_BIG: 4010, TOO_FAST: 4029, BAD: 4400 };

const MAX_GUESTS = 8;
const MAX_GUEST_MSG = 16 * 1024;
const MAX_HOST_MSG = 512 * 1024;
const RATE_WINDOW_MS = 10_000;
const RATE_LIMIT = { guest: 60, host: 300, pending: 5 };

const randomId = () => b64url(crypto.getRandomValues(new Uint8Array(6)));

function safeSend(ws, obj) {
  try { ws.send(typeof obj === "string" ? obj : JSON.stringify(obj)); } catch { /* already closed */ }
}
function safeClose(ws, code, reason) {
  try { ws.close(code, reason); } catch { /* already closed */ }
}

// `state` provides acceptWebSocket(ws) and getWebSockets(); sockets provide
// send, close, serializeAttachment and deserializeAttachment. That is the
// Durable Object API, and the dev server implements the same shape.
export class RoomCore {
  constructor(state) {
    this.state = state;
    this.rates = new Map(); // in memory only; resets if the room hibernates, which is fine
  }

  sockets(except) {
    return this.state.getWebSockets().filter((ws) => ws !== except && ws.deserializeAttachment());
  }
  host(except) { return this.sockets(except).find((ws) => ws.deserializeAttachment().role === "host"); }
  guests(except) { return this.sockets(except).filter((ws) => ws.deserializeAttachment().role === "guest"); }

  // Returns an error code to close with, or null if the socket was accepted.
  accept(ws, role, key) {
    if (role === "guest" && this.guests().length >= MAX_GUESTS) return CLOSE.FULL;
    const id = role === "guest" ? randomId() : "host";
    this.state.acceptWebSocket(ws);
    ws.serializeAttachment({ role: role === "host" ? "pending" : "guest", id, key });
    if (role === "guest") {
      safeSend(ws, { t: "hello", id, host: !!this.host() });
      const h = this.host();
      if (h) safeSend(h, { t: "join", id });
    }
    return null;
  }

  limited(ws, att) {
    const now = Date.now();
    let r = this.rates.get(ws);
    if (!r || now - r.start > RATE_WINDOW_MS) { r = { start: now, n: 0 }; this.rates.set(ws, r); }
    r.n++;
    return r.n > RATE_LIMIT[att.role];
  }

  async message(ws, raw) {
    const att = ws.deserializeAttachment();
    if (!att) return;
    if (raw === "ping") return safeSend(ws, "pong");
    if (typeof raw !== "string") return safeClose(ws, CLOSE.BAD, "text only");
    if (raw.length > (att.role === "host" ? MAX_HOST_MSG : MAX_GUEST_MSG)) return safeClose(ws, CLOSE.TOO_BIG, "message too big");
    if (this.limited(ws, att)) return safeClose(ws, CLOSE.TOO_FAST, "too many messages");
    let msg;
    try { msg = JSON.parse(raw); } catch { return safeClose(ws, CLOSE.BAD, "bad json"); }
    if (!msg || typeof msg !== "object") return safeClose(ws, CLOSE.BAD, "bad message");

    if (att.role === "pending") {
      if (msg.t !== "auth" || typeof msg.secret !== "string" || !SECRET_RE.test(msg.secret)) return safeClose(ws, CLOSE.AUTH, "auth required");
      if ((await keyForSecret(msg.secret)) !== att.key) return safeClose(ws, CLOSE.AUTH, "wrong secret");
      // The rightful host reconnecting replaces any older host socket.
      const old = this.host(ws);
      if (old) { old.serializeAttachment(null); safeClose(old, CLOSE.REPLACED, "replaced"); }
      ws.serializeAttachment({ ...att, role: "host" });
      safeSend(ws, { t: "ready", guests: this.guests().map((g) => g.deserializeAttachment().id) });
      for (const g of this.guests()) safeSend(g, { t: "host", present: true });
      return;
    }

    if (att.role === "host") {
      if (msg.t === "to") {
        const targets = msg.to === "*" ? this.guests() : this.guests().filter((g) => g.deserializeAttachment().id === msg.to);
        const out = JSON.stringify({ t: "data", data: msg.data });
        for (const g of targets) safeSend(g, out);
      } else if (msg.t === "end") {
        for (const g of this.guests()) { g.serializeAttachment(null); safeClose(g, CLOSE.ENDED, "host stopped sharing"); }
        ws.serializeAttachment(null);
        safeClose(ws, 1000, "ended");
      }
      return;
    }

    // guest
    if (msg.t === "data") {
      const h = this.host();
      if (h) safeSend(h, { t: "data", from: att.id, data: msg.data });
      else safeSend(ws, { t: "host", present: false });
    }
  }

  close(ws) {
    const att = ws.deserializeAttachment();
    this.rates.delete(ws);
    if (!att) return;
    ws.serializeAttachment(null);
    if (att.role === "host") {
      for (const g of this.guests(ws)) safeSend(g, { t: "host", present: false });
    } else if (att.role === "guest") {
      const h = this.host(ws);
      if (h) safeSend(h, { t: "leave", id: att.id });
    }
  }
}

// Durable Object wrapper. A plain class works with the hibernation API, so
// this file needs no Cloudflare-only imports and runs in Node for tests.
export class CoopRoom {
  constructor(state) {
    this.state = state;
    this.core = new RoomCore(state);
    if (typeof WebSocketRequestResponsePair !== "undefined") {
      state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const key = url.pathname.split("/").pop();
    const role = url.searchParams.get("role");
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    if (!KEY_RE.test(key) || (role !== "host" && role !== "guest")) return new Response("Bad request", { status: 400 });
    const [client, server] = Object.values(new WebSocketPair());
    const err = this.core.accept(server, role, key);
    if (err) {
      server.accept();
      server.close(err, "rejected");
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) { await this.core.message(ws, message); }
  async webSocketClose(ws, code, reason) {
    this.core.close(ws);
    safeClose(ws, code === 1005 || code === 1006 ? 1000 : code, reason);
  }
  async webSocketError(ws) { this.core.close(ws); }
}
