// The site's only server code: ad configuration (KV) and uploaded images (R2).
// Written against the standard Request/Response API so the same module runs as
// Cloudflare Pages Functions, as a Worker, and in the local dev server.
//
// Bindings and variables (set in the Cloudflare dashboard):
//   ADS_KV               KV namespace holding the ad config
//   ADS_MEDIA            R2 bucket holding uploaded images
//   ACCESS_TEAM_DOMAIN   e.g. "myteam.cloudflareaccess.com"   } admin login via
//   ACCESS_AUD           the Access application's AUD tag      } Cloudflare Access
//   ADMIN_TOKEN          optional alternative: a shared secret the admin page asks for
//
// Routes:
//   GET    /api/ads/config          public: the current ad config
//   GET    /api/admin/whoami        admin: check login
//   PUT    /api/admin/config        admin: save the config
//   GET    /api/admin/media         admin: list uploaded images
//   POST   /api/admin/media         admin: upload an image (raw body, image/* content type)
//   DELETE /api/admin/media/<key>   admin: delete an image
//   GET    /media/<key>             public: serve an uploaded image

import { verifyAccessJwt } from "./access.js";
import { validateConfig } from "../src/ad-rules.js";
import { EMPTY_CONFIG } from "../src/ad-registry.js";

const CONFIG_KEY = "ads-config";
const MAX_CONFIG_BYTES = 256 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
const fail = (status, error) => json({ error }, status);

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Returns a description of who is logged in, or null.
async function adminIdentity(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (env.ADMIN_TOKEN && auth.startsWith("Bearer ") && timingSafeEqual(auth.slice(7), env.ADMIN_TOKEN)) {
    return { via: "token" };
  }
  if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    try {
      const payload = await verifyAccessJwt(request.headers.get("Cf-Access-Jwt-Assertion"), env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
      if (payload) return { via: "access", email: payload.email || null };
    } catch { /* fall through to unauthorized */ }
  }
  return null;
}

async function readConfig(env) {
  if (!env.ADS_KV) return { ...EMPTY_CONFIG };
  const text = await env.ADS_KV.get(CONFIG_KEY);
  return text ? JSON.parse(text) : { ...EMPTY_CONFIG };
}

function randomKey(ext) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("") + "." + ext;
}
const validKey = (k) => /^[a-f0-9]{24}\.(jpg|png|webp|gif)$/.test(k);

export async function handle(request, env = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  try {
    // ----- Public -----
    if (path === "/api/ads/config" && method === "GET") {
      return json(await readConfig(env));
    }

    if (path.startsWith("/media/") && (method === "GET" || method === "HEAD")) {
      const key = path.slice("/media/".length);
      if (!validKey(key) || !env.ADS_MEDIA) return new Response("Not found", { status: 404 });
      const obj = await env.ADS_MEDIA.get(key);
      if (!obj) return new Response("Not found", { status: 404 });
      return new Response(method === "HEAD" ? null : obj.body, {
        headers: {
          "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream",
          // Keys are random and never reused, so images can be cached forever.
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }

    // ----- Admin -----
    if (path.startsWith("/api/admin/")) {
      const who = await adminIdentity(request, env);
      if (!who) {
        const configured = env.ADMIN_TOKEN || (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
        return fail(401, configured ? "Not logged in." : "Admin login is not set up on the server (see README).");
      }

      if (path === "/api/admin/whoami" && method === "GET") {
        return json({ ...who, kv: !!env.ADS_KV, media: !!env.ADS_MEDIA });
      }

      if (path === "/api/admin/config" && method === "PUT") {
        if (!env.ADS_KV) return fail(503, "The ADS_KV binding is missing on the server.");
        const text = await request.text();
        if (text.length > MAX_CONFIG_BYTES) return fail(413, "Config is too large.");
        let config;
        try { config = JSON.parse(text); } catch { return fail(400, "Config is not valid JSON."); }
        const errors = validateConfig(config);
        if (errors.length) return json({ error: "Config has problems.", details: errors }, 400);
        const saved = { ...config, version: 1, updatedAt: new Date().toISOString(), updatedBy: who.email || who.via };
        await env.ADS_KV.put(CONFIG_KEY, JSON.stringify(saved));
        return json(saved);
      }

      if (path === "/api/admin/media" && method === "GET") {
        if (!env.ADS_MEDIA) return fail(503, "The ADS_MEDIA binding is missing on the server.");
        const list = await env.ADS_MEDIA.list({ limit: 1000 });
        const items = list.objects
          .map((o) => ({ key: o.key, url: `/media/${o.key}`, size: o.size, uploaded: o.uploaded }))
          .sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
        return json({ items });
      }

      if (path === "/api/admin/media" && method === "POST") {
        if (!env.ADS_MEDIA) return fail(503, "The ADS_MEDIA binding is missing on the server.");
        const type = (request.headers.get("Content-Type") || "").split(";")[0].trim();
        const ext = IMAGE_TYPES[type];
        if (!ext) return fail(415, "Only JPEG, PNG, WebP or GIF images can be uploaded.");
        const body = await request.arrayBuffer();
        if (body.byteLength === 0) return fail(400, "Empty upload.");
        if (body.byteLength > MAX_IMAGE_BYTES) return fail(413, "Image is larger than 8 MB.");
        const key = randomKey(ext);
        await env.ADS_MEDIA.put(key, body, { httpMetadata: { contentType: type } });
        return json({ key, url: `/media/${key}`, size: body.byteLength }, 201);
      }

      if (path.startsWith("/api/admin/media/") && method === "DELETE") {
        if (!env.ADS_MEDIA) return fail(503, "The ADS_MEDIA binding is missing on the server.");
        const key = path.slice("/api/admin/media/".length);
        if (!validKey(key)) return fail(400, "Bad image key.");
        await env.ADS_MEDIA.delete(key);
        return json({ deleted: key });
      }
    }

    return fail(404, "Not found.");
  } catch (e) {
    return fail(500, `Server error: ${e.message}`);
  }
}
