import type { PlaceHint, Scope } from "@herebefore/shared";
import { distanceM } from "../geo.js";
import { politeJsonFetcher, type PoliteFetchOptions } from "../http.js";
import { normalizeName, stripQuadrantSuffix } from "../place.js";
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
    const cityish = place.city ?? place.county;
    const lookups: Array<Promise<Source | null>> = [];

    if (place.street) {
      // "Constitution Avenue Northwest" is titled "Constitution Avenue"; try
      // both spellings, shortest first for the search.
      const names = [...new Set([stripQuadrantSuffix(place.street), place.street])];
      lookups.push(this.article({ names, context: cityish, point, maxDistanceM: 25_000, scope: "street", place, tryExactTitle: true }));
    }
    if (place.neighborhood && place.neighborhood !== place.city) {
      lookups.push(this.article({ names: [place.neighborhood], context: cityish, point, maxDistanceM: 10_000, scope: "neighborhood", place }));
    }
    if (place.city) {
      lookups.push(this.article({ names: [place.city, `${place.city} City`], context: place.region, point, maxDistanceM: 40_000, scope: "city", place }));
    }

    const [nearby, ...found] = await Promise.all([this.nearby(point), ...lookups]);
    const articles = found.filter((s): s is Source => s !== null);

    // Out in the country there is often no town article at all. The county's
    // history is the widest thing still worth telling.
    const hasArea = articles.some((s) => s.scope === "neighborhood" || s.scope === "city");
    if (!hasArea && place.county) {
      const county = await this.article({ names: [place.county], context: place.region, point, maxDistanceM: 120_000, scope: "region", place });
      if (county) articles.push(county);
    }
    return [...articles, ...nearby];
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
   * when no candidate can be tied to this place with confidence. Returning
   * nothing is always better than returning the wrong place's history.
   */
  async article(q: ArticleQuery): Promise<Source | null> {
    const wanted = new Set(q.names.map(normalizeName).filter(Boolean));
    // Names with no Latin letters or digits cannot be matched to an English title.
    if (wanted.size === 0) return null;
    const context = [q.place.city, q.place.county, q.place.region]
      .filter((v): v is string => !!v)
      .map(normalizeName)
      .filter((c) => c.length >= 3);

    const search = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      generator: "search",
      gsrsearch: joinQuery(q.names[0]!, q.context),
      gsrlimit: "5",
      prop: "coordinates|pageprops",
      colimit: "max",
      ppprop: "disambiguation",
    });
    const found = await this.getJson<WikiQuery>(`${API}?${search}`);
    const candidates = usable(found).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

    let chosen: Chosen | undefined;
    for (const page of candidates) {
      const { core, qualifier } = splitTitle(page.title);
      // The title must be the name itself, optionally qualified:
      // "Tysons, Virginia" or "7th Street (Washington, D.C.)". A looser match
      // lets "E Street" become "State Street Historic District".
      if (!wanted.has(core)) continue;
      const coord = page.coordinates?.[0];
      if (coord) {
        const dist = distanceM(q.point, coord);
        if (dist > q.maxDistanceM) continue;
        chosen = { page, dist };
        break;
      }
      // No coordinates: the qualifier has to place it here. A bare
      // "Main Street" could be any Main Street.
      if (context.some((c) => ` ${qualifier} `.includes(` ${c} `))) {
        chosen = { page };
        break;
      }
    }

    // Roads often live under another title ("Leesburg Pike" redirects to
    // "Virginia State Route 7"). Follow the redirect, then demand evidence.
    if (!chosen && q.tryExactTitle) chosen = await this.viaRedirect(q, wanted);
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

    if (chosen.mustMention) {
      const text = ` ${normalizeName(page.extract)} `;
      const here = [q.place.city, q.place.neighborhood].filter((v): v is string => !!v).map(normalizeName);
      if (!here.some((name) => name.length >= 3 && text.includes(` ${name} `))) return null;
    }

    let text: string;
    if (chosen.alias) {
      // The name led to a broader article (a whole state route). Only its
      // history is of use; a route description yields present-day trivia
      // about places far from the reader, so without history we pass.
      text = historyExcerpt(page.extract, CHAR_LIMITS[q.scope], { requireHistory: true });
      if (!text) return null;
    } else if (q.scope === "street") {
      // A street's own article is about the street throughout.
      text = clip(stripBoilerplateSections(page.extract), CHAR_LIMITS[q.scope]);
    } else {
      // For a town we want the history rather than demographics and transport.
      text = historyExcerpt(page.extract, CHAR_LIMITS[q.scope]);
    }
    return toSource(page, q.scope, "named", text, chosen.dist);
  }

  /**
   * Looks the name up as an exact title, following redirects. Only an alias
   * counts (the target has a different title); it is accepted outright when
   * geotagged nearby, and otherwise only if its text mentions this town.
   */
  private async viaRedirect(q: ArticleQuery, wanted: Set<string>): Promise<Chosen | undefined> {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      titles: q.names.join("|"),
      redirects: "1",
      prop: "coordinates|pageprops",
      colimit: "max",
      ppprop: "disambiguation",
    });
    const found = await this.getJson<WikiQuery>(`${API}?${params}`);
    for (const page of usable(found)) {
      if (wanted.has(splitTitle(page.title).core)) continue;
      const coord = page.coordinates?.[0];
      const dist = coord ? distanceM(q.point, coord) : undefined;
      if (dist !== undefined && dist <= q.maxDistanceM) return { page, dist, alias: true };
      return { page, mustMention: true, alias: true };
    }
    return undefined;
  }
}

interface ArticleQuery {
  /** Acceptable spellings of the place's name; the first drives the search. */
  names: string[];
  /** Added to the search to disambiguate, e.g. the city for a street. */
  context?: string;
  point: LatLon;
  maxDistanceM: number;
  scope: Scope;
  place: PlaceHint;
  tryExactTitle?: boolean;
}

interface Chosen {
  page: WikiPage;
  dist?: number;
  mustMention?: boolean;
  /** Reached through a redirect: the article is about something broader than the name. */
  alias?: boolean;
}

function usable(result: WikiQuery): WikiPage[] {
  return (result.query?.pages ?? []).filter(
    (p) => !p.missing && p.pageid !== undefined && p.pageprops?.disambiguation === undefined,
  );
}

/** "7th Street (Washington, D.C.)" → core "7th street", qualifier "washington d c". */
export function splitTitle(title: string): { core: string; qualifier: string } {
  const parens = [...title.matchAll(/\(([^)]*)\)/g)].map((m) => m[1] ?? "");
  const bare = title.replace(/\s*\([^)]*\)/g, "");
  const comma = bare.indexOf(",");
  const core = comma === -1 ? bare : bare.slice(0, comma);
  const after = comma === -1 ? "" : bare.slice(comma + 1);
  return { core: normalizeName(core), qualifier: normalizeName([after, ...parens].join(" ")) };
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
  // Vector lead images are route shields, flags, logos and locator maps, not photographs.
  if (page.thumbnail?.source && page.pageimage && !/\.svg$/i.test(page.pageimage)) {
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
/** For articles broader than the place asked about, only an outright history section counts. */
const STRICT_HISTORY_HEADING = /^(early )?histor|^origins?\b/i;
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
 * subsections). Falls back to the start of the article when it has none,
 * or to nothing when `requireHistory` is set.
 */
export function historyExcerpt(extract: string, maxChars: number, opts: { requireHistory?: boolean } = {}): string {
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
    if ((opts.requireHistory ? STRICT_HISTORY_HEADING : HISTORY_HEADING).test(s.heading)) {
      inside = s.level;
      picked.push(s.body.trim() ? `${s.heading}\n${s.body.trim()}` : s.heading);
    }
  }
  if (picked.length === 0) return opts.requireHistory ? "" : clip(stripBoilerplateSections(extract), maxChars);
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

function joinQuery(name: string, context?: string): string {
  return context && !name.includes(context) ? `${name} ${context}` : name;
}
