/**
 * Runs every location in eval/locations.json against a running server and
 * prints what came back. Each one is a real lookup (and a real Claude call).
 *   node scripts/try-areas.mjs [base-url] [output.json] [name-filter-regex]
 */
import { readFileSync, writeFileSync } from "node:fs";

const base = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const out = process.argv[3];
const only = process.argv[4] ? new RegExp(process.argv[4], "i") : null;
const locations = JSON.parse(readFileSync(new URL("../eval/locations.json", import.meta.url), "utf8")).filter(
  (l) => !only || only.test(l.name),
);
const results = [];

for (const loc of locations) {
  const started = Date.now();
  let status = 0;
  let data = null;
  try {
    const res = await fetch(`${base}/v1/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lat: loc.lat, lon: loc.lon }),
    });
    status = res.status;
    data = await res.json();
  } catch (error) {
    data = { error: { code: "fetch", message: String(error) } };
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ ...loc, status, seconds, data });
  const notes = data?.notes ?? [];
  console.log(`\n## ${loc.name}  [${loc.kind}]  HTTP ${status}, ${seconds}s`);
  console.log(`   place: ${data?.place?.label ?? "-"}${data?.error ? `   error: ${data.error.code}` : ""}`);
  for (const n of notes) console.log(`   • [${n.scope}] ${n.era} — ${n.title}${n.image ? "  (photo)" : ""}  ← ${n.sources.map((s) => s.title).join("; ")}`);
  if (!notes.length && !data?.error) console.log("   (no notes)");
  // One request at a time, with a pause: the geocoder asks for at most one a second.
  await new Promise((r) => setTimeout(r, 1500));
}
if (out) writeFileSync(out, JSON.stringify(results, null, 1));
