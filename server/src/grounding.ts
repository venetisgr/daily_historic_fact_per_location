import { SCOPES, type Note, type Scope } from "@herebefore/shared";
import type { DraftNote, Source } from "./types.js";

export interface GroundingResult {
  notes: Note[];
  /** Why each rejected draft was dropped, for logs and evaluation. */
  dropped: Array<{ title: string; reason: string }>;
}

const SCOPE_ORDER = Object.fromEntries(SCOPES.map((s, i) => [s, i])) as Record<Scope, number>;

/**
 * The gate between what the model wrote and what a person sees. A draft
 * survives only if every source it cites is one it was given and every year
 * it states appears in those sources. It checks dates and provenance, not
 * meaning: centuries ("19th century") and other facts are left to the prompt
 * and to the evaluation set.
 */
export async function groundNotes(drafts: DraftNote[], sources: Source[]): Promise<GroundingResult> {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const notes: Note[] = [];
  const rank = new Map<Note, number>();
  const dropped: GroundingResult["dropped"] = [];
  const seenTitles = new Set<string>();

  for (const draft of drafts) {
    const title = draft.title.trim();
    const body = draft.body.trim();
    const reject = (reason: string) => dropped.push({ title, reason });

    if (!title || body.length < 40) {
      reject("empty or too short");
      continue;
    }
    const ids = [...new Set(draft.sourceIds)];
    const cited = ids.map((id) => byId.get(id)).filter((s): s is Source => !!s);
    if (cited.length === 0) {
      reject("cites no supplied source");
      continue;
    }
    if (cited.length !== ids.length) {
      reject("cites a source that was not supplied");
      continue;
    }
    const titleKey = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seenTitles.has(titleKey)) {
      reject("duplicate title");
      continue;
    }
    const citedText = cited.map((s) => `${s.title}\n${s.text}`).join("\n");
    const missing = unsupportedYears(`${title} ${body} ${draft.era}`, citedText);
    if (missing.length) {
      reject(`year not in cited sources: ${missing.join(", ")}`);
      continue;
    }

    // An image is only kept when it belongs to a source the note cites.
    const image = draft.imageId
      ? cited.flatMap((s) => s.images).find((img) => img.id === draft.imageId)
      : undefined;

    // A note cannot claim to be more local than the most local source it
    // cites: one drawn only from the city article is not about "this street".
    const mostLocal = cited.reduce((best, s) => (SCOPE_ORDER[s.scope] < SCOPE_ORDER[best] ? s.scope : best), cited[0]!.scope);
    // "This street" is only earned by citing the street's own article. A
    // note built from nearby landmarks takes its badge from how far away
    // they are, which we know, rather than from the model's guess.
    const citesNamed = cited.some((s) => s.origin === "named");
    const scope = !citesNamed || SCOPE_ORDER[draft.scope] < SCOPE_ORDER[mostLocal] ? mostLocal : draft.scope;

    seenTitles.add(titleKey);
    const note: Note = {
      id: await noteId(cited[0]!.url, titleKey),
      title,
      body,
      era: draft.era.trim(),
      scope,
      sources: cited.map((s) => ({ title: s.title, url: s.url, publisher: s.publisher })),
      ...(image
        ? {
            image: {
              url: image.url,
              thumbUrl: image.thumbUrl,
              pageUrl: image.pageUrl,
              ...(image.credit ? { credit: image.credit } : {}),
              ...(image.license ? { license: image.license } : {}),
            },
          }
        : {}),
    };
    // The story of the street or town the person is in leads; landmarks that
    // merely happen to be close follow, in the order they were written.
    const named = cited.filter((s) => s.origin === "named");
    const place = named.length ? Math.min(...named.map((s) => SCOPE_ORDER[s.scope])) : SCOPES.length;
    // A note with no period attached is usually a present-day description;
    // it should never be the first thing a person reads.
    const undated = /^undated$/i.test(note.era) ? 100 : 0;
    rank.set(note, place + undated);
    notes.push(note);
  }
  notes.sort((a, b) => rank.get(a)! - rank.get(b)!);
  return { notes, dropped };
}

interface YearClaim {
  label: string;
  year: number;
  /** "1950s" covers 1950–1959; "1800s" covers the whole century. */
  span: number;
}

const YEAR = /\b(1[0-9]{3}|20[0-9]{2})(s)?\b/g;
/** "1950s and '60s", "1950s to 60s": the second decade borrows the century. */
const DECADE_PAIR = /\b(1[0-9]|20)[0-9]{2}s\s*(?:and|or|to|through|[-–—])\s*['’]?([0-9]0)s\b/g;
/** "1861–65": the end of a range borrows the century. */
const YEAR_RANGE = /\b(1[0-9]|20)([0-9]{2})\s*[-–—]\s*([0-9]{2})\b(?![-–—,]?[0-9])/g;

/** "1,500 acres" and "1500 acres" are the same number. */
const plainNumbers = (text: string) => text.replace(/(\d),(?=\d{3}\b)/g, "$1");

function yearClaims(text: string): YearClaim[] {
  const claims: YearClaim[] = [];
  for (const m of text.matchAll(YEAR)) {
    const year = Number(m[1]);
    claims.push({ label: m[0], year, span: m[2] ? (year % 100 === 0 ? 100 : 10) : 1 });
  }
  for (const m of text.matchAll(DECADE_PAIR)) {
    claims.push({ label: `${m[1]}${m[2]}s`, year: Number(`${m[1]}${m[2]}`), span: 10 });
  }
  for (const m of text.matchAll(YEAR_RANGE)) {
    if (Number(m[3]) > Number(m[2])) claims.push({ label: `${m[1]}${m[3]}`, year: Number(`${m[1]}${m[3]}`), span: 1 });
  }
  return claims;
}

/**
 * Years and decades stated in the note that the cited text never mentions.
 * "1931" must appear as a year; "1950s" is satisfied by any year 1950–1959
 * and "1800s" by any year that century. Abbreviated forms are expanded on
 * both sides, so a note's "1960s" is supported by a source's "1950s and '60s".
 */
export function unsupportedYears(noteText: string, sourceText: string): string[] {
  const sourceYears = yearClaims(plainNumbers(sourceText));
  const missing = new Set<string>();
  for (const claim of yearClaims(plainNumbers(noteText))) {
    const supported = sourceYears.some((s) =>
      claim.span === 1
        ? s.span === 1 && s.year === claim.year
        : s.year >= claim.year && s.year < claim.year + claim.span,
    );
    if (!supported) missing.add(claim.label);
  }
  return [...missing];
}

async function noteId(sourceUrl: string, titleKey: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${sourceUrl}|${titleKey}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
