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

  it("never runs more requests at once than its limit", async () => {
    let active = 0;
    let peak = 0;
    const get = politeJsonFetcher({
      source: "Wikipedia",
      userAgent: "x",
      concurrency: 2,
      fetch: async () => {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return ok();
      },
    });
    await Promise.all(Array.from({ length: 6 }, (_, i) => get(`https://example.org/${i}`)));
    expect(peak).toBe(2);
  });
});
