import type { DraftNote, Source, Storyteller } from "./types.js";

/**
 * Development stand-in for Claude: quotes the sources word for word instead
 * of writing anything. It lets the whole loop run without an API key, and
 * shows exactly what raw material the real storyteller is given. It is not a
 * product feature; the notes read like encyclopedia excerpts because they are.
 */
export class ExcerptStoryteller implements Storyteller {
  async write(_place: unknown, sources: Source[]): Promise<DraftNote[]> {
    const notes: DraftNote[] = [];
    for (const s of sources.slice(0, 6)) {
      const paragraphs = s.text.split(/\n+/).filter((p) => p.length > 120);
      // The paragraph reaching furthest back is usually the most historical one.
      const best = [...paragraphs].sort((a, b) => earliestYear(a) - earliestYear(b))[0] ?? s.text;
      // Split after sentence punctuation, but not after initials such as "D.C.".
      const sentences = best.split(/(?<=[.!?])(?<!\b[A-Z]\.)\s+(?=[A-Z"“])/).map((t) => `${t} `);
      let body = "";
      for (const sentence of sentences) {
        if (body && body.length + sentence.length > 420) break;
        body += sentence;
      }
      const year = /\b(1[0-9]{3}|20[0-9]{2})s?\b/.exec(body)?.[0];
      notes.push({
        title: s.title,
        body: body.trim(),
        era: year ?? "Undated",
        scope: s.scope,
        sourceIds: [s.id],
        imageId: s.images[0]?.id ?? null,
      });
    }
    return notes;
  }
}

const earliestYear = (text: string) =>
  Math.min(9999, ...(text.match(/\b(1[5-9][0-9]{2}|20[0-9]{2})\b/g) ?? []).map(Number));
