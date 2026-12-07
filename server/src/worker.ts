import { createApp } from "./app.js";
import { buildDeps, type Settings } from "./config.js";

/** Cloudflare Workers entry point. Secrets and vars arrive in `env`. */
export default {
  fetch(request: Request, env: Settings): Response | Promise<Response> {
    return createApp(buildDeps(env)).fetch(request);
  },
};
