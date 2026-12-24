// Entry point of the Cloudflare Worker (static assets plus a little API).
// /api/coop/<key> goes to that session's relay room (a Durable Object);
// other /api/* and /media/* go to the handler; everything else is a static file.
import { handle } from "./server/handler.js";
import { CoopRoom, KEY_RE } from "./server/coop.js";

export { CoopRoom };

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/coop/")) {
      const key = pathname.slice("/api/coop/".length);
      if (!KEY_RE.test(key)) return new Response("Bad session key", { status: 400 });
      if (!env.COOP) return new Response("Co-op is not set up on this server", { status: 503 });
      return env.COOP.get(env.COOP.idFromName(key)).fetch(request);
    }
    if (pathname.startsWith("/api/") || pathname.startsWith("/media/")) return handle(request, env);
    return env.ASSETS.fetch(request);
  },
};
