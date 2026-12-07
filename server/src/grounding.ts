import type { Note } from "@herebefore/shared";
import type { DraftNote, Source } from "./types.js";

export interface GroundingResult {
  notes: Note[];
  /** Why each rejected draft was dropped, for logs and evaluation. */
  dropped: Array<{ title: string; reason: string }>;
}

/**
 * The gate between what the model wrote and what a person sees. A draft
 * survives only if it cites sources it was actually given and every year it
 * states appears in those sources.
 */
export async function groundNotes(drafts: DraftNote[], sources: Source[]): Promise<GroundingResult> {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const notes: Note[] = [];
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
    const cited = [...new Set(draft.sourceIds)].map((id) => byId.get(id)).filter((s): s is Source => !!s);
    if (cited.length === 0) {
      reject("cites no supplied source");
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

    seenTitles.add(titleKey);
    notes.push({
      id: await noteId(cited[0]!.url, titleKey),
      title,
      body,
      era: draft.era.trim(),
      scope: draft.scope,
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
    });
  }
  return { notes, dropped };
}

/**
 * Years and decades stated in the note that the cited text never mentions.
 * "1931" must appear verbatim; "1950s" is satisfied by any year 1950–1959.
 */
export function unsupportedYears(noteText: string, sourceText: string): string[] {
  const missing = new Set<string>();
  for (const m of noteText.matchAll(/\b(1[0-9]{3}|20[0-9]{2})(s)?\b/g)) {
    const year = m[1]!;
    const supported = m[2]
      ? new RegExp(`\\b${year.slice(0, 3)}\\d`).test(sourceText)
      : new RegExp(`\\b${year}`).test(sourceText);
    if (!supported) missing.add(m[0]);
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
