# LESSONS

<!-- One lesson per entry, one-line summary first. Corrections and
     confirmed approaches both. Don't duplicate what the repo or chat
     history already records; update entries rather than adding twins;
     remove entries proven wrong. Check before non-trivial attempts. -->

## Wikipedia throttles this cloud address; wait out Retry-After, never disguise the client
- What happened: `en.wikipedia.org/w/api.php` returned 429 with `retry-after: 36` on first contact, with a descriptive User-Agent. Waiting the stated time and retrying succeeded, and later bursts of 6 to 7 calls went through untouched. Wikidata SPARQL, Nominatim and DBpedia answered 200 throughout.
- Why it mattered: the limit belongs to the shared egress address, so it comes and goes regardless of our own request rate. Changing the User-Agent to look like a browser is evasion and is not acceptable.
- Do instead: `politeJsonFetcher` honours Retry-After up to `UPSTREAM_MAX_RETRY_WAIT_MS` (generous in dev, zero on the request path). Tests replay recorded fixtures and never touch the network. Use a Wikimedia API token before public traffic.

## The supplied Anthropic key needs a workspace header
- What happened: key prefix `sk-ant-usr-`; every call fails with "not scoped to a workspace" until `anthropic-workspace-id: wrkspc_...` is sent. The key cannot list workspaces itself.
- Why it mattered: looks like an auth failure but is a missing setting.
- Do instead: set `ANTHROPIC_WORKSPACE_ID` in `server/.dev.vars`; the client passes it as a default header.

## Search hits near the point are not automatically the article you asked for
- What happened: searching "Leesburg Pike Tysons" returned the town article "Tysons, Virginia", geotagged 120 m away, and the first matcher accepted it as the street. A substring title check was then also too loose: "E Street" matched "State Street Historic District", and stripping a leading direction turned "West Virginia Avenue" into "Virginia Avenue" (found by independent review).
- Why it mattered: the storyteller would be handed another place's history, and the grounding gate cannot catch that because the note really does match its source.
- Do instead: the title's core must equal the name (`splitTitle`), only trailing quadrant suffixes are stripped, and no-coordinate candidates need the place named in their qualifier. Aliases ("Leesburg Pike" → "Virginia State Route 7") come only through the redirect lookup with its own evidence check. When unsure, return nothing.

## A dense downtown returns enough nearby articles to bury the street
- What happened: on Constitution Ave, 14 geotagged buildings within 250 m filled the source list and the street and city articles were cut.
- Why it mattered: the app's core promise is the street's own story first.
- Do instead: `rankAndTrim` places named articles first unconditionally and caps nearby ones (8).

## Phones and encyclopedias spell places differently
- What happened: iOS returns "Chain Bridge Rd" and "VA"; Wikipedia titles say "Chain Bridge Road" and "Virginia". The web path (Nominatim) never showed this, so it would only have failed on a real iPhone.
- Why it mattered: the street lookup silently returns nothing and the app's main promise quietly degrades.
- Do instead: every place hint goes through `normalizePlace` (street-type and US state expansion) before any lookup. This is from reading expo-location's iOS source, not from a device; confirm on the first Expo Go run.

## The year check cannot catch facts the model adds from memory
- What happened: at low effort Haiku titled a note "A cold war microwave tower" from a 219-character stub that only said "classified military microwave tower". No year was involved, so the gate passed it. Separately, the gate correctly dropped a note saying "2016" where the source said "the next summer" after November 2015.
- Why it mattered: the gate proves provenance and dates, not meaning. Thin sources are where padding from memory happens.
- Do instead: keep stubs away from the storyteller (`MIN_NEARBY_CHARS`), and build the Phase 2 evaluation set with a judge model before trusting any prompt, effort or model change. Consider an online verifier pass if the evaluation shows a real rate of unsourced claims.

## Build the web app for the place it will be served from
- What happened: the browser smoke test builds `app/dist` pointing at `http://localhost:8787`; deploying that same folder would have shipped a site that calls localhost.
- Why it mattered: the page loads fine and only fails when it asks for notes, which is easy to miss.
- Do instead: always deploy with `npm run deploy -w server`, which rebuilds with `EXPO_PUBLIC_API_URL=/` first. After deploying, load the live page in a browser rather than only curling the API.

## A brand-new workers.dev address fails TLS for a minute or two
- What happened: right after registering the subdomain and deploying, every request failed with a TLS handshake alert; it worked on the third try about a minute later.
- Why it mattered: it looks like a broken deploy or a blocked host.
- Do instead: wait and retry before changing anything.

## Try many kinds of place before trusting a location feature
- What happened: two reference places passed everything; 26 varied ones exposed an empty result on farmland (no town article), an administrative name shown as the neighbourhood ("Manhattan Community Board 5"), a footway name shown as the street, "O'Connell Street Lower" missing its article, and landmark notes badged "this street".
- Why it mattered: each was invisible in the fixtures and each would have been a first impression for some user.
- Do instead: after any change to geocoding, matching, ranking or the prompt, run `server/scripts/try-areas.mjs` against a deployed or local server and read the output; add any new failing place to `server/eval/locations.json`.
