import { NotesRequestSchema, type ErrorResponse } from "@herebefore/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { notesForLocation, type PipelineDeps } from "./pipeline.js";
import { SourceUnavailableError, StorytellerError } from "./types.js";

const fail = (code: string, message: string): ErrorResponse => ({ error: { code, message } });

export interface AppOptions {
  /**
   * Called once per valid notes request; returning false turns it away. The
   * hosted build uses it to cap daily usage so a public link cannot run up a bill.
   */
  admit?: () => Promise<boolean>;
}

export function createApp(deps: PipelineDeps, opts: AppOptions = {}) {
  const app = new Hono();
  app.use("*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"] }));

  app.get("/health", (c) => c.json({ ok: true }));

  app.post("/v1/notes", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(fail("bad_request", "Body must be JSON."), 400);
    }
    const parsed = NotesRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(fail("bad_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")), 400);
    }
    if (opts.admit && !(await opts.admit())) {
      return c.json(fail("daily_limit", "This preview has reached today's limit. Try again tomorrow."), 429);
    }
    try {
      return c.json(await notesForLocation(parsed.data, deps));
    } catch (error) {
      if (error instanceof SourceUnavailableError) {
        deps.log?.("error", { kind: "source", source: error.source, status: error.status });
        if (error.retryAfterS) c.header("Retry-After", String(error.retryAfterS));
        return c.json(fail("sources_unavailable", "History sources are busy right now. Try again in a moment."), 503);
      }
      if (error instanceof StorytellerError) {
        deps.log?.("error", { kind: "storyteller", message: error.message });
        return c.json(fail("storyteller_unavailable", "Could not write notes right now. Try again in a moment."), 502);
      }
      deps.log?.("error", { kind: "unknown", message: error instanceof Error ? error.message : String(error) });
      return c.json(fail("internal", "Something went wrong."), 500);
    }
  });

  return app;
}
