# STATE

## Now
Phase 1 is live at https://here-before.herebefore.workers.dev (web build + API on
one Cloudflare Worker, Claude-written notes). The only Phase 1 item left is a
run on a real iPhone in Expo Go.

## Verified so far (2026-12-07)
- `npm test`: 94 server tests pass (unit, fixture replay, stubbed Claude replies). `npm run typecheck`: clean.
- `app/e2e/smoke.mjs`: web build in headless Chromium at iPhone size with mocked GPS, 15 checks pass (re-run after the ordering change).
- `npx expo-doctor`: 20/20. `npx expo export --platform ios` bundles.
- Deployed with `npm run deploy -w server`. On the live site: `/health` 200; Tysons and Constitution Ave return Claude-written notes in about 5 to 6 s; a phone-sized headless browser with mocked GPS at Tysons shows the notes with 0 page errors. Wikipedia answered from Cloudflare's addresses without throttling in these runs.
- Live server run against real Wikipedia + Nominatim for an unrecorded place (Beacon St, Boston) with `STORYTELLER=excerpt`: street, neighborhood and city articles all resolved (run before the matcher was tightened; the recorded locations were re-recorded live afterwards).
- Claude-written notes (Haiku 5.5, low effort): `scripts/try-storyteller.ts` on both reference places meets the Phase 1 criteria (Tysons: Peach Grove, the 1950s rural crossroads; Constitution Ave: B Street, the canal, the 1931 renaming). About 20 specific claims were checked by hand against the source text and all were supported.
- Full live path (real server, live Wikipedia, real Claude) for an unrecorded place, St Peter Street in New Orleans: six notes in 6.1 s.
- Independent review done; all nine findings addressed, each with a test where the code is testable offline.

## Shareable preview
- The live link is the real thing to share.
- The artifact "Here Before Preview" (slug `564e547b-1c3a-4d68-8dfc-e04b6cbc0da9`, shared by the user with people outside their organization) is a saved copy of the latest all-places run plus what it showed. Rebuild with `node server/scripts/try-areas.mjs <url> results.json` then `node server/scripts/build-preview.mjs results.json`, and republish `preview/` in replace mode.

## Areas tried on the live site (latest run 2026-12-08)
28 places in `server/eval/locations.json` (the two original examples plus 26 more), run with `node server/scripts/try-areas.mjs <url>`: US cities, suburbs, small towns, farmland, a national park, a remote interstate, and London, Paris, Tokyo, Sydney, Dublin, Rome, Mexico City, plus open sea. Latest run: 28 of 28 returned notes, 140 notes, median 5.7 s, 10 undated. Farmland returned nothing until the county fallback was added. Claims hand-checked against live sources for Fairfax City (12) and Barton County, Kansas (7): all supported. This list is the seed for the Phase 2 evaluation set.

Known rough edges from that run:
- Web geocoder (Nominatim) names can be odd: Tokyo gave street "B1F". iPhones use Apple's geocoder instead, untested.
- Places whose only material is recent get recent notes (a 2018 geyser eruption, a 2001 tornado).
- "Undated" notes still appear (sorted last); some are present-day descriptions.
- Headlines are not checked by the gate. One overstated ("once named for Jefferson" for a street that nearly was); the prompt now demands literal headlines and the next full run read plainly, but nothing enforces it.

## Not yet verified
- Grounding at scale: hand-checks only so far. One low-effort run titled a note "A cold war microwave tower" from a two-sentence stub that never says "cold war"; stubs are now excluded, but only the Phase 2 evaluation set can say how often the model adds unsourced facts.
- The app on a real iPhone in Expo Go (native geocoder path and its abbreviations, safe areas, re-locating when the app comes back to the foreground).
- The daily cap on the live site (`USAGE` KV counter, 500/day): unit-tested through the `admit` hook, not exercised to the limit in production.
- Behaviour when Wikipedia throttles Cloudflare's addresses (it would return 503 "try again"); not seen yet.

## Next
1. User opens the live link on an iPhone (Safari), then tries Expo Go.
2. Phase 2 (see ROADMAP), starting with the evaluation set and the cell cache.

## Blocked on the user
- Nothing blocks Phase 2.
- Before public launch: rotate the Anthropic key and the Cloudflare token (both were pasted into chat), and get a Wikimedia API token.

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
- 2026-12-07: One Worker serves both the web build (static assets) and the API, so the preview is a single same-origin link. workers.dev subdomain: `herebefore`.
- 2026-12-07: The hosted API has a soft cap of 500 lookups a day (KV counter) until per-device limits arrive in Phase 5.
- 2026-12-07: An article reached through a redirect (a whole state route) is used only if it has an outright History section; otherwise the street gets no source.
- 2026-12-07: When no town or neighborhood article is found, the county's article is looked up (scope "region") so rural places still get a story.
- 2026-12-07: A note citing only nearby landmarks takes its badge from their distance; "this street" requires citing the street's own article.
