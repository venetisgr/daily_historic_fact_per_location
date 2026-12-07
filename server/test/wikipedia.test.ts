import { describe, expect, it } from "vitest";
import { NominatimGeocoder, placeFromNominatim } from "../src/gather/geocode.js";
import { historyExcerpt, splitTitle, WikipediaGatherer } from "../src/gather/wikipedia.js";
import type { FetchLike } from "../src/types.js";
import { rankAndTrim } from "../src/rank.js";
import { loadFixture, replayFetch } from "./helpers.js";

async function sourcesFor(name: string) {
  const fixture = loadFixture(name);
  const fetch = replayFetch(fixture.responses);
  const place = await new NominatimGeocoder({ userAgent: "test", fetch }).reverse(fixture.point);
  const gathered = await new WikipediaGatherer({ userAgent: "test", fetch }).gather(fixture.point, place);
  return { place, sources: rankAndTrim(gathered) };
}

describe("reference location: Constitution Ave NW", () => {
  it("leads with the street's own article, then the city, then what is nearby", async () => {
    const { place, sources } = await sourcesFor("constitution-ave");
    expect(place.street).toBe("Constitution Avenue Northwest");
    expect(sources[0]).toMatchObject({ id: "S1", title: "Constitution Avenue", scope: "street", origin: "named" });
    expect(sources[1]).toMatchObject({ title: "Washington, D.C.", scope: "city", origin: "named" });
    expect(sources.slice(2).every((s) => s.origin === "nearby")).toBe(true);
  });

  it("carries the street's history, not just its description", async () => {
    const { sources } = await sourcesFor("constitution-ave");
    expect(sources[0]!.text).toContain("originally known as B Street");
    expect(sources[0]!.text).toContain("1931");
    expect(sources[0]!.text).toContain("Washington City Canal");
  });

  it("gives every image a unique id and a page where its credit is shown", async () => {
    const { sources } = await sourcesFor("constitution-ave");
    const images = sources.flatMap((s) => s.images);
    expect(images.length).toBeGreaterThan(3);
    expect(new Set(images.map((i) => i.id)).size).toBe(images.length);
    for (const img of images) expect(img.pageUrl).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\/File:/);
  });
});

describe("reference location: Tysons", () => {
  it("tells the town's story; the road's article has no history, so it is left out", async () => {
    const { sources } = await sourcesFor("tysons");
    // "Leesburg Pike" redirects to "Virginia State Route 7", which is a route
    // description with no history section.
    expect(sources.some((s) => s.scope === "street")).toBe(false);
    expect(sources[0]).toMatchObject({ title: "Tysons, Virginia", scope: "city", origin: "named" });
    expect(sources[0]!.text).toContain("quiet rural intersection");
    expect(sources[0]!.text).toContain("Peach Grove");
  });

  it("does not mistake the town article for the street's article", async () => {
    const { sources } = await sourcesFor("tysons");
    expect(sources.filter((s) => s.title === "Tysons, Virginia")).toHaveLength(1);
  });

  it("leaves two-sentence stubs out of what the storyteller sees", async () => {
    const { sources } = await sourcesFor("tysons");
    expect(sources.some((s) => s.title === "Tysons Corner Communications Tower")).toBe(false);
    expect(sources.some((s) => s.title === "Tysons Corner Center")).toBe(true);
  });
});

/** A tiny fake of the MediaWiki API: search hits, exact-title lookups and page text. */
function fakeWiki(opts: {
  search?: Array<{ pageid: number; title: string; coordinates?: [number, number]; disambiguation?: boolean }>;
  titles?: Array<{ pageid: number; title: string; coordinates?: [number, number] }>;
  text?: Record<number, string>;
}): { fetch: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const page = (p: { pageid: number; title: string; coordinates?: [number, number]; disambiguation?: boolean }, index?: number) => ({
    pageid: p.pageid,
    title: p.title,
    ...(index !== undefined ? { index } : {}),
    ...(p.coordinates ? { coordinates: [{ lat: p.coordinates[0], lon: p.coordinates[1] }] } : {}),
    ...(p.disambiguation ? { pageprops: { disambiguation: "" } } : {}),
  });
  const fetch: FetchLike = async (url) => {
    const q = new URL(url).searchParams;
    let pages: unknown[] = [];
    if (q.get("generator") === "search") {
      calls.push(`search:${q.get("gsrsearch")}`);
      pages = (opts.search ?? []).map((p, i) => page(p, i + 1));
    } else if (q.get("titles")) {
      calls.push(`titles:${q.get("titles")}`);
      pages = (opts.titles ?? []).map((p) => page(p));
    } else if (q.get("pageids")) {
      calls.push(`page:${q.get("pageids")}`);
      const id = Number(q.get("pageids"));
      pages = [{ pageid: id, title: "x", extract: opts.text?.[id] ?? "Some text about the place. ".repeat(10) }];
    }
    return new Response(JSON.stringify({ query: { pages } }), { status: 200 });
  };
  return { fetch, calls };
}

const HERE = { lat: 38.9, lon: -77.03 };
const DC = { city: "Washington", region: "District of Columbia" };
const lookup = (wiki: { fetch: FetchLike }, names: string[], scope: "street" | "neighborhood" | "city", place = DC, tryExactTitle = scope === "street") =>
  new WikipediaGatherer({ userAgent: "test", fetch: wiki.fetch }).article({
    names,
    context: place.city,
    point: HERE,
    maxDistanceM: 25_000,
    scope,
    place,
    tryExactTitle,
  });

describe("matching a place name to its article", () => {
  it("rejects titles that merely contain the name", async () => {
    const wiki = fakeWiki({ search: [{ pageid: 1, title: "State Street Historic District", coordinates: [38.9, -77.03] }] });
    expect(await lookup(wiki, ["E Street"], "street")).toBeNull();
    const uni = fakeWiki({ search: [{ pageid: 2, title: "Georgetown University", coordinates: [38.9, -77.07] }] });
    expect(await lookup(uni, ["Georgetown"], "neighborhood")).toBeNull();
  });

  it("accepts the name with a qualifier, when geotagged nearby", async () => {
    const wiki = fakeWiki({ search: [{ pageid: 3, title: "Georgetown (Washington, D.C.)", coordinates: [38.905, -77.065] }] });
    expect(await lookup(wiki, ["Georgetown"], "neighborhood")).toMatchObject({ scope: "neighborhood", key: "enwiki:3" });
  });

  it("rejects the right name in the wrong place", async () => {
    const far = fakeWiki({ search: [{ pageid: 4, title: "Main Street (Houston)", coordinates: [29.76, -95.36] }] });
    expect(await lookup(far, ["Main Street"], "street", DC, false)).toBeNull();
  });

  it("without coordinates, needs the qualifier to name this place as a whole word", async () => {
    const generic = fakeWiki({ search: [{ pageid: 5, title: "Main Street" }] });
    expect(await lookup(generic, ["Main Street"], "street", DC, false)).toBeNull();

    const vancouver = fakeWiki({ search: [{ pageid: 6, title: "Main Street (Vancouver)" }] });
    expect(await lookup(vancouver, ["Main Street"], "street", { city: "Vienna", region: "VA" }, false)).toBeNull();

    const local = fakeWiki({ search: [{ pageid: 7, title: "7th Street (Washington, D.C.)" }] });
    expect(await lookup(local, ["7th Street"], "street", DC, false)).toMatchObject({ key: "enwiki:7" });
  });

  it("skips disambiguation pages", async () => {
    const wiki = fakeWiki({ search: [{ pageid: 8, title: "Constitution Avenue", coordinates: [38.9, -77.03], disambiguation: true }] });
    expect(await lookup(wiki, ["Constitution Avenue"], "street", DC, false)).toBeNull();
  });

  it("makes no request for a name it cannot spell in Latin letters", async () => {
    const wiki = fakeWiki({ search: [{ pageid: 9, title: "Moscow", coordinates: [38.9, -77.03] }] });
    expect(await lookup(wiki, ["Тверская улица"], "street")).toBeNull();
    expect(wiki.calls).toEqual([]);
  });

  it("folds accents when comparing", async () => {
    const wiki = fakeWiki({ search: [{ pageid: 10, title: "Zurich", coordinates: [38.9, -77.03] }] });
    expect(await lookup(wiki, ["Zürich"], "city")).toMatchObject({ key: "enwiki:10" });
  });

  it("follows a redirect only when the target mentions this town and has history to offer", async () => {
    const alias = { titles: [{ pageid: 11, title: "State Route 7" }] };
    const history = "Lead about the route.\n\n== History ==\nThe turnpike through Washington was chartered in 1809 and finished years later.\n";
    const good = fakeWiki({ ...alias, text: { 11: history } });
    const found = await lookup(good, ["Leesburg Pike"], "street");
    expect(found).toMatchObject({ scope: "street", key: "enwiki:11" });
    expect(found!.text).toContain("chartered in 1809");

    const elsewhere = fakeWiki({ ...alias, text: { 11: history.replace("Washington", "Springfield") } });
    expect(await lookup(elsewhere, ["Leesburg Pike"], "street")).toBeNull();

    const noHistory = fakeWiki({ ...alias, text: { 11: "The route passes through Washington.\n\n== Route description ==\nIt runs east through Washington to the river.\n" } });
    expect(await lookup(noHistory, ["Leesburg Pike"], "street")).toBeNull();
  });

  it("does not treat an exact-title hit with no coordinates as proof", async () => {
    // "Main Street" exists as a general article; it is not this Main Street.
    const wiki = fakeWiki({ titles: [{ pageid: 12, title: "Main Street" }], text: { 12: "Washington has one. ".repeat(10) } });
    expect(await lookup(wiki, ["Main Street"], "street")).toBeNull();
  });

  it("only streets try the exact-title lookup", async () => {
    const wiki = fakeWiki({ titles: [{ pageid: 13, title: "Somewhere Else", coordinates: [38.9, -77.03] }] });
    expect(await lookup(wiki, ["Foggy Bottom"], "neighborhood")).toBeNull();
    expect(wiki.calls.some((c) => c.startsWith("titles:"))).toBe(false);
  });
});

describe("splitTitle", () => {
  it.each([
    ["Tysons, Virginia", "tysons", "virginia"],
    ["7th Street (Washington, D.C.)", "7th street", "washington d c"],
    ["Constitution Avenue", "constitution avenue", ""],
    ["Beacon Hill, Boston", "beacon hill", "boston"],
  ])("%s", (title, core, qualifier) => expect(splitTitle(title)).toEqual({ core, qualifier }));
});

describe("historyExcerpt", () => {
  const article = [
    "Lead paragraph about the town.",
    "",
    "== History ==",
    "It began as a mill.",
    "=== 19th century ===",
    "A railway arrived in 1855.",
    "== Demographics ==",
    "Population 12,000.",
    "== Etymology ==",
    "Named for a miller.",
    "== References ==",
    "1. A book.",
  ].join("\n");

  it("keeps the lead, history sections and their subsections; drops the rest", () => {
    const out = historyExcerpt(article, 5000);
    expect(out).toContain("Lead paragraph");
    expect(out).toContain("It began as a mill.");
    expect(out).toContain("A railway arrived in 1855.");
    expect(out).toContain("Named for a miller.");
    expect(out).not.toContain("Population 12,000");
    expect(out).not.toContain("A book");
  });

  it("falls back to the article body when no section is about history", () => {
    const out = historyExcerpt("Lead.\n\n== Design ==\nBuilt of granite in 1902.\n== References ==\nx", 5000);
    expect(out).toContain("Built of granite in 1902.");
    expect(out).not.toContain("References");
  });

  it("respects the character budget", () => {
    expect(historyExcerpt(`${"A sentence. ".repeat(2000)}\n== History ==\n${"B sentence. ".repeat(2000)}`, 1000).length).toBeLessThanOrEqual(1000);
  });
});

describe("county fallback", () => {
  it("looks up the county only when no town or neighbourhood article was found", async () => {
    const rural = fakeWiki({ search: [{ pageid: 20, title: "Barton County, Kansas", coordinates: [38.48, -98.75] }], text: { 20: "Lead.\n\n== History ==\nThe county was organized in 1872 and named for Clara Barton.\n" } });
    const gatherer = new WikipediaGatherer({ userAgent: "test", fetch: rural.fetch });
    const sources = await gatherer.gather({ lat: 38.5, lon: -98.5 }, { street: "Northeast 150 Avenue", city: "Farhman", county: "Barton County", region: "Kansas" });
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({ title: "x", scope: "region", origin: "named" });
    expect(rural.calls).toContain("search:Barton County Kansas");

    const town = fakeWiki({ search: [{ pageid: 21, title: "Marfa, Texas", coordinates: [30.31, -104.02] }] });
    await new WikipediaGatherer({ userAgent: "test", fetch: town.fetch }).gather({ lat: 30.3095, lon: -104.0206 }, { city: "Marfa", county: "Presidio County", region: "Texas" });
    expect(town.calls.some((c) => c.includes("Presidio County"))).toBe(false);
  });
});

describe("placeFromNominatim", () => {
  it("ignores footway names and administrative units", () => {
    expect(placeFromNominatim({ footway: "B1F", suburb: "Manhattan Community Board 5", neighbourhood: "", city: "New York" })).toEqual({ city: "New York" });
    expect(placeFromNominatim({ road: "7th Avenue", suburb: "Manhattan Community Board 5", quarter: "Theater District", city: "New York" })).toEqual({
      street: "7th Avenue",
      neighborhood: "Theater District",
      city: "New York",
    });
  });

  it("maps address parts and omits missing ones", () => {
    expect(placeFromNominatim({ road: "Main St", town: "Vienna", state: "Virginia" })).toEqual({
      street: "Main St",
      city: "Vienna",
      region: "Virginia",
    });
  });
});
