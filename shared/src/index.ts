import { z } from "zod";

/** How close to the user a note's subject is, most specific first. */
export const SCOPES = ["spot", "street", "neighborhood", "city", "region"] as const;
export const ScopeSchema = z.enum(SCOPES);
export type Scope = z.infer<typeof ScopeSchema>;

export const PlaceHintSchema = z.object({
  street: z.string().max(200).optional(),
  neighborhood: z.string().max(200).optional(),
  city: z.string().max(200).optional(),
  county: z.string().max(200).optional(),
  region: z.string().max(200).optional(),
  country: z.string().max(200).optional(),
});
export type PlaceHint = z.infer<typeof PlaceHintSchema>;

export const NotesRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  accuracyM: z.number().nonnegative().optional(),
  /** Reverse-geocoded on the device when available; the server fills it in otherwise. */
  place: PlaceHintSchema.optional(),
  /** Ids of notes this device has already shown, so unseen ones come first. */
  seen: z.array(z.string().max(64)).max(500).optional(),
});
export type NotesRequest = z.infer<typeof NotesRequestSchema>;

export const NoteImageSchema = z.object({
  url: z.string().url(),
  thumbUrl: z.string().url(),
  /** Page describing the image, where author and license are shown. */
  pageUrl: z.string().url(),
  credit: z.string().optional(),
  license: z.string().optional(),
});
export type NoteImage = z.infer<typeof NoteImageSchema>;

export const NoteSourceSchema = z.object({
  title: z.string(),
  url: z.string().url(),
  publisher: z.string(),
});
export type NoteSource = z.infer<typeof NoteSourceSchema>;

export const NoteSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  /** Human-readable period, e.g. "1931" or "1950s–60s". */
  era: z.string(),
  scope: ScopeSchema,
  sources: z.array(NoteSourceSchema).min(1),
  image: NoteImageSchema.optional(),
});
export type Note = z.infer<typeof NoteSchema>;

export const NotesResponseSchema = z.object({
  place: PlaceHintSchema.extend({ label: z.string() }),
  notes: z.array(NoteSchema),
  /** "empty" means sources were too thin to say anything true. */
  status: z.enum(["ok", "empty"]),
  generatedAt: z.string(),
});
export type NotesResponse = z.infer<typeof NotesResponseSchema>;

export const ErrorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
