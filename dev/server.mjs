#!/usr/bin/env node
// Local dev server: static files plus the API, with in-memory stand-ins for
// Cloudflare KV and R2. Data is lost when it stops.
//
//   node dev/server.mjs [--port 8788] [--token dev]
//
// The admin page logs in with the token (default "dev").

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "../server/handler.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const PORT = Number(opt("port", 8788));
const TOKEN = opt("token", "dev");

const kvData = new Map();
const kv = {
  async get(k) { return kvData.has(k) ? kvData.get(k) : null; },
  async put(k, v) { kvData.set(k, String(v)); },
};
const r2Data = new Map();
const r2 = {
  async get(k) {
    const o = r2Data.get(k);
    return o ? { body: o.body, httpMetadata: o.httpMetadata, size: o.body.byteLength } : null;
  },
  async put(k, body, opts = {}) {
    r2Data.set(k, { body: new Uint8Array(body), httpMetadata: opts.httpMetadata || {}, uploaded: new Date().toISOString() });
  },
  async list() {
    return { objects: [...r2Data].map(([key, o]) => ({ key, size: o.body.byteLength, uploaded: o.uploaded })) };
  },
  async delete(k) { r2Data.delete(k); },
};
const env = { ADS_KV: kv, ADS_MEDIA: r2, ADMIN_TOKEN: TOKEN };

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".webmanifest": "application/manifest+json", ".jpg": "image/jpeg", ".webp": "image/webp",
};

http.createServer(async (req, res) => {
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
}).listen(PORT, () => console.log(`Dev server on http://localhost:${PORT}  (admin token: ${TOKEN})`));
