import { createApp } from "./app.js";
import { buildDeps, type Settings } from "./config.js";

interface KeyValueStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface Env extends Settings {
  /** Counts lookups per day. Without it there is no cap. */
  USAGE?: KeyValueStore;
  DAILY_LOOKUP_LIMIT?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * Cloudflare Workers entry point. Secrets and vars arrive in `env`. The web
 * build of the app is served from the same address as static assets, so
 * only API paths reach this code.
 */
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return createApp(buildDeps(env), { admit: dailyCap(env, ctx) }).fetch(request);
  },
};

/**
 * A soft daily ceiling on lookups. The count is approximate (the store is
 * eventually consistent), which is fine for keeping a shared link from being
 * run thousands of times; real per-device limits come with App Attest.
 */
function dailyCap(env: Env, ctx: ExecutionContext): (() => Promise<boolean>) | undefined {
  const store = env.USAGE;
  if (!store) return undefined;
  const limit = Number(env.DAILY_LOOKUP_LIMIT) || 500;
  return async () => {
    const key = `lookups:${new Date().toISOString().slice(0, 10)}`;
    const used = Number(await store.get(key)) || 0;
    if (used >= limit) return false;
    ctx.waitUntil(store.put(key, String(used + 1), { expirationTtl: 2 * 24 * 60 * 60 }));
    return true;
  };
}
