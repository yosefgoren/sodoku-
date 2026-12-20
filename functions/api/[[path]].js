// Cloudflare Pages Functions adapter for /api/*. All logic is in server/handler.js.
import { handle } from "../../server/handler.js";

export const onRequest = ({ request, env }) => handle(request, env);
