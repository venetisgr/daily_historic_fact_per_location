import { describe, expect, it } from "vitest";
import { NotesResponseSchema } from "@herebefore/shared";
import { createApp } from "../src/app.js";
import { NominatimGeocoder } from "../src/gather/geocode.js";
import { WikipediaGatherer } from "../src/gather/wikipedia.js";
import type { PipelineDeps } from "../src/pipeline.js";
import { buildUserMessage } from "../src/storyteller.js";
import { SourceUnavailableError, StorytellerError, type DraftNote, type Source, type Storyteller } from "../src/types.js";
import { loadFixture, replayFetch } from "./helpers.js";

/** Stands in for Claude: one honest note per named source, plus two bad ones the gate must catch. */
class FakeStoryteller implements Storyteller {
  seen: Source[] = [];
  async write(_place: unknown, sources: Source[]): Promise<DraftNote[]> {
    this.seen = sources;
    const good = sources
      .filter((s) => s.origin === "named")
      .map((s) => ({
        title: `About ${s.title}`,
        body: `${s.text.split(". ")[0]}. This sentence adds nothing new to it.`,
        era: "Undated",
        scope: s.scope,
        sourceIds: [s.id],
        imageId: s.images[0]?.id ?? null,
      }));
    return [
      ...good,
      { title: "Invented source", body: "Something that cites a source that was never supplied to it.", era: "Undated", scope: "spot", sourceIds: ["S99"], imageId: null },
      { title: "Invented date", body: "A grand fair was supposedly held on this very spot in 1777.", era: "1777", scope: "spot", sourceIds: [sources[0]!.id], imageId: null },
    ];
  }
}

function depsFor(name: string, storyteller: Storyteller = new FakeStoryteller()): { deps: PipelineDeps; point: { lat: number; lon: number } } {
  const fixture = loadFixture(name);
  const fetch = replayFetch(fixture.responses);
  return {
    point: fixture.point,
    deps: {
      geocoder: new NominatimGeocoder({ userAgent: "test", fetch }),
      gatherers: [new WikipediaGatherer({ userAgent: "test", fetch })],
      storyteller,
      now: () => new Date("2026-12-07T00:00:00Z"),
    },
  };
}

const post = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request("/v1/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("POST /v1/notes", () => {
  it("returns grounded notes for Constitution Ave and filters out the invented ones", async () => {
    const { deps, point } = depsFor("constitution-ave");
    const res = await post(createApp(deps), point);
    expect(res.status).toBe(200);
    const data = NotesResponseSchema.parse(await res.json());
    expect(data.status).toBe("ok");
    expect(data.place.label).toBe("Constitution Avenue Northwest, Washington, District of Columbia");
    expect(data.notes.map((n) => n.title)).toEqual(["About Constitution Avenue", "About Washington, D.C."]);
    expect(data.notes[0]).toMatchObject({ scope: "street", sources: [{ url: "https://en.wikipedia.org/wiki/Constitution_Avenue" }] });
    expect(data.notes[0]!.image?.thumbUrl).toMatch(/^https:\/\/(thumb|upload)\.wikimedia\.org\//);
  });

  it("returns the town's story for Tysons", async () => {
    const { deps, point } = depsFor("tysons");
    const data = NotesResponseSchema.parse(await (await post(createApp(deps), point)).json());
    expect(data.notes.map((n) => n.title)).toEqual(["About Tysons, Virginia"]);
    expect(data.notes[0]!.scope).toBe("city");
  });

  it("puts notes the device has not shown yet first", async () => {
    const { deps, point } = depsFor("constitution-ave");
    const app = createApp(deps);
    const first = NotesResponseSchema.parse(await (await post(app, point)).json());
    const again = NotesResponseSchema.parse(await (await post(app, { ...point, seen: [first.notes[0]!.id] })).json());
    expect(again.notes.map((n) => n.id)).toEqual([first.notes[1]!.id, first.notes[0]!.id]);
  });

  it("says so honestly when nothing survives", async () => {
    const { deps, point } = depsFor("tysons", { write: async () => [] });
    const data = NotesResponseSchema.parse(await (await post(createApp(deps), point)).json());
    expect(data).toMatchObject({ status: "empty", notes: [] });
  });

  it("rejects malformed requests", async () => {
    const app = createApp(depsFor("tysons").deps);
    expect((await post(app, { lat: 123, lon: 0 })).status).toBe(400);
    expect((await post(app, { lat: "38", lon: -77 })).status).toBe(400);
    const res = await app.request("/v1/notes", { method: "POST", body: "not json" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "bad_request" } });
  });

  it("maps a busy source to 503 with Retry-After, and a storyteller failure to 502", async () => {
    const { deps, point } = depsFor("tysons");
    const busy = createApp({ ...deps, gatherers: [{ gather: async () => { throw new SourceUnavailableError("Wikipedia", 429, 36); } }] });
    const r1 = await post(busy, point);
    expect(r1.status).toBe(503);
    expect(r1.headers.get("retry-after")).toBe("36");
    expect(await r1.json()).toMatchObject({ error: { code: "sources_unavailable" } });

    const broken = createApp({ ...deps, storyteller: { write: async () => { throw new StorytellerError("boom"); } } });
    const r2 = await post(broken, point);
    expect(r2.status).toBe(502);
    expect(await r2.json()).toMatchObject({ error: { code: "storyteller_unavailable" } });
  });

  it("still answers from nearby articles when the geocoder is down", async () => {
    const { deps, point } = depsFor("tysons");
    const noNames = { ...deps, geocoder: { reverse: async () => { throw new SourceUnavailableError("Nominatim", 429); } } };
    const res = await post(createApp(noNames), point);
    expect(res.status).toBe(200);
    const data = NotesResponseSchema.parse(await res.json());
    expect(data.place.label).toBe("38.9187, -77.2311");
  });

  it("understands an iPhone's abbreviated place names", async () => {
    const { deps, point } = depsFor("constitution-ave");
    const res = await post(createApp(deps), { ...point, place: { street: "Constitution Ave NW", city: "Washington", region: "DC", country: "United States" } });
    const data = NotesResponseSchema.parse(await res.json());
    expect(data.place.label).toBe("Constitution Avenue NW, Washington, District of Columbia");
    expect(data.notes[0]).toMatchObject({ title: "About Constitution Avenue", scope: "street" });
  });

  it("turns requests away once the daily cap says so, without doing any work", async () => {
    const { deps, point } = depsFor("tysons");
    const untouched = { ...deps, gatherers: [{ gather: async () => { throw new Error("should not be called"); } }] };
    let calls = 0;
    const app = createApp(untouched, { admit: async () => ++calls <= 0 });
    const res = await post(app, point);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: { code: "daily_limit" } });
    // Malformed requests are rejected before they count against the cap.
    await post(app, { lat: 999, lon: 0 });
    expect(calls).toBe(1);
  });

  it("uses the device's place hint instead of geocoding when one is sent", async () => {
    const { deps, point } = depsFor("tysons");
    const noGeocoder = { ...deps, geocoder: { reverse: async () => { throw new Error("should not be called"); } } };
    const res = await post(createApp(noGeocoder), { ...point, place: { street: "Leesburg Pike", city: "Tysons", county: "Fairfax County", region: "Virginia" } });
    expect(res.status).toBe(200);
  });
});

describe("storyteller prompt", () => {
  it("shows each source with its id, scope and image ids", async () => {
    const teller = new FakeStoryteller();
    const { deps, point } = depsFor("constitution-ave", teller);
    await post(createApp(deps), point);
    const msg = buildUserMessage({ label: "Constitution Avenue, Washington", street: "Constitution Avenue" }, teller.seen);
    expect(msg).toContain('<source id="S1" scope="street" title="Constitution Avenue"');
    expect(msg).toContain('<image id="I1"/>');
    expect(msg).toContain("originally known as B Street");
  });
});
