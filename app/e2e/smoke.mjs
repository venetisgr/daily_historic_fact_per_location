/**
 * Browser smoke test of the web build against the replay server.
 *   1. `npx tsx scripts/replay-server.ts` in server/
 *   2. `EXPO_PUBLIC_API_URL=http://localhost:8787 npx expo export --platform web` in app/
 *   3. `node e2e/smoke.mjs [screenshot-dir]`
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const dist = new URL("../dist/", import.meta.url).pathname;
const shots = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".ico": "image/x-icon", ".png": "image/png", ".css": "text/css" };

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  const file = join(dist, path === "/" ? "index.html" : path);
  try {
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(await readFile(file));
  } catch {
    res.writeHead(200, { "content-type": "text/html" }).end(await readFile(join(dist, "index.html")));
  }
});
await new Promise((r) => server.listen(4173, r));

const failures = [];
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures.push(name);
};

/** Waits for every <img> on the page to settle and reports how many rendered. */
const imagesLoaded = (page) =>
  page.evaluate(async () => {
    const imgs = [...document.querySelectorAll("img")];
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r))))));
    return { total: imgs.length, ok: imgs.filter((i) => i.naturalWidth > 0).length };
  });

const browser = await chromium.launch();
try {
  // --- Standing on Constitution Ave: location granted -------------------
  const ctx = await browser.newContext({
    ...devices["iPhone 14"],
    geolocation: { latitude: 38.8921, longitude: -77.026 },
    permissions: ["geolocation"],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto("http://localhost:4173/");
  await page.getByTestId("note-card").first().waitFor({ timeout: 20_000 });
  check("uses the device location and names the street", (await page.getByTestId("place-label").innerText()) === "Constitution Avenue Northwest");
  const cards = await page.getByTestId("note-card").count();
  check("shows at least three notes", cards >= 3, `${cards} notes`);
  const firstCard = page.getByTestId("note-card").first();
  check("first note is the street's own story", (await firstCard.innerText()).includes("B Street"));
  check("first note is badged as this street", (await firstCard.innerText()).toUpperCase().includes("THIS STREET"));
  const sources = await page.getByTestId("note-source").count();
  check("every note shows a source", sources >= cards, `${sources} source links`);
  const loaded = await imagesLoaded(page);
  check("photos load", loaded.total > 0 && loaded.ok === loaded.total, `${loaded.ok}/${loaded.total}`);
  if (shots) await page.screenshot({ path: join(shots, "constitution-ave.png") });
  await page.getByTestId("refresh").click();
  await page.getByTestId("note-card").first().waitFor({ timeout: 20_000 });
  check("refresh takes a new fix and reloads", (await page.getByTestId("place-label").innerText()) === "Constitution Avenue Northwest");

  // --- Typing coordinates for Tysons -----------------------------------
  await page.getByTestId("picker-toggle").click();
  await page.getByTestId("coord-input").fill("not a place");
  await page.getByTestId("coord-go").click();
  check("rejects coordinates that make no sense", await page.getByText("Enter latitude, longitude").isVisible());
  await page.getByTestId("coord-input").fill("38.9187, -77.2311");
  await page.getByTestId("coord-go").click();
  await page.getByText("Leesburg Pike").first().waitFor({ timeout: 20_000 });
  const tysonsCards = await page.getByTestId("note-card").allInnerTexts();
  check("Tysons leads with the street, found under its other name", tysonsCards[0].includes("Virginia State Route 7") && tysonsCards[0].toUpperCase().includes("THIS STREET"));
  check("Tysons tells the town's history", tysonsCards.some((t) => t.includes("Peach Grove") && t.toUpperCase().includes("THIS TOWN")));
  check("header shows the street over the town", (await page.getByTestId("place-label").innerText()) === "Leesburg Pike" && (await page.getByText("Tysons, Virginia").first().isVisible()));
  const tysonsImages = await imagesLoaded(page);
  check("Tysons photos load", tysonsImages.ok === tysonsImages.total, `${tysonsImages.ok}/${tysonsImages.total}`);
  await page.waitForTimeout(400);
  if (shots) await page.screenshot({ path: join(shots, "tysons.png") });

  // --- A place with no recorded data: the error state -------------------
  await page.getByTestId("coord-input").fill("10, 10");
  await page.getByTestId("coord-go").click();
  await page.getByTestId("error").waitFor({ timeout: 20_000 });
  check("shows a readable error with a retry button", await page.getByRole("button", { name: "Try again" }).isVisible());
  check("no uncaught page errors", errors.filter((e) => !e.includes("503")).length === 0, errors.slice(0, 2).join(" | "));
  await ctx.close();

  // --- Location permission refused --------------------------------------
  const denied = await browser.newContext({ ...devices["iPhone 14"], permissions: [] });
  const page2 = await denied.newPage();
  await page2.goto("http://localhost:4173/");
  await page2.getByText("Where are you?").waitFor({ timeout: 20_000 });
  check("explains itself when location is refused and offers manual entry", await page2.getByTestId("coord-input").isVisible());
  if (shots) await page2.screenshot({ path: join(shots, "location-denied.png") });
  await denied.close();
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed");
