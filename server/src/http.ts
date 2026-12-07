import { SourceUnavailableError, type FetchLike } from "./types.js";

export interface PoliteFetchOptions {
  fetch?: FetchLike;
  /** Name used in errors, e.g. "Wikipedia". */
  source: string;
  userAgent: string;
  bearerToken?: string;
  /** Requests in flight at once. */
  concurrency?: number;
  /**
   * Longest total time to spend waiting on Retry-After before giving up.
   * Keep this small on the request path; recording scripts can afford more.
   */
  maxRetryWaitMs?: number;
  /** Per-request time limit. */
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * JSON GET that identifies itself, limits concurrency, times out, and honours
 * Retry-After on HTTP 429 instead of hammering the source. Every failure,
 * including a dropped connection or a non-JSON body, surfaces as
 * SourceUnavailableError so callers have one thing to handle.
 */
export function politeJsonFetcher(opts: PoliteFetchOptions) {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const limit = Math.max(1, opts.concurrency ?? 2);
  const maxWait = opts.maxRetryWaitMs ?? 0;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  let active = 0;
  const waiting: Array<() => void> = [];

  async function acquire() {
    if (active < limit) {
      active++;
      return;
    }
    // The releasing request hands its slot straight to us, so `active` is
    // already counted when this resolves.
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  function release() {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }

  return async function getJson<T>(url: string): Promise<T> {
    await acquire();
    try {
      let waited = 0;
      for (;;) {
        const headers: Record<string, string> = {
          "User-Agent": opts.userAgent,
          "Api-User-Agent": opts.userAgent,
          Accept: "application/json",
        };
        if (opts.bearerToken) headers.Authorization = `Bearer ${opts.bearerToken}`;

        let res: Response;
        try {
          res = await doFetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
        } catch (error) {
          if (error instanceof SourceUnavailableError) throw error;
          throw new SourceUnavailableError(opts.source, 0);
        }
        if (res.ok) {
          try {
            return (await res.json()) as T;
          } catch {
            throw new SourceUnavailableError(opts.source, res.status);
          }
        }

        const retryAfterS = Number(res.headers.get("retry-after")) || undefined;
        const waitMs = ((retryAfterS ?? 5) + 1) * 1000;
        if ((res.status === 429 || res.status === 503) && waited + waitMs <= maxWait) {
          waited += waitMs;
          await sleep(waitMs);
          continue;
        }
        throw new SourceUnavailableError(opts.source, res.status, retryAfterS);
      }
    } finally {
      release();
    }
  };
}
