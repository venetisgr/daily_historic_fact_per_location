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
  sleep?: (ms: number) => Promise<void>;
}

/**
 * JSON GET that identifies itself, limits concurrency, and honours
 * Retry-After on HTTP 429 instead of hammering the source.
 */
export function politeJsonFetcher(opts: PoliteFetchOptions) {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const limit = Math.max(1, opts.concurrency ?? 2);
  const maxWait = opts.maxRetryWaitMs ?? 0;
  let active = 0;
  const waiting: Array<() => void> = [];

  async function acquire() {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
  }
  function release() {
    active--;
    waiting.shift()?.();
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
        const res = await doFetch(url, { headers });
        if (res.ok) return (await res.json()) as T;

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
