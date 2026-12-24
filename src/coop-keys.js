// Session keys for co-op, shared by the browser and the relay server.
// key = first 22 chars of base64url(SHA-256(secret)): the host proves it owns
// a key by showing the secret, and the relay never has to remember anything.

export const KEY_RE = /^[A-Za-z0-9_-]{22}$/;
export const SECRET_RE = /^[A-Za-z0-9_-]{32,64}$/;

export const b64url = (bytes) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export async function keyForSecret(secret) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return b64url(new Uint8Array(digest)).slice(0, 22);
}

export function newSecret() {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}
