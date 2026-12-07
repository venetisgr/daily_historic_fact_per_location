import {
  ErrorResponseSchema,
  NotesResponseSchema,
  type NotesRequest,
  type NotesResponse,
} from "@herebefore/shared";

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");

/** A failure with a message that is safe to show to the person using the app. */
export class NotesError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "NotesError";
  }
}

const REQUEST_TIMEOUT_MS = 45_000;

export async function fetchNotes(request: NotesRequest): Promise<NotesResponse> {
  // AbortSignal.timeout is not available in every React Native runtime.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  } catch {
    throw controller.signal.aborted
      ? new NotesError("That took too long. Try again in a moment.", "timeout")
      : new NotesError("Can't reach the history service. Check your connection and try again.", "network");
  } finally {
    clearTimeout(timer);
  }

  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = ErrorResponseSchema.safeParse(body);
    throw parsed.success
      ? new NotesError(parsed.data.error.message, parsed.data.error.code)
      : new NotesError("Something went wrong fetching notes.", "http");
  }
  const parsed = NotesResponseSchema.safeParse(body);
  if (!parsed.success) throw new NotesError("The history service sent something unexpected.", "schema");
  return parsed.data;
}
