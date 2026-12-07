/**
 * Builds a self-contained click-through preview (preview/index.html + photos)
 * from the recorded reference locations, for sharing before anything is
 * deployed. Notes are written by Claude when server/.dev.vars has a key
 * (a real API call per place); otherwise they are verbatim excerpts.
 * Run from server/: `npx tsx scripts/build-preview.ts`
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DEFAULT_MODEL } from "../src/config.js";
import { ClaudeStoryteller } from "../src/storyteller.js";
import type { NotesResponse } from "@herebefore/shared";
import { ExcerptStoryteller } from "../src/excerpt-storyteller.js";
import { NominatimGeocoder } from "../src/gather/geocode.js";
import { WikipediaGatherer } from "../src/gather/wikipedia.js";
import { notesForLocation } from "../src/pipeline.js";
import { loadFixture, replayFetch } from "../test/helpers.js";

const PLACES = [
  { key: "constitution-ave", chip: "Constitution Ave, DC" },
  { key: "tysons", chip: "Tysons, VA" },
];
const out = new URL("../../preview/", import.meta.url).pathname;
rmSync(`${out}img`, { recursive: true, force: true });
mkdirSync(`${out}img`, { recursive: true });

const vars: Record<string, string> = {};
try {
  for (const line of readFileSync(new URL("../.dev.vars", import.meta.url), "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) vars[m[1]!] = m[2]!;
  }
} catch {
  // No local secrets: fall back to excerpts.
}
const written = !!vars.ANTHROPIC_API_KEY;
const storyteller = written
  ? new ClaudeStoryteller({
      apiKey: vars.ANTHROPIC_API_KEY!,
      workspaceId: vars.ANTHROPIC_WORKSPACE_ID || undefined,
      model: vars.STORYTELLER_MODEL || DEFAULT_MODEL,
    })
  : new ExcerptStoryteller();

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SCOPE: Record<string, string> = { spot: "Right here", street: "This street", neighborhood: "Nearby", city: "This town", region: "This region" };

let imageCount = 0;
async function saveImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "HereBefore/0.1 (location history notes app; preview build)" } });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    const ext = type.includes("png") ? "png" : type.includes("jpeg") ? "jpg" : null;
    if (!ext) return null;
    const name = `img/${++imageCount}.${ext}`;
    writeFileSync(`${out}${name}`, Buffer.from(await res.arrayBuffer()));
    await new Promise((r) => setTimeout(r, 400));
    return name;
  } catch {
    return null;
  }
}

const sections: string[] = [];
for (const [i, p] of PLACES.entries()) {
  const fixture = loadFixture(p.key);
  const fetchReplay = replayFetch(fixture.responses);
  const data: NotesResponse = await notesForLocation(fixture.point, {
    geocoder: new NominatimGeocoder({ userAgent: "preview", fetch: fetchReplay }),
    gatherers: [new WikipediaGatherer({ userAgent: "preview", fetch: fetchReplay })],
    storyteller,
  });
  const names = [data.place.street, data.place.neighborhood, data.place.city, data.place.region].filter(
    (v, n, all): v is string => !!v && all.indexOf(v) === n,
  );
  const cards: string[] = [];
  for (const note of data.notes) {
    const img = note.image ? await saveImage(note.image.thumbUrl) : null;
    cards.push(`
      <article class="card">
        ${img ? `<figure><img src="${img}" alt="Photo for ${esc(note.title)}" loading="lazy"><a class="credit" href="${esc(note.image!.pageUrl)}">Photo via Wikimedia · credit &amp; license ↗</a></figure>` : ""}
        <div class="body">
          <div class="meta"><span class="era">${esc(note.era)}</span><span class="badge">${SCOPE[note.scope]}</span></div>
          <h3>${esc(note.title)}</h3>
          <p>${esc(note.body)}</p>
          <div class="sources">${note.sources.map((s) => `<span>${esc(s.publisher)}: <a href="${esc(s.url)}">${esc(s.title)}</a> ↗</span>`).join("")}</div>
        </div>
      </article>`);
  }
  sections.push(`
    <section class="place" id="place-${p.key}"${i ? " hidden" : ""}>
      <header class="where">
        <p class="youare">You are on</p>
        <h2>${esc(names[0] ?? data.place.label)}</h2>
        <p class="sub">${esc(names.slice(1, 3).join(", "))}</p>
      </header>
      ${cards.join("\n")}
      <p class="coords">${fixture.point.lat.toFixed(4)}, ${fixture.point.lon.toFixed(4)}</p>
    </section>`);
  console.log(p.key, "notes:", data.notes.length);
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Here Before Preview</title>
<style>
  :root {
    /* Layout: one phone-width column of note cards under a place header; mirrors the app's theme.ts. */
    --paper: #F4EFE6; --card: #FBF8F2; --ink: #1F1B16; --ink-soft: #5B5247; --ink-faint: #7A7163;
    --rule: #DDD3C2; --accent: #8A2B1D; --accent-soft: #EFE0D8;
    --serif: Georgia, "Iowan Old Style", "Times New Roman", serif;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    --mono: ui-monospace, Menlo, Consolas, monospace;
    color-scheme: light;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { background: var(--paper); color: var(--ink); font-family: var(--serif); -webkit-text-size-adjust: 100%; }
  main { max-width: 460px; margin: 0 auto; padding: 24px 16px 48px; display: flex; flex-direction: column; gap: 20px; }
  .brand { font: 700 12px/1 var(--sans); letter-spacing: 2.4px; color: var(--accent); margin: 0; }
  .notice { font: 13px/1.5 var(--sans); color: var(--ink-soft); background: var(--accent-soft); border-radius: 10px; padding: 10px 12px; margin: 0; }
  .notice strong { color: var(--accent); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chips button { font: 14px/1 var(--sans); color: var(--ink); background: var(--card); border: 1px solid var(--rule); border-radius: 999px; min-height: 40px; padding: 0 14px; cursor: pointer; }
  .chips button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
  .chips button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .place { display: flex; flex-direction: column; gap: 16px; }
  .place[hidden] { display: none; }
  .where { margin-bottom: 4px; }
  .youare { font-style: italic; font-size: 16px; color: var(--ink-soft); margin: 0 0 2px; }
  h2 { font-size: 34px; line-height: 1.15; margin: 0; text-wrap: balance; }
  .sub { font: 15px/1.4 var(--sans); color: var(--ink-soft); margin: 6px 0 0; }
  .card { background: var(--card); border: 1px solid var(--rule); border-radius: 14px; overflow: hidden; }
  figure { margin: 0; position: relative; background: var(--rule); }
  figure img { display: block; width: 100%; max-width: 100%; aspect-ratio: 16 / 10; object-fit: cover; }
  .credit { position: absolute; right: 8px; bottom: 8px; font: 11px/1 var(--sans); color: #fff; background: rgba(31,27,22,.72); border-radius: 6px; padding: 5px 8px; text-decoration: none; }
  .body { padding: 14px 16px 16px; }
  .meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
  .era { font-style: italic; font-size: 15px; color: var(--accent); }
  .badge { font: 600 11px/1 var(--sans); letter-spacing: .6px; text-transform: uppercase; color: var(--accent); background: var(--accent-soft); border-radius: 999px; padding: 5px 10px; white-space: nowrap; }
  h3 { font-size: 22px; line-height: 1.23; margin: 0 0 8px; text-wrap: balance; }
  .body p { font-size: 17px; line-height: 1.53; margin: 0; overflow-wrap: anywhere; }
  .sources { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--rule); font: 13px/1.4 var(--sans); color: var(--ink-soft); }
  .sources a { color: var(--accent); }
  .coords { font: 12px/1 var(--mono); color: var(--ink-faint); margin: 0; }
  .foot { font: 12px/1.5 var(--sans); color: var(--ink-faint); margin: 0; }
</style>
</head>
<body>
<main>
  <p class="brand">HERE BEFORE</p>
  <p class="notice"><strong>Preview with two saved places.</strong> The real app uses your location; here you switch places with the buttons. ${
    written
      ? "These notes were written by AI from the linked sources, exactly as the app does it."
      : "The text is quoted from Wikipedia for now; in the app each note becomes a short story written from these sources."
  }</p>
  <div class="chips" role="group" aria-label="Choose a place">
    ${PLACES.map((p, i) => `<button type="button" id="chip-${p.key}" data-place="${p.key}" aria-pressed="${i === 0}">${esc(p.chip)}</button>`).join("\n    ")}
  </div>
  ${sections.join("\n")}
  <p class="foot">${written ? "Notes are written by AI from the linked sources. Tap a source to check it." : "Text from Wikipedia, available under CC BY-SA 4.0. Tap a source to read the full article."} Photos from Wikimedia Commons; tap a photo credit for its author and license.</p>
</main>
<script>
  document.querySelectorAll(".chips button").forEach(function (button) {
    button.addEventListener("click", function () {
      document.querySelectorAll(".chips button").forEach(function (b) { b.setAttribute("aria-pressed", String(b === button)); });
      document.querySelectorAll(".place").forEach(function (s) { s.hidden = s.id !== "place-" + button.dataset.place; });
      window.scrollTo(0, 0);
    });
  });
</script>
</body>
</html>
`;
writeFileSync(`${out}index.html`, html);
console.log("wrote", `${out}index.html`, `${Math.round(html.length / 1024)} KB,`, imageCount, "images");
