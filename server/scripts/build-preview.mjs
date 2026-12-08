/**
 * Builds a self-contained page (preview/index.html + photos) from a
 * try-areas.mjs results file: every place tried, the notes it got, and what
 * the run showed. It is a snapshot for sharing; the live app is the real thing.
 *   node scripts/build-preview.mjs <results.json> <live-url>
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const results = JSON.parse(readFileSync(process.argv[2], "utf8"));
const liveUrl = process.argv[3] ?? "https://here-before.herebefore.workers.dev";
const out = new URL("../../preview/", import.meta.url).pathname;
rmSync(`${out}img`, { recursive: true, force: true });
mkdirSync(`${out}img`, { recursive: true });

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SCOPE = { spot: "Right here", street: "This street", neighborhood: "Nearby", city: "This town", region: "This region" };
const GROUPS = [
  ["Where it started", ["reference place"]],
  ["US cities", ["dense city", "city neighborhood", "historic town", "campus", "beach district"]],
  ["Suburbs and small towns", ["inner suburb", "suburb", "ordinary suburb", "new edge suburb", "small town", "small historic town"]],
  ["Rural and remote", ["rural", "highway, remote", "national park", "nowhere"]],
  ["Outside the US", ["non-US, English", "non-US, accented names", "non-US, non-Latin names", "non-US, ancient"]],
];
const groupOf = (kind) => GROUPS.find(([, kinds]) => kinds.includes(kind))?.[0] ?? "Other";
const ordered = GROUPS.flatMap(([g]) => results.filter((r) => groupOf(r.kind) === g));
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// --- photos: fetch a small rendition, one at a time, and skip any that fail
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let imageCount = 0;
async function saveImage(url) {
  for (const candidate of [url.replace(/\/\d+px-/, "/500px-"), url]) {
    try {
      const res = await fetch(candidate, { headers: { "User-Agent": "HereBefore/0.1 (location history notes app; preview build)" } });
      await sleep(350);
      if (!res.ok) continue;
      const raw = `${out}img/${++imageCount}.raw`;
      writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
      return imageCount;
    } catch {
      // try the next candidate
    }
  }
  return null;
}
const imageOf = new Map();
for (const r of ordered) for (const note of r.data?.notes ?? []) if (note.image) imageOf.set(note, await saveImage(note.image.thumbUrl));

// Convert everything to small JPEGs; drop any file that cannot be read.
execFileSync("python3", ["-c", `
import glob, os
from PIL import Image
for f in glob.glob(${JSON.stringify(`${out}img/*.raw`)}):
    try:
        im = Image.open(f).convert("RGB")
        if im.width > 560:
            im = im.resize((560, round(im.height * 560 / im.width)), Image.LANCZOS)
        im.save(f[:-4] + ".jpg", "JPEG", quality=74, optimize=True, progressive=True)
    except Exception:
        pass
    os.remove(f)
`]);

// --- page
const withNotes = ordered.filter((r) => (r.data?.notes ?? []).length > 0);
const totalNotes = ordered.reduce((n, r) => n + (r.data?.notes ?? []).length, 0);
const times = ordered.map((r) => Number(r.seconds)).sort((a, b) => a - b);
const median = times[Math.floor(times.length / 2)];
const tried = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

const sections = ordered.map((r, i) => {
  const place = r.data?.place ?? {};
  const names = [place.street, place.neighborhood, place.city, place.region].filter((v, n, all) => v && all.indexOf(v) === n);
  const notes = r.data?.notes ?? [];
  const cards = notes.map((note) => {
    const n = imageOf.get(note);
    const img = n && existsSync(`${out}img/${n}.jpg`) ? `img/${n}.jpg` : null;
    return `
      <article class="card">
        ${img ? `<figure><img src="${img}" alt="Photo for ${esc(note.title)}" loading="lazy"><a class="credit" href="${esc(note.image.pageUrl)}">Photo via Wikimedia · credit &amp; license ↗</a></figure>` : ""}
        <div class="body">
          <div class="meta"><span class="era">${esc(note.era)}</span><span class="badge">${SCOPE[note.scope]}</span></div>
          <h3>${esc(note.title)}</h3>
          <p>${esc(note.body)}</p>
          <div class="sources">${note.sources.map((s) => `<span>${esc(s.publisher)}: <a href="${esc(s.url)}">${esc(s.title)}</a> ↗</span>`).join("")}</div>
        </div>
      </article>`;
  });
  return `
    <section class="place" id="place-${slug(r.name)}" data-index="${i}"${i ? " hidden" : ""}>
      <header class="where">
        <p class="youare">${place.street ? "You are on" : "You are in"}</p>
        <h2>${esc(names[0] ?? place.label ?? r.name)}</h2>
        ${names.length > 1 ? `<p class="sub">${esc(names.slice(1, 3).join(", "))}</p>` : ""}
        <p class="run">${esc(r.kind === "reference place" ? "original example" : r.kind)} · ${notes.length} ${notes.length === 1 ? "note" : "notes"} · answered in ${esc(r.seconds)} s · ${Number(r.lat).toFixed(4)}, ${Number(r.lon).toFixed(4)}</p>
      </header>
      ${cards.join("\n") || `<p class="empty">Nothing reliable is written about this exact area yet.</p>`}
    </section>`;
});

const options = GROUPS.map(([g]) => {
  const items = ordered.map((r, i) => [r, i]).filter(([r]) => groupOf(r.kind) === g);
  return items.length ? `<optgroup label="${esc(g)}">${items.map(([r, i]) => `<option value="${i}">${esc(r.name)}</option>`).join("")}</optgroup>` : "";
}).join("\n        ");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Here Before Preview</title>
<style>
  :root {
    /* Layout: one phone-width column. Run summary, a place picker, that place's note cards, then what the run showed. Mirrors the app's theme. */
    --paper: #F4EFE6; --card: #FBF8F2; --ink: #1F1B16; --ink-soft: #5B5247; --ink-faint: #736A5C;
    --rule: #DDD3C2; --accent: #8A2B1D; --accent-soft: #EFE0D8;
    --serif: Georgia, "Iowan Old Style", "Times New Roman", serif;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    --mono: ui-monospace, Menlo, Consolas, monospace;
    color-scheme: light;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { background: var(--paper); color: var(--ink); font-family: var(--serif); -webkit-text-size-adjust: 100%; }
  main { max-width: 480px; margin: 0 auto; padding: 24px 16px 56px; display: flex; flex-direction: column; gap: 20px; }
  a { color: var(--accent); }
  a:focus-visible, button:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .brand { font: 700 12px/1 var(--sans); letter-spacing: 2.4px; color: var(--accent); margin: 0; }
  h1 { font-size: 30px; line-height: 1.15; margin: 0; text-wrap: balance; }
  .lede { font: 15px/1.5 var(--sans); color: var(--ink-soft); margin: 0; }
  .intro { display: flex; flex-direction: column; gap: 10px; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0; padding: 0; list-style: none; }
  .stats li { background: var(--card); border: 1px solid var(--rule); border-radius: 12px; padding: 10px 12px; }
  .stats b { display: block; font: 700 24px/1.1 var(--serif); font-variant-numeric: tabular-nums; }
  .stats span { font: 12px/1.3 var(--sans); color: var(--ink-soft); }
  .live { align-self: flex-start; font: 600 15px/1 var(--sans); color: #fff; background: var(--accent); border-radius: 10px; padding: 13px 16px; text-decoration: none; }
  .picker { display: flex; flex-direction: column; gap: 8px; padding-top: 16px; border-top: 1px solid var(--rule); }
  .picker label { font: 600 12px/1 var(--sans); letter-spacing: .6px; text-transform: uppercase; color: var(--ink-soft); }
  .picker-row { display: flex; gap: 8px; }
  select { flex: 1; min-width: 0; min-height: 44px; font: 16px/1.2 var(--sans); color: var(--ink); background: var(--card); border: 1px solid var(--rule); border-radius: 10px; padding: 0 10px; }
  .step { min-width: 44px; min-height: 44px; font: 600 18px/1 var(--sans); color: var(--accent); background: var(--card); border: 1px solid var(--rule); border-radius: 10px; cursor: pointer; }
  .place { display: flex; flex-direction: column; gap: 16px; }
  .place[hidden] { display: none; }
  .youare { font-style: italic; font-size: 16px; color: var(--ink-soft); margin: 0 0 2px; }
  h2 { font-size: 32px; line-height: 1.15; margin: 0; text-wrap: balance; overflow-wrap: anywhere; }
  .sub { font: 15px/1.4 var(--sans); color: var(--ink-soft); margin: 6px 0 0; }
  .run { font: 12px/1.5 var(--mono); color: var(--ink-faint); margin: 8px 0 0; }
  .card { background: var(--card); border: 1px solid var(--rule); border-radius: 14px; overflow: hidden; }
  figure { margin: 0; position: relative; background: var(--rule); }
  figure img { display: block; width: 100%; max-width: 100%; aspect-ratio: 16 / 10; object-fit: cover; }
  .credit { position: absolute; right: 8px; bottom: 8px; font: 11px/1 var(--sans); color: #fff; background: rgba(31,27,22,.72); border-radius: 6px; padding: 5px 8px; text-decoration: none; }
  .body { padding: 14px 16px 16px; }
  .meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
  .era { font-style: italic; font-size: 15px; color: var(--accent); }
  .badge { font: 600 11px/1 var(--sans); letter-spacing: .6px; text-transform: uppercase; color: var(--accent); background: var(--accent-soft); border-radius: 999px; padding: 5px 10px; white-space: nowrap; }
  h3 { font-size: 21px; line-height: 1.25; margin: 0 0 8px; text-wrap: balance; }
  .body p, .empty { font-size: 17px; line-height: 1.53; margin: 0; overflow-wrap: anywhere; }
  .sources { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--rule); font: 13px/1.4 var(--sans); color: var(--ink-soft); }
  .findings { display: flex; flex-direction: column; gap: 14px; padding-top: 20px; border-top: 1px solid var(--rule); }
  .findings h2 { font-size: 26px; }
  .findings h4 { font: 600 12px/1 var(--sans); letter-spacing: .6px; text-transform: uppercase; color: var(--accent); margin: 6px 0 0; }
  .findings ul { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; font: 15px/1.5 var(--sans); color: var(--ink); }
  .findings li b { font-weight: 600; }
  .foot { font: 12px/1.5 var(--sans); color: var(--ink-faint); margin: 0; }
</style>
</head>
<body>
<main>
  <div class="intro">
    <p class="brand">HERE BEFORE</p>
    <h1>${ordered.length} places, tried on the live app</h1>
    <p class="lede">Each place below was looked up on the live app on ${esc(tried)}. Pick one to read exactly what it said. This page is a saved copy; the live app uses your own location.</p>
    <ul class="stats">
      <li><b>${withNotes.length} of ${ordered.length}</b><span>places returned notes</span></li>
      <li><b>${totalNotes}</b><span>notes written</span></li>
      <li><b>${median} s</b><span>typical wait</span></li>
    </ul>
    <a class="live" href="${esc(liveUrl)}">Open the live app ↗</a>
  </div>

  <div class="picker">
    <label for="place-select">Place</label>
    <div class="picker-row">
      <button type="button" class="step" id="prev-place" aria-label="Previous place">‹</button>
      <select id="place-select">
        ${options}
      </select>
      <button type="button" class="step" id="next-place" aria-label="Next place">›</button>
    </div>
  </div>
  ${sections.join("\n")}

  <section class="findings" id="findings">
    <h2>What the run showed</h2>
    <h4>Fixed because of it</h4>
    <ul>
      <li><b>Farmland had nothing to say.</b> With no town article, central Kansas came back empty. It now falls back to the county's history.</li>
      <li><b>Wrong article for a street.</b> A street could be matched to a different place with a similar name. A name now has to match the article's title, and when unsure the app says nothing.</li>
      <li><b>Roads filed under another name.</b> Leesburg Pike is Virginia State Route 7. The app follows that link, and uses the article only if it has a history section.</li>
      <li><b>Odd place names.</b> New York showed "Manhattan Community Board 5" as the neighborhood. Administrative names are skipped now.</li>
      <li><b>Street sections.</b> "O'Connell Street Lower" missed the street's own article. It finds it now.</li>
      <li><b>Wrong badges.</b> A note about a nearby landmark could be labeled "This street". The badge now comes from the landmark's real distance.</li>
      <li><b>Headlines that overstated.</b> One said a street was "once named for Jefferson" when the note itself said it nearly was. Headlines must now be literal, and in this run they read plainly.</li>
      <li><b>Stub articles.</b> Two-sentence articles tempted the writer to pad from memory, so they are no longer used.</li>
    </ul>
    <h4>Still rough</h4>
    <ul>
      <li><b>Web place names can be strange.</b> Tokyo shows the street as "B1F". iPhones use Apple's place names instead, which have not been tested yet.</li>
      <li><b>Thin places get thin history.</b> Where little is written, notes lean on recent events.</li>
      <li><b>Undated notes still appear.</b> They are sorted last, and some describe the present more than the past.</li>
      <li><b>Not tried on a real iPhone yet.</b> Every run so far was in a simulated phone browser.</li>
    </ul>
    <h4>How accuracy was checked</h4>
    <ul>
      <li>Every note links to its source, and the app drops any note that cites a source it was not given or states a year its sources never mention.</li>
      <li>About 40 specific claims from Tysons, Constitution Avenue, Fairfax and rural Kansas were checked by hand against the source text. All were supported.</li>
      <li>That is a sample, not a measurement. A scored accuracy check across all these places is the next piece of work.</li>
    </ul>
  </section>

  <p class="foot">Notes are written by AI from the linked sources. Tap a source to check it. Photos from Wikimedia Commons; tap a photo credit for its author and license.</p>
</main>
<script>
  (function () {
    var select = document.getElementById("place-select");
    var places = Array.prototype.slice.call(document.querySelectorAll(".place"));
    function show(index) {
      var i = (index + places.length) % places.length;
      places.forEach(function (s, n) { s.hidden = n !== i; });
      select.value = String(i);
    }
    select.addEventListener("change", function () { show(Number(select.value)); });
    document.getElementById("prev-place").addEventListener("click", function () { show(Number(select.value) - 1); });
    document.getElementById("next-place").addEventListener("click", function () { show(Number(select.value) + 1); });
  })();
</script>
</body>
</html>
`;
writeFileSync(`${out}index.html`, html);
console.log(`wrote preview/index.html: ${ordered.length} places, ${totalNotes} notes, ${imageCount} photos fetched, ${Math.round(html.length / 1024)} KB`);
