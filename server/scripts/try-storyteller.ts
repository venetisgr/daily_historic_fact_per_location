/**
 * Runs the real Claude storyteller over a recorded location and prints what
 * it wrote and what the grounding gate dropped. Costs a real API call.
 * Run from server/: `npx tsx scripts/try-storyteller.ts tysons`
 */
import { readFileSync } from "node:fs";
import { DEFAULT_MODEL } from "../src/config.js";
import { NominatimGeocoder } from "../src/gather/geocode.js";
import { WikipediaGatherer } from "../src/gather/wikipedia.js";
import { notesForLocation } from "../src/pipeline.js";
import { ClaudeStoryteller } from "../src/storyteller.js";
import { loadFixture, replayFetch } from "../test/helpers.js";

const vars: Record<string, string> = {};
for (const line of readFileSync(new URL("../.dev.vars", import.meta.url), "utf8").split("\n")) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) vars[m[1]!] = m[2]!;
}

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ["tysons", "constitution-ave"]) {
  const fixture = loadFixture(name);
  const fetch = replayFetch(fixture.responses);
  const started = Date.now();
  const data = await notesForLocation(fixture.point, {
    geocoder: new NominatimGeocoder({ userAgent: "try", fetch }),
    gatherers: [new WikipediaGatherer({ userAgent: "try", fetch })],
    storyteller: new ClaudeStoryteller({
      apiKey: vars.ANTHROPIC_API_KEY!,
      workspaceId: vars.ANTHROPIC_WORKSPACE_ID || undefined,
      model: vars.STORYTELLER_MODEL || DEFAULT_MODEL,
      effort: (process.env.EFFORT as "low" | "medium" | "high" | undefined) ?? undefined,
    }),
    log: (event, d) => console.log(`[${event}]`, JSON.stringify(d)),
  });
  console.log(`\n=== ${data.place.label} — ${data.notes.length} notes in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  for (const n of data.notes) {
    console.log(`\n• [${n.scope}] ${n.era} — ${n.title}${n.image ? "  (photo)" : ""}\n  ${n.body}\n  ↳ ${n.sources.map((s) => s.title).join("; ")}`);
  }
}
