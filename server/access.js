// Verifies the token Cloudflare Access adds to requests it has let through
// (the Cf-Access-Jwt-Assertion header), so the API never trusts a request
// that bypassed Access. Uses only Web Crypto, which Workers provide.

let certCache = { team: null, keys: null, at: 0 };

async function getKeys(team) {
  if (certCache.team === team && certCache.keys && Date.now() - certCache.at < 3600_000) return certCache.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error("could not fetch Access certs");
  const { keys } = await res.json();
  certCache = { team, keys, at: Date.now() };
  return keys;
}

const b64urlToBytes = (s) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const b64urlToJSON = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

// team: e.g. "myteam.cloudflareaccess.com"; aud: the Access application's AUD tag.
export async function verifyAccessJwt(token, team, aud) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;
  const header = b64urlToJSON(h);
  const payload = b64urlToJSON(p);
  if (header.alg !== "RS256") return null;

  const keys = await getKeys(team);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;

  const now = Math.floor(Date.now() / 1000);
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return null;
  if (payload.exp && payload.exp < now) return null;
  if (payload.nbf && payload.nbf > now + 60) return null;
  if (payload.iss && payload.iss !== `https://${team}`) return null;
  return payload; // includes the user's email
}
