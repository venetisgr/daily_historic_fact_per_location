/**
 * Records the real upstream responses for the reference locations so tests
 * can replay them offline. Run: `npx tsx scripts/record-fixtures.ts`
 * It is slow on purpose: one request at a time, waiting out any Retry-After.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { NominatimGeocoder } from "../src/gather/geocode.js";
import { WikipediaGatherer } from "../src/gather/wikipedia.js";
import { rankAndTrim } from "../src/rank.js";
import type { FetchLike } from "../src/types.js";

const LOCATIONS = [
  { name: "tysons", lat: 38.9187, lon: -77.2311 },
  { name: "constitution-ave", lat: 38.8921, lon: -77.026 },
];

const userAgent = "HereBefore/0.1 (location history notes app; fixture recording)";
const dir = new URL("../test/fixtures/", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });

for (const loc of LOCATIONS) {
  const recorded: Record<string, unknown> = {};
  const recordingFetch: FetchLike = async (url, init) => {
    const res = await fetch(url, init);
    if (res.ok) recorded[url] = await res.clone().json();
    return res;
  };
  const common = { userAgent, fetch: recordingFetch, maxRetryWaitMs: 300_000, concurrency: 1 };
  const place = await new NominatimGeocoder(common).reverse(loc);
  console.log(loc.name, "place:", JSON.stringify(place));
  const sources = rankAndTrim(await new WikipediaGatherer(common).gather(loc, place));
  for (const s of sources) {
    console.log(`  ${s.id} [${s.scope}] ${s.title} (${s.text.length} chars, ${s.distanceM ?? "?"} m, ${s.images.length} img)`);
  }
  writeFileSync(`${dir}${loc.name}.json`, JSON.stringify({ point: { lat: loc.lat, lon: loc.lon }, responses: recorded }, null, 1));
  console.log(`  wrote ${loc.name}.json with ${Object.keys(recorded).length} responses`);
}
