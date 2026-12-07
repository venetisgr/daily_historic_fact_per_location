import { SCOPES, type Scope } from "@herebefore/shared";
import type { Source } from "./types.js";

const SCOPE_ORDER = Object.fromEntries(SCOPES.map((s, i) => [s, i])) as Record<Scope, number>;

const MIN_NEARBY_CHARS = 400;

export interface RankOptions {
  /** Total characters of source text handed to the storyteller. */
  maxChars?: number;
  /** How many merely-nearby articles to include after the named ones. */
  maxNearby?: number;
}

/**
 * De-duplicates sources, orders them, trims to a budget and assigns the ids
 * (S1, I1, ...) the storyteller will cite.
 *
 * Named articles (the street, neighbourhood and city the person is in) always
 * go first and are never crowded out: a dense downtown can return a dozen
 * geotagged buildings, and those must not push out the street's own history.
 */
export function rankAndTrim(sources: Source[], opts: RankOptions = {}): Source[] {
  const maxChars = opts.maxChars ?? 32_000;
  const maxNearby = opts.maxNearby ?? 8;

  // The same article can arrive both as a nearby hit and as a named lookup.
  // The named lookup knows what the article is (a city, a street), so its
  // scope and fuller text win.
  const byKey = new Map<string, Source>();
  for (const s of sources) {
    const prev = byKey.get(s.key);
    if (!prev) {
      byKey.set(s.key, { ...s });
      continue;
    }
    const named = prev.origin === "named" ? prev : s.origin === "named" ? s : undefined;
    const base = named ?? (s.text.length > prev.text.length ? s : prev);
    const other = base === prev ? s : prev;
    byKey.set(s.key, {
      ...base,
      distanceM: base.distanceM ?? other.distanceM,
      images: base.images.length ? base.images : other.images,
    });
  }

  const all = [...byKey.values()];
  const named = all
    .filter((s) => s.origin === "named" && s.text.trim().length >= 80)
    .sort((a, b) => SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope]);
  // A two-sentence stub ("X is a tower in Y") holds no history, and thin
  // sources are where a storyteller is most tempted to fill in from memory.
  const nearby = all
    .filter((s) => s.origin === "nearby" && s.text.trim().length >= MIN_NEARBY_CHARS)
    .sort((a, b) => (a.distanceM ?? Number.MAX_SAFE_INTEGER) - (b.distanceM ?? Number.MAX_SAFE_INTEGER))
    .slice(0, maxNearby);

  const kept: Source[] = [];
  let used = 0;
  for (const s of [...named, ...nearby]) {
    const room = maxChars - used;
    if (room < 300) break;
    const text = s.text.length > room ? s.text.slice(0, room) : s.text;
    used += text.length;
    kept.push({ ...s, text });
  }

  let imageCount = 0;
  return kept.map((s, i) => ({
    ...s,
    id: `S${i + 1}`,
    images: s.images.map((img) => ({ ...img, id: `I${++imageCount}` })),
  }));
}
