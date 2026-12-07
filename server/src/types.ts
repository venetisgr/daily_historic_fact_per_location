import type { PlaceHint, Scope } from "@herebefore/shared";

export interface LatLon {
  lat: number;
  lon: number;
}

export interface SourceImage {
  /** Assigned after ranking, e.g. "I3". */
  id: string;
  url: string;
  thumbUrl: string;
  pageUrl: string;
  credit?: string;
  license?: string;
}

/** A piece of retrieved text the storyteller is allowed to draw on. */
export interface Source {
  /** Assigned after ranking, e.g. "S2". */
  id: string;
  /** Stable key for de-duplication across gatherers. */
  key: string;
  scope: Scope;
  /**
   * "named": looked up because it is the street, neighbourhood or city the
   * person is in. "nearby": found only because it is geotagged close by.
   */
  origin: "named" | "nearby";
  title: string;
  url: string;
  publisher: string;
  text: string;
  distanceM?: number;
  images: SourceImage[];
}

export type ResolvedPlace = PlaceHint & { label: string };

/** What the storyteller returns before the server has checked it. */
export interface DraftNote {
  title: string;
  body: string;
  era: string;
  scope: Scope;
  sourceIds: string[];
  imageId: string | null;
}

export interface Geocoder {
  reverse(point: LatLon): Promise<PlaceHint>;
}

export interface Gatherer {
  gather(point: LatLon, place: PlaceHint): Promise<Source[]>;
}

export interface Storyteller {
  write(place: ResolvedPlace, sources: Source[]): Promise<DraftNote[]>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** An upstream source refused or failed; the request can be retried later. */
export class SourceUnavailableError extends Error {
  constructor(
    readonly source: string,
    readonly status: number,
    readonly retryAfterS?: number,
  ) {
    super(`${source} unavailable (HTTP ${status})`);
    this.name = "SourceUnavailableError";
  }
}

export class StorytellerError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "StorytellerError";
  }
}
