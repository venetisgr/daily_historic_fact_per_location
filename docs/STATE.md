# STATE

## Now
Phase 1 works end to end with Claude-written notes. What remains of Phase 1 is
deployment (needs a Cloudflare account) and a run on a real iPhone.

## Verified so far (2026-12-07)
- `npm test`: 87 server tests pass (unit, fixture replay, stubbed Claude replies). `npm run typecheck`: clean.
- `app/e2e/smoke.mjs`: web build in headless Chromium at iPhone size with mocked GPS, 15 checks pass (re-run after the ordering change).
- `npx expo-doctor`: 20/20. `npx expo export --platform ios` bundles.
- `npx wrangler deploy --dry-run` bundles the Worker (345 KB gzipped). Not deployed.
- Live server run against real Wikipedia + Nominatim for an unrecorded place (Beacon St, Boston) with `STORYTELLER=excerpt`: street, neighborhood and city articles all resolved (run before the matcher was tightened; the recorded locations were re-recorded live afterwards).
- Claude-written notes (Haiku 5.5, low effort): `scripts/try-storyteller.ts` on both reference places meets the Phase 1 criteria (Tysons: Peach Grove, the 1950s rural crossroads; Constitution Ave: B Street, the canal, the 1931 renaming). About 20 specific claims were checked by hand against the source text and all were supported.
- Full live path (real server, live Wikipedia, real Claude) for an unrecorded place, St Peter Street in New Orleans: six notes in 6.1 s.
- Independent review done; all nine findings addressed, each with a test where the code is testable offline.

## Shareable preview
A static click-through page built by `server/scripts/build-preview.ts` (recorded sources for the two reference places, notes written by Claude at build time, no live location) is published as the artifact "Here Before Preview", slug `564e547b-1c3a-4d68-8dfc-e04b6cbc0da9`. Rebuild and republish it when the look changes; retire it once the hosted preview exists.

## Not yet verified
- Grounding at scale: hand-checks only so far. One low-effort run titled a note "A cold war microwave tower" from a two-sentence stub that never says "cold war"; stubs are now excluded, but only the Phase 2 evaluation set can say how often the model adds unsourced facts.
- The app on a real iPhone in Expo Go (native geocoder path and its abbreviations, safe areas, re-locating when the app comes back to the foreground).
- `server/src/worker.ts` deployed on Cloudflare Workers (it bundles; never run there).

## Next
1. Deploy server (Workers) and web preview (Pages); share the link.
2. User tries Expo Go on an iPhone.
3. Then Phase 2 (see ROADMAP), starting with the evaluation set.

## Blocked on the user
- Cloudflare account + API token for deployment (the real live preview).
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
- 2026-12-07: A place name matches an article only when the title IS the name (plus an optional qualifier); streets also follow redirects, accepted only if the target is geotagged nearby or its text names the town.
- 2026-12-07: The grounding gate rejects a note citing any unknown source id, and clamps a note's scope to its most local cited source.
- 2026-12-07: No prompt caching for now: the system prompt is far below the minimum cacheable size, so the marker would do nothing.
- 2026-12-07: Storyteller runs at low effort by default: about 4 to 6 s per uncached lookup versus 9 to 15 s at medium, with no quality difference visible in hand-checks. Re-test with the evaluation set.
- 2026-12-07: Nearby articles under 400 characters are not sent to the storyteller (no history in them, and they invite padding from memory).
- 2026-12-07: The server, not the model, orders notes: the street's story, then neighborhood and town, then nearby landmarks; undated notes last.
