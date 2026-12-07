import type { NotesRequest, NotesResponse, PlaceHint } from "@herebefore/shared";
import { groundNotes } from "./grounding.js";
import { normalizePlace } from "./place.js";
import { rankAndTrim, type RankOptions } from "./rank.js";
import { SourceUnavailableError, type Gatherer, type Geocoder, type ResolvedPlace, type Source, type Storyteller } from "./types.js";

export interface PipelineDeps {
  geocoder: Geocoder;
  gatherers: Gatherer[];
  storyteller: Storyteller;
  rank?: RankOptions;
  now?: () => Date;
  log?: (event: string, data: Record<string, unknown>) => void;
}

/** One request: where am I → what is written about here → notes that hold up. */
export async function notesForLocation(req: NotesRequest, deps: PipelineDeps): Promise<NotesResponse> {
  const point = { lat: req.lat, lon: req.lon };
  let raw: PlaceHint;
  if (hasPlace(req.place)) {
    raw = req.place!;
  } else {
    try {
      raw = await deps.geocoder.reverse(point);
    } catch (error) {
      // Without a place name we can still find articles geotagged nearby.
      if (!(error instanceof SourceUnavailableError)) throw error;
      deps.log?.("geocoder_unavailable", { status: error.status });
      raw = {};
    }
  }
  const hint = normalizePlace(raw);
  const place: ResolvedPlace = { ...hint, label: placeLabel(hint, point) };

  const gathered = await Promise.all(deps.gatherers.map((g) => g.gather(point, hint)));
  const sources: Source[] = rankAndTrim(gathered.flat(), deps.rank);

  const drafts = sources.length ? await deps.storyteller.write(place, sources) : [];
  const { notes, dropped } = await groundNotes(drafts, sources);
  deps.log?.("notes", {
    place: place.label,
    sources: sources.length,
    drafts: drafts.length,
    kept: notes.length,
    dropped,
  });

  // Notes this device has not shown yet come first.
  const seen = new Set(req.seen ?? []);
  const ordered = [...notes.filter((n) => !seen.has(n.id)), ...notes.filter((n) => seen.has(n.id))];

  return {
    place,
    notes: ordered,
    status: ordered.length ? "ok" : "empty",
    generatedAt: (deps.now?.() ?? new Date()).toISOString(),
  };
}

function hasPlace(p: PlaceHint | undefined): boolean {
  return !!p && !!(p.street || p.neighborhood || p.city);
}

export function placeLabel(p: PlaceHint, point: { lat: number; lon: number }): string {
  const parts = [p.street, p.neighborhood ?? p.city, p.neighborhood ? p.city : p.region].filter(
    (v, i, all): v is string => !!v && all.indexOf(v) === i,
  );
  return parts.length ? parts.join(", ") : `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`;
}
