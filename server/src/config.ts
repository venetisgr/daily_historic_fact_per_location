import { NominatimGeocoder } from "./gather/geocode.js";
import { WikipediaGatherer } from "./gather/wikipedia.js";
import type { PipelineDeps } from "./pipeline.js";
import { ExcerptStoryteller } from "./excerpt-storyteller.js";
import { ClaudeStoryteller } from "./storyteller.js";
import type { FetchLike } from "./types.js";

/** Settings shared by the Node and Cloudflare Workers entry points. */
export interface Settings {
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_WORKSPACE_ID?: string;
  /** "excerpt" quotes sources verbatim instead of calling Claude (development only). */
  STORYTELLER?: string;
  /** Which Claude model writes the notes. */
  STORYTELLER_MODEL?: string;
  STORYTELLER_EFFORT?: string;
  /** Optional Wikimedia API token; lifts the anonymous rate limit. */
  WIKIMEDIA_TOKEN?: string;
  /** Sent to Wikimedia and OpenStreetMap, which ask clients to identify themselves. */
  CLIENT_USER_AGENT?: string;
  /** How long a request may wait on an upstream Retry-After, in ms. */
  UPSTREAM_MAX_RETRY_WAIT_MS?: string;
}

export const DEFAULT_MODEL = "claude-haiku-5-5";
const DEFAULT_USER_AGENT = "HereBefore/0.1 (location history notes app)";

export function buildDeps(settings: Settings, opts: { fetch?: FetchLike } = {}): PipelineDeps {
  const excerptOnly = settings.STORYTELLER === "excerpt";
  if (!excerptOnly && !settings.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  const userAgent = settings.CLIENT_USER_AGENT || DEFAULT_USER_AGENT;
  const maxRetryWaitMs = Number(settings.UPSTREAM_MAX_RETRY_WAIT_MS ?? 0) || 0;
  const effort = settings.STORYTELLER_EFFORT;
  return {
    geocoder: new NominatimGeocoder({ userAgent, fetch: opts.fetch, maxRetryWaitMs }),
    gatherers: [
      new WikipediaGatherer({
        userAgent,
        fetch: opts.fetch,
        maxRetryWaitMs,
        bearerToken: settings.WIKIMEDIA_TOKEN || undefined,
      }),
    ],
    storyteller: excerptOnly
      ? new ExcerptStoryteller()
      : new ClaudeStoryteller({
          apiKey: settings.ANTHROPIC_API_KEY!,
          workspaceId: settings.ANTHROPIC_WORKSPACE_ID || undefined,
          model: settings.STORYTELLER_MODEL || DEFAULT_MODEL,
          effort: effort === "low" || effort === "medium" || effort === "high" ? effort : undefined,
        }),
    log: (event, data) => console.log(JSON.stringify({ event, ...data })),
  };
}
