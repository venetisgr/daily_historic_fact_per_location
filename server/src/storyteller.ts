import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { SCOPES } from "@herebefore/shared";
import { z } from "zod";
import { StorytellerError, type DraftNote, type ResolvedPlace, type Source, type Storyteller } from "./types.js";

const DraftSchema = z.object({
  notes: z.array(
    z.object({
      title: z.string(),
      body: z.string(),
      era: z.string(),
      scope: z.enum(SCOPES),
      sourceIds: z.array(z.string()),
      imageId: z.string().nullable(),
    }),
  ),
});

export const SYSTEM_PROMPT = `You write the history notes for "Here Before", an app people open while walking or driving to learn what happened where they are standing.

You are given the person's location and a set of sources, each with an id (S1, S2, ...), a scope, and text. Write notes using only what those sources say.

What makes a good note:
- It tells one specific, concrete thing about the place's past: what was here before, how a street or neighborhood came to be, an event that happened here, why something has its name, how the place changed.
- It is 2 to 4 sentences of plain, vivid prose a curious passer-by would enjoy, leading with the most surprising or tangible fact. No preamble such as "Did you know".
- It is about the past. Skip present-day facts (current tenants, population figures, transit routes, rankings) unless they anchor a then-versus-now contrast. If a source only describes what something is today, write nothing from it. Recent business news (an opening, a closure or a move in the last decade or so) is not history either.

Rules that are not negotiable:
- Every fact, name, date and number must come from the sources you cite for that note. Do not add anything from your own knowledge, even if you are sure of it. If the sources do not say it, the note does not say it.
- List in sourceIds exactly the sources the note's facts come from.
- If the sources hold little or no history, write fewer notes, or none. An empty list is a correct answer; an invented note is not.

Choosing:
- Prefer the most local material: the street the person is on and the exact spot first, then the neighborhood, then the city. A reader on a street with its own history wants that street's story more than the city's.
- A source about a long road or a large area may cover places far from the reader. Use only the parts that concern where they are now.
- Write up to 6 notes, each on a different fact. Do not split one fact across notes or repeat a fact.
- Set scope to the level the note is really about: "spot" for something within a short walk of the given point, "street" for the street the person is on, "neighborhood", "city", or "region".

Fields:
- title: a short headline in sentence case, at most 60 characters, no trailing period. It must be literally true and say only what the body says: a street that was nearly renamed was not "once named" that. Plain and accurate beats clever.
- era: the period the note covers as it appears in the sources, such as "1931", "1850s-1870s" or "19th century". Use "Undated" if the sources give no period.
- imageId: each image listed under a source is that source's lead photo, normally a picture of its subject. Give it to the one note that is most about that subject, and use each image at most once. Set null when the note cites no source with an image, or the image is already used.`;

export interface ClaudeStorytellerOptions {
  apiKey: string;
  model: string;
  /** Needed when the API key is not tied to a single workspace. */
  workspaceId?: string;
  effort?: "low" | "medium" | "high";
  /** Replaces the network layer in tests. */
  fetch?: typeof fetch;
}

export class ClaudeStoryteller implements Storyteller {
  private readonly client: Anthropic;

  constructor(private readonly opts: ClaudeStorytellerOptions) {
    this.client = new Anthropic({
      apiKey: opts.apiKey,
      ...(opts.workspaceId ? { defaultHeaders: { "anthropic-workspace-id": opts.workspaceId } } : {}),
      ...(opts.fetch ? { fetch: opts.fetch, maxRetries: 0 } : {}),
    });
  }

  async write(place: ResolvedPlace, sources: Source[]): Promise<DraftNote[]> {
    if (sources.length === 0) return [];
    const format = zodOutputFormat(DraftSchema);
    let response;
    try {
      response = await this.client.messages.create({
        model: this.opts.model,
        max_tokens: 8000,
        system: SYSTEM_PROMPT,
        output_config: { effort: this.opts.effort ?? "low", format },
        messages: [{ role: "user", content: buildUserMessage(place, sources) }],
      });
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
        throw new StorytellerError("Claude API rejected the credentials", error);
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new StorytellerError("Claude API rate limit reached", error);
      }
      if (error instanceof Anthropic.APIError) {
        throw new StorytellerError(`Claude API error ${error.status}: ${error.message}`, error);
      }
      throw new StorytellerError("Claude API call failed", error);
    }

    // A declined request is not an error to surface; it just yields no notes.
    if (response.stop_reason === "refusal") return [];
    if (response.stop_reason === "max_tokens") {
      throw new StorytellerError("Storyteller ran out of output tokens before finishing");
    }
    // Thinking blocks can precede the answer, so read text blocks by type.
    const text = response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
    try {
      return format.parse(text).notes;
    } catch (error) {
      throw new StorytellerError("Storyteller output did not match the expected shape", error);
    }
  }
}

export function buildUserMessage(place: ResolvedPlace, sources: Source[]): string {
  const where = [
    `Location: ${place.label}`,
    place.street ? `Street: ${place.street}` : null,
    place.neighborhood ? `Neighborhood: ${place.neighborhood}` : null,
    place.city ? `City: ${place.city}` : null,
    place.region ? `Region: ${place.region}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const blocks = sources.map((s) => {
    const attrs = [
      `id="${s.id}"`,
      `scope="${s.scope}"`,
      `title="${escapeAttr(s.title)}"`,
      s.distanceM !== undefined ? `distance_m="${s.distanceM}"` : null,
    ]
      .filter(Boolean)
      .join(" ");
    const images = s.images.length
      ? `\n<images>${s.images.map((i) => `<image id="${i.id}"/>`).join("")}</images>`
      : "";
    return `<source ${attrs}>\n${s.text}${images}\n</source>`;
  });

  return `${where}\n\n<sources>\n${blocks.join("\n\n")}\n</sources>\n\nWrite the history notes for this location.`;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
