// Checks Cloudflare Access token verification with a locally made key pair.
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyAccessJwt } from "../server/access.js";
import { handle } from "../server/handler.js";

const TEAM = "team.cloudflareaccess.com";
const AUD = "aud-123";
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");

const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true, ["sign", "verify"]
);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1" };
globalThis.fetch = async (url) => {
  assert.equal(url, `https://${TEAM}/cdn-cgi/access/certs`);
  return new Response(JSON.stringify({ keys: [jwk] }));
};

async function makeToken(payload, kid = "k1") {
  const h = b64url(JSON.stringify({ alg: "RS256", kid }));
  const p = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
}
const now = Math.floor(Date.now() / 1000);
const good = { aud: [AUD], email: "me@example.com", exp: now + 600, iss: `https://${TEAM}` };

test("valid token is accepted", async () => {
  const payload = await verifyAccessJwt(await makeToken(good), TEAM, AUD);
  assert.equal(payload.email, "me@example.com");
});

test("wrong audience, expired, tampered and unknown key are rejected", async () => {
  assert.equal(await verifyAccessJwt(await makeToken({ ...good, aud: ["other"] }), TEAM, AUD), null);
  assert.equal(await verifyAccessJwt(await makeToken({ ...good, exp: now - 10 }), TEAM, AUD), null);
  assert.equal(await verifyAccessJwt(await makeToken(good, "nope"), TEAM, AUD), null);
  const t = await makeToken(good);
  const [h, , s] = t.split(".");
  const forged = `${h}.${b64url(JSON.stringify({ ...good, email: "evil@example.com" }))}.${s}`;
  assert.equal(await verifyAccessJwt(forged, TEAM, AUD), null);
  assert.equal(await verifyAccessJwt("", TEAM, AUD), null);
});

test("admin API uses the Access token", async () => {
  const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
  const ok = await handle(new Request("https://x/api/admin/whoami", { headers: { "Cf-Access-Jwt-Assertion": await makeToken(good) } }), env);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).email, "me@example.com");
  const no = await handle(new Request("https://x/api/admin/whoami"), env);
  assert.equal(no.status, 401);
  const unset = await handle(new Request("https://x/api/admin/whoami"), {});
  assert.match((await unset.json()).error, /not set up/);
});
