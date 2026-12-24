// Minimal WebSocket server side (RFC 6455) on Node's built-ins, for the dev
// server only. Text frames, close, ping/pong; no extensions or fragmentation.
// Sockets expose the same methods the Durable Object relay uses.

import crypto from "node:crypto";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export function upgrade(req, socket, onReady) {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash("sha1").update(key + GUID).digest("base64");
  socket.write([
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${accept}`,
    "", "",
  ].join("\r\n"));
  onReady(new DevSocket(socket));
}

class DevSocket {
  constructor(socket) {
    this.socket = socket;
    this.attachment = null;
    this.open = true;
    this.onmessage = null;
    this.onclose = null;
    this.buf = Buffer.alloc(0);
    socket.on("data", (d) => { this.buf = Buffer.concat([this.buf, d]); this.parse(); });
    socket.on("close", () => this.closed(1006, ""));
    socket.on("error", () => this.closed(1006, ""));
  }

  serializeAttachment(v) { this.attachment = v === null || v === undefined ? null : JSON.parse(JSON.stringify(v)); }
  deserializeAttachment() { return this.attachment; }

  frame(opcode, payload) {
    const len = payload.length;
    const head = len < 126 ? Buffer.from([0x80 | opcode, len])
      : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 255])
      : Buffer.concat([Buffer.from([0x80 | opcode, 127, 0, 0, 0, 0]), Buffer.from([(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255])]);
    return Buffer.concat([head, payload]);
  }

  send(text) {
    if (!this.open) throw new Error("socket closed");
    this.socket.write(this.frame(1, Buffer.from(String(text))));
  }

  close(code = 1000, reason = "") {
    if (!this.open) return;
    const p = Buffer.alloc(2 + Buffer.byteLength(reason));
    p.writeUInt16BE(code, 0);
    p.write(reason, 2);
    try { this.socket.write(this.frame(8, p)); } catch {}
    this.socket.end();
    this.closed(code, reason);
  }

  closed(code, reason) {
    if (!this.open) return;
    this.open = false;
    this.onclose?.(code, reason);
  }

  parse() {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const opcode = b[0] & 15, masked = b[1] & 128;
      let len = b[1] & 127, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      const maskOff = off;
      if (masked) off += 4;
      if (b.length < off + len) return;
      const payload = Buffer.from(b.subarray(off, off + len));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= b[maskOff + (i % 4)];
      this.buf = b.subarray(off + len);
      if (opcode === 1) this.onmessage?.(payload.toString("utf8"));
      else if (opcode === 8) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        const reason = payload.subarray(2).toString("utf8");
        if (this.open) { try { this.socket.write(this.frame(8, payload.subarray(0, 2))); } catch {} this.socket.end(); }
        this.closed(code, reason);
        return;
      } else if (opcode === 9) { try { this.socket.write(this.frame(10, payload)); } catch {} }
    }
  }
}
