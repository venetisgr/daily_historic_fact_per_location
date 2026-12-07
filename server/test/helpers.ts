import { readFileSync } from "node:fs";
import type { FetchLike, LatLon } from "../src/types.js";

export interface Fixture {
  point: LatLon;
  responses: Record<string, unknown>;
}

export function loadFixture(name: string): Fixture {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as Fixture;
}

/** Serves recorded responses by exact URL; anything unrecorded is a test failure. */
export function replayFetch(responses: Record<string, unknown>): FetchLike {
  return async (url) => {
    if (!(url in responses)) throw new Error(`No recorded response for ${url}`);
    return new Response(JSON.stringify(responses[url]), { status: 200, headers: { "content-type": "application/json" } });
  };
}
