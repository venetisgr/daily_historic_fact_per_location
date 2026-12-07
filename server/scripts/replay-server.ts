/**
 * Offline server for UI work and browser tests: answers only for the recorded
 * reference locations, from fixtures, with the verbatim-excerpt storyteller.
 * Run: `npx tsx scripts/replay-server.ts` (port 8787).
 */
import { serve } from "@hono/node-server";
import { createApp } from "../src/app.js";
import { ExcerptStoryteller } from "../src/excerpt-storyteller.js";
import { NominatimGeocoder } from "../src/gather/geocode.js";
import { WikipediaGatherer } from "../src/gather/wikipedia.js";
import { SourceUnavailableError, type FetchLike } from "../src/types.js";
import { loadFixture } from "../test/helpers.js";

const responses = { ...loadFixture("tysons").responses, ...loadFixture("constitution-ave").responses };
const fetch: FetchLike = async (url) => {
  if (!(url in responses)) throw new SourceUnavailableError("recorded data", 404);
  return new Response(JSON.stringify(responses[url]), { status: 200 });
};
const app = createApp({
  geocoder: new NominatimGeocoder({ userAgent: "replay", fetch }),
  gatherers: [new WikipediaGatherer({ userAgent: "replay", fetch })],
  storyteller: new ExcerptStoryteller(),
});
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`Replay server on http://localhost:${port}`));
