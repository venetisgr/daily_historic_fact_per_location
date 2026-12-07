# STATE

## Now
Phase 1 (walking skeleton): building `server/` pipeline and `app/` single screen.

## Next
1. Server: gatherers (Wikipedia geosearch + street/neighborhood/city history), storyteller, grounding check, `POST /v1/notes`.
2. App: one Expo screen (location, note cards, typed-coordinates debug field).
3. Live end-to-end run for Tysons and Constitution Ave (blocked on items below).
4. Deploy backend + web preview (blocked on a Cloudflare account).

## Blocked on the user
- Anthropic workspace ID (`wrkspc_...`): the supplied key is not scoped to a workspace, so every call is rejected without it.
- Wikimedia API token: anonymous Wikipedia calls from this cloud address get HTTP 429.
- Cloudflare account/token for deployment.

## Decisions
<!-- One dated line per decision, newest last. -->
- 2026-12-07: Expo / React Native instead of native Swift (no Mac needed; testable in the cloud session).
- 2026-12-07: Content = real sources + AI storyteller grounded in them.
- 2026-12-07: Target a public App Store release.
- 2026-12-07: Storyteller model is `claude-haiku-5-5` for now (user asked for the cheapest option); revisit with the Phase 2 evaluation.
- 2026-12-07: Web search fallback uses Claude's built-in web search tool, not a separate SERP API subscription; trial in Phase 2.
