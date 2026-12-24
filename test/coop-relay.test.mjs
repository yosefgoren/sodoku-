// Integration test of the co-op relay through the dev server's WebSocket layer.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { keyForSecret, newSecret } from "../server/coop.js";

const PORT = 8799;
let server;

before(async () => {
  server = spawn(process.execPath, ["dev/server.mjs", "--port", String(PORT)], { stdio: "pipe" });
  await new Promise((res) => server.stdout.once("data", res));
});
after(() => server.kill());

// A client that queues messages so tests can await the next one.
function connect(key, role) {
  const ws = new WebSocket(`ws://localhost:${PORT}/api/coop/${key}?role=${role}`);
  const queue = [], waiters = [];
  let closed = null;
  const closeWaiters = [];
  ws.onmessage = (e) => {
    const m = e.data === "pong" ? "pong" : JSON.parse(e.data);
    waiters.length ? waiters.shift()(m) : queue.push(m);
  };
  ws.onclose = (e) => { closed = { code: e.code, reason: e.reason }; closeWaiters.forEach((f) => f(closed)); };
  const opened = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  return {
    ws, opened,
    send: (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m)),
    next: (ms = 2000) => queue.length ? Promise.resolve(queue.shift())
      : new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout waiting for message")), ms); waiters.push((m) => { clearTimeout(t); res(m); }); }),
    closed: () => closed ? Promise.resolve(closed) : new Promise((res) => closeWaiters.push(res)),
    pending: () => queue.length,
  };
}

async function host(secret) {
  const key = await keyForSecret(secret);
  const h = connect(key, "host");
  await h.opened;
  h.send({ t: "auth", secret });
  return { h, key, ready: await h.next() };
}

test("keys are derived from secrets", async () => {
  const s = newSecret();
  assert.match(s, /^[A-Za-z0-9_-]{43}$/);
  assert.match(await keyForSecret(s), /^[A-Za-z0-9_-]{22}$/);
  assert.equal(await keyForSecret(s), await keyForSecret(s));
  assert.notEqual(await keyForSecret(s), await keyForSecret(newSecret()));
});

test("a wrong secret cannot register as host", async () => {
  const key = await keyForSecret(newSecret());
  const h = connect(key, "host");
  await h.opened;
  h.send({ t: "auth", secret: newSecret() });
  assert.equal((await h.closed()).code, 4003);
  const h2 = connect(key, "host");
  await h2.opened;
  h2.send({ t: "to", to: "*", data: 1 }); // anything before auth
  assert.equal((await h2.closed()).code, 4003);
});

test("guests and host exchange messages through the relay", async () => {
  const secret = newSecret();
  const { h, key, ready } = await host(secret);
  assert.deepEqual(ready, { t: "ready", guests: [] });

  const g = connect(key, "guest");
  await g.opened;
  const hello = await g.next();
  assert.equal(hello.t, "hello");
  assert.equal(hello.host, true);
  assert.deepEqual(await h.next(), { t: "join", id: hello.id });

  g.send({ t: "data", data: { t: "act", n: 1 } });
  assert.deepEqual(await h.next(), { t: "data", from: hello.id, data: { t: "act", n: 1 } });

  const g2 = connect(key, "guest");
  await g2.opened;
  const hello2 = await g2.next();
  await h.next(); // join

  h.send({ t: "to", to: "*", data: { t: "state", v: 3 } });
  assert.deepEqual(await g.next(), { t: "data", data: { t: "state", v: 3 } });
  assert.deepEqual(await g2.next(), { t: "data", data: { t: "state", v: 3 } });

  h.send({ t: "to", to: hello2.id, data: "only you" });
  assert.deepEqual(await g2.next(), { t: "data", data: "only you" });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(g.pending(), 0, "message for one guest reached another");

  g.send("ping");
  assert.equal(await g.next(), "pong");

  g2.ws.close();
  assert.deepEqual(await h.next(), { t: "leave", id: hello2.id });

  // host leaves: guests are told, and their messages bounce with host:false
  h.ws.close();
  assert.deepEqual(await g.next(), { t: "host", present: false });
  g.send({ t: "data", data: "anyone?" });
  assert.deepEqual(await g.next(), { t: "host", present: false });

  // an impostor with the link but not the secret can't take over
  const imp = connect(key, "host");
  await imp.opened;
  imp.send({ t: "auth", secret: newSecret() });
  assert.equal((await imp.closed()).code, 4003);

  // the real host comes back with the same secret
  const back = await host(secret);
  assert.deepEqual(back.ready, { t: "ready", guests: [hello.id] });
  assert.deepEqual(await g.next(), { t: "host", present: true });

  // a second connection of the host replaces the first
  const again = await host(secret);
  assert.equal((await back.h.closed()).code, 4001);
  assert.equal(again.ready.t, "ready");
  // the guest sees no "host away" blip, only a fresh "present"
  assert.deepEqual(await g.next(), { t: "host", present: true });
  // stop sharing closes everyone
  again.h.send({ t: "end" });
  assert.equal((await g.closed()).code, 4000);
});

test("limits: message size, room size", async () => {
  const { h, key } = await host(newSecret());
  const g = connect(key, "guest");
  await g.opened;
  await g.next();
  await h.next();
  g.send({ t: "data", data: "x".repeat(20000) });
  assert.equal((await g.closed()).code, 4010);
  await h.next(); // leave

  const guests = [];
  for (let i = 0; i < 8; i++) { const c = connect(key, "guest"); await c.opened; await c.next(); guests.push(c); }
  const ninth = connect(key, "guest");
  assert.equal((await ninth.closed()).code, 4009);
  guests.forEach((c) => c.ws.close());
  h.ws.close();
});

test("bad keys and roles are refused", async () => {
  const bad = new WebSocket(`ws://localhost:${PORT}/api/coop/short?role=guest`);
  const res = await new Promise((r) => { bad.onerror = () => r("error"); bad.onopen = () => r("open"); });
  assert.equal(res, "error");
});
