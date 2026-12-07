import { describe, expect, it } from "vitest";
import { rankAndTrim } from "../src/rank.js";
import type { Source } from "../src/types.js";

const src = (over: Partial<Source>): Source => ({
  id: "",
  key: over.title ?? "k",
  scope: "spot",
  origin: "nearby",
  title: "T",
  url: "https://example.org/t",
  publisher: "Wikipedia",
  text: "x".repeat(500),
  images: [],
  ...over,
});

describe("rankAndTrim", () => {
  it("never lets nearby articles crowd out the street and city", () => {
    const nearby = Array.from({ length: 20 }, (_, i) => src({ title: `Building ${i}`, distanceM: i * 10 }));
    const out = rankAndTrim([
      ...nearby,
      src({ title: "City", scope: "city", origin: "named" }),
      src({ title: "Street", scope: "street", origin: "named" }),
    ]);
    expect(out.slice(0, 2).map((s) => s.title)).toEqual(["Street", "City"]);
    expect(out).toHaveLength(2 + 8);
    expect(out[2]!.title).toBe("Building 0");
  });

  it("merges duplicates, letting the named lookup decide scope and text", () => {
    const out = rankAndTrim([
      src({ key: "a", title: "Town", scope: "spot", origin: "nearby", text: "intro ".repeat(30), distanceM: 120 }),
      src({ key: "a", title: "Town", scope: "city", origin: "named", text: "history ".repeat(100) }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ scope: "city", origin: "named", distanceM: 120 });
    expect(out[0]!.text).toContain("history");
  });

  it("leaves out nearby stubs but keeps a short named article", () => {
    const out = rankAndTrim([
      src({ title: "Stub tower", text: "It is a tower. ".repeat(15), distanceM: 5 }),
      src({ title: "Hamlet", scope: "city", origin: "named", text: "A hamlet founded in 1801 by millers. ".repeat(4) }),
    ]);
    expect(out.map((s) => s.title)).toEqual(["Hamlet"]);
  });

  it("assigns sequential source and image ids", () => {
    const img = { id: "", url: "https://e.org/a.jpg", thumbUrl: "https://e.org/a.jpg", pageUrl: "https://e.org/a" };
    const out = rankAndTrim([src({ title: "A", distanceM: 1, images: [img] }), src({ title: "B", distanceM: 2, images: [img] })]);
    expect(out.map((s) => s.id)).toEqual(["S1", "S2"]);
    expect(out.flatMap((s) => s.images.map((i) => i.id))).toEqual(["I1", "I2"]);
  });

  it("stays within the character budget and drops near-empty sources", () => {
    const out = rankAndTrim(
      [src({ title: "A", text: "y".repeat(5000), distanceM: 1 }), src({ title: "B", text: "z".repeat(5000), distanceM: 2 }), src({ title: "C", text: "tiny" })],
      { maxChars: 6000 },
    );
    expect(out.map((s) => s.title)).toEqual(["A", "B"]);
    expect(out.reduce((n, s) => n + s.text.length, 0)).toBeLessThanOrEqual(6000);
  });
});
