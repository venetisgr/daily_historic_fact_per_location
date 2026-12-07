import type { PlaceHint, Scope } from "@herebefore/shared";
import { distanceM } from "../geo.js";
import { politeJsonFetcher, type PoliteFetchOptions } from "../http.js";
import type { Gatherer, LatLon, Source, SourceImage } from "../types.js";

const API = "https://en.wikipedia.org/w/api.php";

interface WikiPage {
  pageid?: number;
  title: string;
  index?: number;
  missing?: boolean;
  fullurl?: string;
  extract?: string;
  coordinates?: Array<{ lat: number; lon: number }>;
  thumbnail?: { source: string };
  original?: { source: string };
  pageimage?: string;
  pageprops?: { disambiguation?: string };
}

interface WikiQuery {
  query?: { pages?: WikiPage[] };
}

export interface WikipediaOptions extends Omit<PoliteFetchOptions, "source"> {
  /** How far out to look for geotagged articles. */
  nearbyRadiusM?: number;
}

/** Articles within this distance count as being about the spot itself. */
const SPOT_RADIUS_M = 250;

const CHAR_LIMITS: Record<Scope, number> = {
  spot: 1500,
  street: 7000,
  neighborhood: 5000,
  city: 6000,
  region: 3000,
};

/**
 * Pulls English Wikipedia text for a point: geotagged articles nearby, plus
 * the history of the street, neighbourhood and city the point sits in.
 */
export class WikipediaGatherer implements Gatherer {
  private readonly getJson: ReturnType<typeof politeJsonFetcher>;
  private readonly radius: number;

  constructor(opts: WikipediaOptions) {
    this.getJson = politeJsonFetcher({ ...opts, source: "Wikipedia" });
    this.radius = opts.nearbyRadiusM ?? 1000;
  }

  async gather(point: LatLon, place: PlaceHint): Promise<Source[]> {
    const street = place.street ? stripDirectionals(place.street) : undefined;
    const cityish = place.city ?? place.county;
    const lookups: Array<Promise<Source | null>> = [];

    if (street) {
      lookups.push(this.article(joinQuery(street, cityish), point, 25_000, "street", street, place));
    }
    if (place.neighborhood && place.neighborhood !== place.city) {
      lookups.push(
        this.article(joinQuery(place.neighborhood, cityish), point, 10_000, "neighborhood", place.neighborhood, place),
      );
    }
    if (place.city) {
      lookups.push(this.article(joinQuery(place.city, place.region), point, 40_000, "city", place.city, place));
    }

    const [nearby, ...articles] = await Promise.all([this.nearby(point), ...lookups]);
    return [...articles.filter((s): s is Source => s !== null), ...nearby];
  }

  /** Geotagged articles around the point, with their intro paragraphs. */
  async nearby(point: LatLon): Promise<Source[]> {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      generator: "geosearch",
      ggscoord: `${point.lat}|${point.lon}`,
      ggsradius: String(this.radius),
      ggslimit: "15",
      prop: "extracts|pageimages|coordinates|info",
      exintro: "1",
      explaintext: "1",
      exlimit: "max",
      piprop: "thumbnail|original|name",
      pithumbsize: "800",
      pilimit: "max",
      colimit: "max",
      inprop: "url",
    });
    const data = await this.getJson<WikiQuery>(`${API}?${params}`);
    const sources: Source[] = [];
    for (const page of data.query?.pages ?? []) {
      const coord = page.coordinates?.[0];
      if (!page.extract || !coord) continue;
      const dist = distanceM(point, coord);
      const scope: Scope = dist <= SPOT_RADIUS_M ? "spot" : "neighborhood";
      sources.push(toSource(page, scope, "nearby", clip(page.extract, CHAR_LIMITS.spot), dist));
    }
    return sources.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
  }

  /**
   * Finds the article for a named place and returns its history, or null
   * when no candidate can be tied to this place with confidence.
   */
  async article(
    query: string,
    point: LatLon,
    maxDistanceM: number,
    scope: Scope,
    name: string,
    place: PlaceHint = {},
  ): Promise<Source | null> {
    const search = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      generator: "search",
      gsrsearch: query,
      gsrlimit: "5",
      prop: "coordinates|pageprops",
      colimit: "max",
      ppprop: "disambiguation",
    });
    const found = await this.getJson<WikiQuery>(`${API}?${search}`);
    const candidates = (found.query?.pages ?? [])
      .filter((p) => !p.missing && p.pageprops?.disambiguation === undefined)
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

    // The title has to name the place we asked about. Without this, a search
    // for a street returns its town's article, which is close by and wrong.
    const wanted = normalize(name);
    const context = [place.city, place.county, place.region].filter(Boolean).map((v) => normalize(v!));
    let chosen: { page: WikiPage; dist?: number } | undefined;
    for (const page of candidates) {
      const title = normalize(page.title);
      if (!title.includes(wanted)) continue;
      const coord = page.coordinates?.[0];
      if (coord) {
        const dist = distanceM(point, coord);
        if (dist > maxDistanceM) continue;
        chosen = { page, dist };
        break;
      }
      // No coordinates: accept only an exact title, or one qualified by the
      // surrounding place, e.g. "7th Street (Washington, D.C.)".
      const rest = title.replace(wanted, " ").trim();
      if (rest === "" || context.some((c) => c && rest.includes(c))) {
        chosen = { page };
        break;
      }
    }
    if (!chosen) return null;

    const full = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      pageids: String(chosen.page.pageid),
      prop: "extracts|pageimages|info",
      explaintext: "1",
      exsectionformat: "wiki",
      piprop: "thumbnail|original|name",
      pithumbsize: "800",
      inprop: "url",
    });
    const data = await this.getJson<WikiQuery>(`${API}?${full}`);
    const page = data.query?.pages?.[0];
    if (!page?.extract) return null;

    // A street article is about the street throughout; for a town we want
    // the history rather than demographics and transport.
    const text =
      scope === "street"
        ? clip(stripBoilerplateSections(page.extract), CHAR_LIMITS[scope])
        : historyExcerpt(page.extract, CHAR_LIMITS[scope]);
    return toSource(page, scope, "named", text, chosen.dist);
  }
}

function toSource(
  page: WikiPage,
  scope: Scope,
  origin: Source["origin"],
  text: string,
  dist?: number,
): Source {
  const url = page.fullurl ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`;
  const images: SourceImage[] = [];
  if (page.thumbnail?.source && page.pageimage) {
    images.push({
      id: "",
      url: page.original?.source ?? page.thumbnail.source,
      thumbUrl: page.thumbnail.source,
      pageUrl: `https://en.wikipedia.org/wiki/File:${encodeURIComponent(page.pageimage)}`,
    });
  }
  return {
    id: "",
    key: `enwiki:${page.pageid ?? page.title}`,
    scope,
    origin,
    title: page.title,
    url,
    publisher: "Wikipedia",
    text,
    distanceM: dist === undefined ? undefined : Math.round(dist),
    images,
  };
}

const HISTORY_HEADING =
  /histor|origin|early|founding|settlement|development|construction|etymolog|naming|name|background|century|past|heritage|growth/i;
const SKIP_HEADING =
  /^(see also|references|notes|external links|further reading|bibliography|sources|citations|footnotes|gallery)$/i;

interface Section {
  level: number;
  heading: string;
  body: string;
}

/** Splits a plain-text extract (exsectionformat=wiki) into its sections. */
export function splitSections(extract: string): Section[] {
  const sections: Section[] = [{ level: 1, heading: "", body: "" }];
  for (const line of extract.split("\n")) {
    const m = /^(={2,6})\s*(.+?)\s*\1\s*$/.exec(line);
    if (m && m[1] && m[2]) {
      sections.push({ level: m[1].length, heading: m[2], body: "" });
    } else {
      const current = sections[sections.length - 1]!;
      current.body += `${line}\n`;
    }
  }
  return sections;
}

export function stripBoilerplateSections(extract: string): string {
  const out: string[] = [];
  let skipping = 0;
  for (const s of splitSections(extract)) {
    if (skipping && s.level > skipping) continue;
    skipping = 0;
    if (SKIP_HEADING.test(s.heading)) {
      skipping = s.level;
      continue;
    }
    const body = s.body.trim();
    if (!s.heading) out.push(body);
    else if (body) out.push(`${s.heading}\n${body}`);
    else out.push(s.heading);
  }
  return out.filter(Boolean).join("\n\n");
}

/**
 * The lead paragraph plus every history-flavoured section (and its
 * subsections). Falls back to the start of the article when it has none.
 */
export function historyExcerpt(extract: string, maxChars: number): string {
  const sections = splitSections(extract);
  const lead = sections[0]?.body.trim() ?? "";
  const picked: string[] = [];
  let inside = 0;
  for (const s of sections.slice(1)) {
    if (inside && s.level > inside) {
      if (s.body.trim()) picked.push(`${s.heading}\n${s.body.trim()}`);
      continue;
    }
    inside = 0;
    if (SKIP_HEADING.test(s.heading)) continue;
    if (HISTORY_HEADING.test(s.heading)) {
      inside = s.level;
      picked.push(s.body.trim() ? `${s.heading}\n${s.body.trim()}` : s.heading);
    }
  }
  if (picked.length === 0) return clip(stripBoilerplateSections(extract), maxChars);
  const leadBudget = Math.min(900, Math.floor(maxChars / 4));
  return clip(`${clip(lead, leadBudget)}\n\n${picked.join("\n\n")}`, maxChars);
}

/** Cuts at a sentence or paragraph boundary where one is close. */
export function clip(text: string, maxChars: number): string {
  const t = text.trim();
  if (t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("\n\n"));
  return (end > maxChars * 0.6 ? cut.slice(0, end + 1) : cut).trim();
}

const DIRECTIONAL =
  /\b(north|south|east|west|northeast|northwest|southeast|southwest|ne|nw|se|sw|n|s|e|w)\b\.?/gi;

/** "Constitution Avenue Northwest" → "Constitution Avenue". */
export function stripDirectionals(street: string): string {
  const words = street.trim().split(/\s+/);
  const isDir = (w: string | undefined) => !!w && new RegExp(`^${DIRECTIONAL.source}$`, "i").test(w);
  // Only trim the ends, and never down to a single word ("West Street" stays).
  while (words.length > 2 && isDir(words[words.length - 1])) words.pop();
  while (words.length > 2 && isDir(words[0])) words.shift();
  return words.join(" ");
}

function joinQuery(name: string, context?: string): string {
  return context && !name.includes(context) ? `${name} ${context}` : name;
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
