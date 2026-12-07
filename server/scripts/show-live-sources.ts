/** Prints the sources the pipeline would hand the storyteller for any point, fetched live. `npx tsx scripts/show-live-sources.ts 38.8462 -77.3064 [--text]` */
import { NominatimGeocoder } from "../src/gather/geocode.js";
import { WikipediaGatherer } from "../src/gather/wikipedia.js";
import { normalizePlace } from "../src/place.js";
import { rankAndTrim } from "../src/rank.js";

const point = { lat: Number(process.argv[2]), lon: Number(process.argv[3]) };
const common = { userAgent: "HereBefore/0.1 (location history notes app; development)", maxRetryWaitMs: 300_000, concurrency: 1 };
const place = normalizePlace(await new NominatimGeocoder(common).reverse(point));
const sources = rankAndTrim(await new WikipediaGatherer(common).gather(point, place));
console.log(JSON.stringify(place));
for (const s of sources) {
  console.log(`${s.id} [${s.scope}/${s.origin}] ${s.title} (${s.text.length} chars, ${s.distanceM ?? "?"} m, ${s.images.length} img)`);
  if (process.argv.includes("--text")) console.log(s.text, "\n");
}
