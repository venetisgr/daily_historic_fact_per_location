/** Prints what the gatherers produce for a recorded location. `npx tsx scripts/show-sources.ts tysons [--text]` */
import { readFileSync } from "node:fs";
import { NominatimGeocoder } from "../src/gather/geocode.js";
import { WikipediaGatherer } from "../src/gather/wikipedia.js";
import { rankAndTrim } from "../src/rank.js";
import { replayFetch } from "../test/helpers.js";

const name = process.argv[2] ?? "tysons";
const fixture = JSON.parse(readFileSync(new URL(`../test/fixtures/${name}.json`, import.meta.url), "utf8"));
const fetch = replayFetch(fixture.responses);
const place = await new NominatimGeocoder({ userAgent: "x", fetch }).reverse(fixture.point);
const sources = rankAndTrim(await new WikipediaGatherer({ userAgent: "x", fetch }).gather(fixture.point, place));
console.log(JSON.stringify(place));
for (const s of sources) {
  console.log(`${s.id} [${s.scope}/${s.origin}] ${s.title} (${s.text.length} chars, ${s.distanceM ?? "?"} m, ${s.images.length} img)`);
  if (process.argv.includes("--text")) console.log(s.text, "\n");
}
