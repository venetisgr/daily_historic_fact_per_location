import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { buildDeps, type Settings } from "./config.js";

/** Reads KEY=value lines from .dev.vars, the same file `wrangler dev` uses. */
function loadDevVars(path: string): Record<string, string> {
  try {
    const vars: Record<string, string> = {};
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && m[1]) vars[m[1]] = (m[2] ?? "").replace(/^["']|["']$/g, "");
    }
    return vars;
  } catch {
    return {};
  }
}

const settings: Settings = { ...loadDevVars(new URL("../.dev.vars", import.meta.url).pathname), ...process.env };
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: createApp(buildDeps(settings)).fetch, port }, () => {
  console.log(`Here Before server listening on http://localhost:${port}`);
});
