# STATE

## Now
Phase 1 (walking skeleton) is built and verified everywhere it can be without
the user: waiting on a workspace ID to run Claude live, and on a Cloudflare
account to deploy.

## Verified so far (2026-12-07)
- `npm test`: server unit + fixture-replay tests pass. `npm run typecheck`: clean.
- `app/e2e/smoke.mjs`: web build in headless Chromium at iPhone size, mocked GPS, all checks pass.
- Live server run against real Wikipedia + Nominatim for an unrecorded place (Beacon St, Boston) with `STORYTELLER=excerpt`: street, neighborhood and city articles all resolved.
- Real Claude call reaches the API and fails only on the missing workspace header (surfaces as HTTP 502 `storyteller_unavailable`).

## Not yet verified
- Notes actually written by Claude (prompt quality, structured output round-trip).
- The app on a real iPhone in Expo Go (native geocoder path, safe areas).
- `server/src/worker.ts` on Cloudflare Workers.

## Next
1. Add `ANTHROPIC_WORKSPACE_ID` to `server/.dev.vars`; run Tysons + Constitution Ave live; tune the prompt against the acceptance criteria.
2. Deploy server (Workers) and web preview (Pages); share the link.
3. User tries Expo Go on an iPhone.
4. Then Phase 2 (see ROADMAP).

## Blocked on the user
- Anthropic workspace ID (`wrkspc_...`), or a key scoped to one workspace.
- Cloudflare account + API token for deployment (also what makes a shared live preview possible).
- Wikimedia API token: recommended before public traffic, not blocking development.

## Decisions
<!-- One dated line per decision, newest last. -->
- 2026-12-07: Expo / React Native instead of native Swift (no Mac needed; testable in the cloud session).
- 2026-12-07: Content = real sources + AI storyteller grounded in them.
- 2026-12-07: Target a public App Store release.
- 2026-12-07: Storyteller model is `claude-haiku-5-5` for now (user asked for the cheapest option); revisit with the Phase 2 evaluation.
- 2026-12-07: Web search fallback uses Claude's built-in web search tool, not a separate SERP API subscription; trial in Phase 2.
- 2026-12-07: Named articles (street, neighborhood, city) are always sent to the storyteller ahead of merely-nearby ones; a search hit only counts as "the street's article" if its title names the street.
- 2026-12-07: Lead images ship in Phase 1 with a link to the file page for credit; full author/license text stays in Phase 3.
- 2026-12-07: Seen-note memory deferred to Phase 2 with the rest of the "random" work.
