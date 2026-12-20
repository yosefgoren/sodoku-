// Entry point if the site is deployed as a Cloudflare Worker with static assets
// (instead of Cloudflare Pages). See README for the wrangler config it needs.
// /api/* and /media/* go to the handler; everything else is a static file.
import { handle } from "./server/handler.js";

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/") || pathname.startsWith("/media/")) return handle(request, env);
    return env.ASSETS.fetch(request);
  },
};
