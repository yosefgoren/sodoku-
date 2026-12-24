#!/usr/bin/env node
// Local dev server: static files plus the API, with an in-memory stand-in for
// Cloudflare KV. Data is lost when it stops.
//
//   node dev/server.mjs [--port 8788] [--token dev]
//
// The admin page logs in with the token (default "dev").

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "../server/handler.js";
import { RoomCore, KEY_RE, CLOSE } from "../server/coop.js";
import { upgrade } from "./ws.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const PORT = Number(opt("port", 8788));
const TOKEN = opt("token", "dev");

// In-memory stand-in for a Cloudflare KV namespace (values, metadata, list).
const kvData = new Map();
const kv = {
  async get(k) { const e = kvData.get(k); return e ? (typeof e.value === "string" ? e.value : new TextDecoder().decode(e.value)) : null; },
  async getWithMetadata(k, opts = {}) {
    const e = kvData.get(k);
    if (!e) return { value: null, metadata: null };
    const value = opts.type === "arrayBuffer" && typeof e.value !== "string" ? e.value.buffer.slice(0) : e.value;
    return { value, metadata: e.metadata ?? null };
  },
  async put(k, v, opts = {}) {
    const value = typeof v === "string" ? v : new Uint8Array(v instanceof ArrayBuffer ? v : v.buffer ?? v);
    kvData.set(k, { value, metadata: opts.metadata });
  },
  async list({ prefix = "" } = {}) {
    const keys = [...kvData].filter(([k]) => k.startsWith(prefix)).map(([name, e]) => ({ name, metadata: e.metadata }));
    return { keys, list_complete: true };
  },
  async delete(k) { kvData.delete(k); },
};
// Like production: KV only (images go into KV too), no R2.
const env = { ADS_KV: kv, ADMIN_TOKEN: TOKEN };

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".webmanifest": "application/manifest+json", ".jpg": "image/jpeg", ".webp": "image/webp",
};

// Co-op relay rooms, one per session key, with the same core as production.
const rooms = new Map();
function room(key) {
  if (!rooms.has(key)) {
    const sockets = new Set();
    const state = {
      acceptWebSocket(ws) { sockets.add(ws); },
      getWebSockets() { return [...sockets].filter((ws) => ws.open); },
    };
    rooms.set(key, { state, core: new RoomCore(state), sockets });
  }
  return rooms.get(key);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) {
      const hasBody = !["GET", "HEAD"].includes(req.method);
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        body: hasBody ? req : undefined,
        duplex: "half",
      });
      const response = await handle(request, env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) { res.writeHead(404).end("Not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
});

server.on("upgrade", (req, socket) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const key = url.pathname.startsWith("/api/coop/") ? url.pathname.slice("/api/coop/".length) : "";
  const role = url.searchParams.get("role");
  if (!KEY_RE.test(key) || (role !== "host" && role !== "guest")) { socket.destroy(); return; }
  upgrade(req, socket, (ws) => {
    const r = room(key);
    const err = r.core.accept(ws, role, key);
    if (err) { ws.close(err, "rejected"); return; }
    ws.onmessage = (text) => r.core.message(ws, text);
    ws.onclose = () => { r.core.close(ws); r.sockets.delete(ws); };
  });
});

server.listen(PORT, () => console.log(`Dev server on http://localhost:${PORT}  (admin token: ${TOKEN})`));
