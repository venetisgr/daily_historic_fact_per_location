import { describe, expect, it } from "vitest";
import { groundNotes, unsupportedYears } from "../src/grounding.js";
import type { DraftNote, Source } from "../src/types.js";

const sources: Source[] = [
  {
    id: "S1",
    key: "a",
    scope: "street",
    origin: "named",
    title: "Constitution Avenue",
    url: "https://en.wikipedia.org/wiki/Constitution_Avenue",
    publisher: "Wikipedia",
    text: "It was originally known as B Street. It received its current name on February 26, 1931. The canal began operation in 1815.",
    images: [{ id: "I1", url: "https://u/full.jpg", thumbUrl: "https://u/thumb.jpg", pageUrl: "https://u/File:x" }],
  },
  {
    id: "S2",
    key: "b",
    scope: "city",
    origin: "named",
    title: "Tysons, Virginia",
    url: "https://en.wikipedia.org/wiki/Tysons,_Virginia",
    publisher: "Wikipedia",
    text: "As recently as the 1950s, Tysons was a quiet rural intersection. In 1963 contracts were awarded.",
    images: [{ id: "I2", url: "https://u/t.jpg", thumbUrl: "https://u/tt.jpg", pageUrl: "https://u/File:t" }],
  },
];

const draft = (over: Partial<DraftNote>): DraftNote => ({
  title: "From B Street to Constitution Avenue",
  body: "The avenue was originally known as B Street and took its present name in 1931.",
  era: "1931",
  scope: "street",
  sourceIds: ["S1"],
  imageId: null,
  ...over,
});

describe("groundNotes", () => {
  it("keeps a note whose sources and years check out, with links to those sources", async () => {
    const { notes, dropped } = await groundNotes([draft({ imageId: "I1" })], sources);
    expect(dropped).toEqual([]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      scope: "street",
      sources: [{ title: "Constitution Avenue", url: "https://en.wikipedia.org/wiki/Constitution_Avenue", publisher: "Wikipedia" }],
      image: { thumbUrl: "https://u/thumb.jpg", pageUrl: "https://u/File:x" },
    });
    expect(notes[0]!.id).toMatch(/^[0-9a-f]{16}$/);
  });

  it("drops a note that cites nothing it was given", async () => {
    const { notes, dropped } = await groundNotes([draft({ sourceIds: ["S9"] }), draft({ title: "Other", sourceIds: [] })], sources);
    expect(notes).toEqual([]);
    expect(dropped.map((d) => d.reason)).toEqual(["cites no supplied source", "cites no supplied source"]);
  });

  it("drops a note that mixes a real source with one that was never supplied", async () => {
    const { notes, dropped } = await groundNotes([draft({ sourceIds: ["S1", "S99"] })], sources);
    expect(notes).toEqual([]);
    expect(dropped[0]!.reason).toBe("cites a source that was not supplied");
  });

  it("will not badge a note as more local than its most local source", async () => {
    const { notes } = await groundNotes(
      [draft({ title: "A country crossroads", body: "Until the 1950s this was a quiet rural intersection with a few stores.", era: "1950s", scope: "street", sourceIds: ["S2"] })],
      sources,
    );
    expect(notes[0]!.scope).toBe("city");
    // A note may still be broader than its sources: a street source can back a city-level note.
    const broader = await groundNotes([draft({ scope: "city" })], sources);
    expect(broader.notes[0]!.scope).toBe("city");
  });

  it("drops a note stating a year its cited sources never mention", async () => {
    const { notes, dropped } = await groundNotes(
      [draft({ body: "The avenue was originally known as B Street and was renamed in 1934 after a long debate." })],
      sources,
    );
    expect(notes).toEqual([]);
    expect(dropped[0]!.reason).toContain("1934");
  });

  it("checks years against the cited sources only, not every source", async () => {
    // 1963 is in S2, but this note cites only S1.
    const { notes } = await groundNotes(
      [draft({ body: "The avenue was originally known as B Street until contracts were awarded in 1963." })],
      sources,
    );
    expect(notes).toEqual([]);
  });

  it("accepts a decade when the source has a year in that decade", async () => {
    const { notes } = await groundNotes(
      [draft({ title: "A country crossroads", body: "Until the 1960s this was a quiet rural intersection with a few stores.", era: "1950s-1960s", scope: "city", sourceIds: ["S2"] })],
      sources,
    );
    expect(notes).toHaveLength(1);
  });

  it("removes an image that does not belong to a cited source, keeping the note", async () => {
    const { notes } = await groundNotes([draft({ imageId: "I2" }), draft({ title: "Second", imageId: "I404" })], sources);
    expect(notes).toHaveLength(2);
    expect(notes.every((n) => n.image === undefined)).toBe(true);
  });

  it("drops duplicate titles and empty bodies", async () => {
    const { notes, dropped } = await groundNotes([draft({}), draft({}), draft({ title: "Blank", body: " " })], sources);
    expect(notes).toHaveLength(1);
    expect(dropped.map((d) => d.reason)).toEqual(["duplicate title", "empty or too short"]);
  });

  it("badges a note built from nearby landmarks by their distance, not the model's guess", async () => {
    const landmark: Source = { ...sources[0]!, id: "S3", key: "c", scope: "neighborhood", origin: "nearby", title: "A church", url: "https://en.wikipedia.org/wiki/A_church", text: "The church was built in 1863 on land chosen by its congregation.", images: [] };
    const { notes } = await groundNotes(
      [draft({ title: "A church", body: "The church was built in 1863 on land chosen by its congregation.", era: "1863", scope: "street", sourceIds: ["S3"] })],
      [...sources, landmark],
    );
    expect(notes[0]!.scope).toBe("neighborhood");
  });

  it("leads with the street's story, then the town's, then nearby landmarks; undated notes go last", async () => {
    const nearby: Source = { ...sources[0]!, id: "S3", key: "c", scope: "spot", origin: "nearby", title: "A statue", url: "https://en.wikipedia.org/wiki/A_statue", text: "The statue was dedicated in 1948 after years of fundraising.", images: [] };
    const { notes } = await groundNotes(
      [
        draft({ title: "Statue", body: "The statue was dedicated in 1948 after years of fundraising.", era: "1948", scope: "spot", sourceIds: ["S3"] }),
        draft({ title: "Street today", body: "The avenue was originally known as B Street and is a major road.", era: "Undated", sourceIds: ["S1"] }),
        draft({ title: "Town", body: "As recently as the 1950s this was a quiet rural intersection.", era: "1950s", scope: "city", sourceIds: ["S2"] }),
        draft({ title: "Street", sourceIds: ["S1"] }),
      ],
      [...sources, nearby],
    );
    expect(notes.map((n) => n.title)).toEqual(["Street", "Town", "Statue", "Street today"]);
  });

  it("gives the same note the same id every time", async () => {
    const a = await groundNotes([draft({})], sources);
    const b = await groundNotes([draft({})], sources);
    expect(a.notes[0]!.id).toBe(b.notes[0]!.id);
  });
});

describe("unsupportedYears", () => {
  it("ignores numbers that are not years", () => {
    expect(unsupportedYears("It is 60 feet wide and cost $7500.", "nothing")).toEqual([]);
  });
  it("flags only what is missing", () => {
    expect(unsupportedYears("Built 1815, rebuilt 1900, busy in the 1920s.", "began operation in 1815")).toEqual(["1900", "1920s"]);
  });
  it("reads '1800s' as the century, not the decade", () => {
    expect(unsupportedYears("In the mid-1800s it was farmland.", "A farm was established in 1851.")).toEqual([]);
    expect(unsupportedYears("By the early 1900s trolleys ran here.", "The trolley opened in 1923.")).toEqual([]);
    expect(unsupportedYears("In the 1800s it was farmland.", "A farm was established in 1751.")).toEqual(["1800s"]);
  });
  it("understands abbreviated decades and ranges in the source", () => {
    expect(unsupportedYears("It boomed in the 1960s.", "Growth came in the 1950s and '60s.")).toEqual([]);
    expect(unsupportedYears("Fighting ended in 1865.", "During the war of 1861–65 the town emptied.")).toEqual([]);
  });
  it("checks abbreviated decades and ranges in the note", () => {
    expect(unsupportedYears("It boomed in the 1950s and 60s.", "Growth came in the 1950s.")).toEqual(["1960s"]);
    expect(unsupportedYears("The war of 1861–65 emptied the town.", "The war began in 1861.")).toEqual(["1865"]);
  });
  it("does not invent a range from ordinary numbers", () => {
    expect(unsupportedYears("In 1931 and 12 years later it was widened.", "Renamed in 1931.")).toEqual([]);
    expect(unsupportedYears("Widened between 1925-1933.", "Lengthened and widened between 1925 and 1933.")).toEqual([]);
  });
  it("treats 1,500 and 1500 as the same number", () => {
    expect(unsupportedYears("The estate covered 1500 acres.", "It spanned 1,500 acres.")).toEqual([]);
    expect(unsupportedYears("The estate covered 1,500 acres.", "It spanned 1500 acres.")).toEqual([]);
  });
  it("a decade in the source does not prove an exact year in the note", () => {
    expect(unsupportedYears("It opened in 1950.", "It opened in the 1950s.")).toEqual(["1950"]);
  });
});
