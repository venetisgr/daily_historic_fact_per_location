import { describe, expect, it } from "vitest";
import { ClaudeStoryteller } from "../src/storyteller.js";
import { StorytellerError, type Source } from "../src/types.js";

const source: Source = {
  id: "S1",
  key: "k",
  scope: "street",
  origin: "named",
  title: "Constitution Avenue",
  url: "https://en.wikipedia.org/wiki/Constitution_Avenue",
  publisher: "Wikipedia",
  text: "It was originally known as B Street and received its current name in 1931.",
  images: [],
};

const note = { title: "From B Street", body: "It was B Street until 1931.", era: "1931", scope: "street", sourceIds: ["S1"], imageId: null };

/** A storyteller wired to a canned Messages API reply; records what was sent. */
function tellerReplying(message: Record<string, unknown>, status = 200) {
  const sent: { headers?: Headers; body?: any } = {};
  const fetch = (async (_url: unknown, init?: RequestInit) => {
    sent.headers = new Headers(init?.headers);
    sent.body = JSON.parse(String(init?.body));
    const body = status === 200
      ? { id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, ...message }
      : message;
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  const teller = new ClaudeStoryteller({ apiKey: "test-key", model: "claude-haiku-5-5", workspaceId: "wrkspc_test", fetch });
  return { teller, sent };
}

describe("ClaudeStoryteller", () => {
  it("sends the sources, asks for JSON, and reads the answer past a thinking block", async () => {
    const { teller, sent } = tellerReplying({
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: JSON.stringify({ notes: [note] }) },
      ],
    });
    expect(await teller.write({ label: "Constitution Avenue, Washington" }, [source])).toEqual([note]);
    expect(sent.headers!.get("anthropic-workspace-id")).toBe("wrkspc_test");
    expect(sent.body.model).toBe("claude-haiku-5-5");
    expect(sent.body.output_config.format.type).toBe("json_schema");
    expect(sent.body.messages[0].content).toContain('<source id="S1" scope="street"');
    expect(sent.body.system).toContain("only what those sources say");
  });

  it("makes no call when there is nothing to draw on", async () => {
    const { teller, sent } = tellerReplying({});
    expect(await teller.write({ label: "Nowhere" }, [])).toEqual([]);
    expect(sent.body).toBeUndefined();
  });

  it("treats a refusal as no notes, even when it comes with prose", async () => {
    const { teller } = tellerReplying({ stop_reason: "refusal", content: [{ type: "text", text: "I can't help with that." }] });
    expect(await teller.write({ label: "x" }, [source])).toEqual([]);
  });

  it("fails loudly when the answer is cut off or malformed", async () => {
    const cut = tellerReplying({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"notes": [{"title": "Fr' }] });
    await expect(cut.teller.write({ label: "x" }, [source])).rejects.toBeInstanceOf(StorytellerError);
    const odd = tellerReplying({ stop_reason: "end_turn", content: [{ type: "text", text: '{"notes": [{"title": 5}]}' }] });
    await expect(odd.teller.write({ label: "x" }, [source])).rejects.toBeInstanceOf(StorytellerError);
  });

  it("wraps API errors", async () => {
    const { teller } = tellerReplying({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, 401);
    await expect(teller.write({ label: "x" }, [source])).rejects.toMatchObject({ name: "StorytellerError", message: "Claude API rejected the credentials" });
  });
});
