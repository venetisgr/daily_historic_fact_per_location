import { describe, expect, it } from "vitest";
import { politeJsonFetcher } from "../src/http.js";
import { SourceUnavailableError } from "../src/types.js";

const busy = () => new Response("slow down", { status: 429, headers: { "retry-after": "36" } });
const ok = () => new Response(JSON.stringify({ fine: true }), { status: 200 });

describe("politeJsonFetcher", () => {
  it("identifies itself and sends the token when it has one", async () => {
    let seen: Record<string, string> = {};
    const get = politeJsonFetcher({
      source: "Wikipedia",
      userAgent: "HereBefore/0.1",
      bearerToken: "tok",
      fetch: async (_url, init) => {
        seen = init?.headers as Record<string, string>;
        return ok();
      },
    });
    await get("https://example.org/");
    expect(seen["User-Agent"]).toBe("HereBefore/0.1");
    expect(seen.Authorization).toBe("Bearer tok");
  });

  it("fails fast on 429 by default, reporting how long to wait", async () => {
    const get = politeJsonFetcher({ source: "Wikipedia", userAgent: "x", fetch: async () => busy() });
    await expect(get("https://example.org/")).rejects.toMatchObject({ name: "SourceUnavailableError", status: 429, retryAfterS: 36 });
  });

  it("waits out Retry-After when allowed to, then succeeds", async () => {
    const waits: number[] = [];
    const replies = [busy(), ok()];
    const get = politeJsonFetcher({
      source: "Wikipedia",
      userAgent: "x",
      maxRetryWaitMs: 60_000,
      sleep: async (ms) => void waits.push(ms),
      fetch: async () => replies.shift()!,
    });
    expect(await get("https://example.org/")).toEqual({ fine: true });
    expect(waits).toEqual([37_000]);
  });

  it("gives up once the wait budget is spent", async () => {
    const get = politeJsonFetcher({ source: "Wikipedia", userAgent: "x", maxRetryWaitMs: 60_000, sleep: async () => {}, fetch: async () => busy() });
    await expect(get("https://example.org/")).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it("never runs more requests at once than its limit, even when several finish together", async () => {
    let active = 0;
    let peak = 0;
    const finish: Array<() => void> = [];
    const get = politeJsonFetcher({
      source: "Wikipedia",
      userAgent: "x",
      concurrency: 2,
      fetch: async () => {
        peak = Math.max(peak, ++active);
        await new Promise<void>((r) => finish.push(r));
        active--;
        return ok();
      },
    });
    const all = Promise.all(Array.from({ length: 7 }, (_, i) => get(`https://example.org/${i}`)));
    for (let round = 0; round < 10; round++) {
      await new Promise((r) => setTimeout(r, 2));
      // Release everything in flight in the same tick, then queue another.
      finish.splice(0).forEach((done) => done());
    }
    await all;
    expect(peak).toBe(2);
  });

  it("reports a dropped connection or a non-JSON body as the source being unavailable", async () => {
    const dropped = politeJsonFetcher({ source: "Wikipedia", userAgent: "x", fetch: async () => { throw new TypeError("fetch failed"); } });
    await expect(dropped("https://example.org/")).rejects.toMatchObject({ name: "SourceUnavailableError", source: "Wikipedia" });
    const html = politeJsonFetcher({ source: "Wikipedia", userAgent: "x", fetch: async () => new Response("<html>oops</html>", { status: 200 }) });
    await expect(html("https://example.org/")).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it("puts a time limit on each request", async () => {
    let signal: AbortSignal | undefined;
    const get = politeJsonFetcher({ source: "Wikipedia", userAgent: "x", timeoutMs: 1234, fetch: async (_u, init) => { signal = init?.signal ?? undefined; return ok(); } });
    await get("https://example.org/");
    expect(signal).toBeInstanceOf(AbortSignal);
  });
});
