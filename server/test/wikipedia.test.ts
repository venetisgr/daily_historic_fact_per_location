import { describe, expect, it } from "vitest";
import { NominatimGeocoder, placeFromNominatim } from "../src/gather/geocode.js";
import { historyExcerpt, stripDirectionals, WikipediaGatherer } from "../src/gather/wikipedia.js";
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
  it("falls back to the town's history when the street has no article", async () => {
    const { sources } = await sourcesFor("tysons");
    expect(sources.some((s) => s.scope === "street")).toBe(false);
    expect(sources[0]).toMatchObject({ title: "Tysons, Virginia", scope: "city", origin: "named" });
    expect(sources[0]!.text).toContain("quiet rural intersection");
    expect(sources[0]!.text).toContain("Peach Grove");
  });

  it("does not mistake the town article for the street's article", async () => {
    const { sources } = await sourcesFor("tysons");
    expect(sources.filter((s) => s.title === "Tysons, Virginia")).toHaveLength(1);
  });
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

describe("stripDirectionals", () => {
  it.each([
    ["Constitution Avenue Northwest", "Constitution Avenue"],
    ["K Street NW", "K Street"],
    ["North Capitol Street", "Capitol Street"],
    ["West Street", "West Street"],
    ["Leesburg Pike", "Leesburg Pike"],
  ])("%s → %s", (input, expected) => expect(stripDirectionals(input)).toBe(expected));
});

describe("placeFromNominatim", () => {
  it("maps address parts and omits missing ones", () => {
    expect(placeFromNominatim({ road: "Main St", town: "Vienna", state: "Virginia" })).toEqual({
      street: "Main St",
      city: "Vienna",
      region: "Virginia",
    });
  });
});
