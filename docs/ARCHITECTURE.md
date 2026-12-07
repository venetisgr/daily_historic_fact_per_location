# Architecture

Working title: **Here Before** (name is an open decision, see `RESOURCES.md`).

## What it is

An iPhone app you open wherever you are. It shows a handful of short history
notes about that spot: the street you are on, the neighborhood, the town. Each
note is grounded in a real source and links to it, and shows a photo when one
exists.

Two reference cases drive the design:

- **Constitution Ave NW, Washington DC**: a street with its own documented
  history (laid out as B Street over the filled-in Washington City Canal,
  renamed in 1931). The app should tell the *street's* story.
- **Tysons, Virginia**: no notable article for the exact spot. The app should
  fall back to the *area's* story (a rural crossroads and farmland until the
  1950s and 60s).

So the core problem is not "find the nearest Wikipedia article". It is "always
have something true and interesting to say, at the most specific level the
sources support".

## Components

```
┌──────────────────────┐        ┌────────────────────────────────────┐
│ iPhone app (Expo)    │  HTTPS │ Backend API (Cloudflare Worker)    │
│                      │───────▶│                                    │
│ • gets GPS fix       │        │ 1. place resolver                  │
│ • reverse-geocodes   │        │ 2. source gatherers (parallel)     │
│ • shows note cards   │◀───────│ 3. ranker / trimmer                │
│ • remembers seen     │  JSON  │ 4. storyteller (Claude)            │
│   notes on device    │        │ 5. grounding check                 │
└──────────────────────┘        │ 6. cell cache (KV)                 │
                                │ 7. abuse + spend guard             │
                                └───────┬────────────────┬───────────┘
                                        │                │
                          Wikipedia / Wikidata /     Claude API
                          Commons / LoC / OSM
```

### App (`app/`)

Expo (React Native, TypeScript, expo-router). One codebase runs on iOS and as a
web page, which is what lets it be tested without a Mac.

| Piece | Responsibility |
|---|---|
| Location | `expo-location`, foreground "when in use" permission only. One fix when the app opens, refresh on pull or after moving ~150 m. |
| Place label | On-device reverse geocode (street, neighborhood, city, region). Free, no key. Sent to the backend as a hint. |
| Notes feed | Cards: title, 2 to 4 sentences, era, scope badge ("this street", "this neighborhood", "this city"), photo, source link. |
| Seen store | Local list of note ids already shown, so reopening in the same place surfaces different notes first. |
| Photo viewer | Full-screen image with credit and license. |
| Settings / About | Sources and attribution, privacy policy, report a problem. |

No accounts. The app never holds an API key.

### Backend (`server/`)

TypeScript on Cloudflare Workers, using Hono for routing. Chosen because it is
free at this scale, deploys in seconds, has a built-in key-value cache, and runs
locally in this development environment for tests. Hono also runs on plain
Node, so moving hosts later is cheap.

One main endpoint:

```
POST /v1/notes
{ lat, lon, accuracyM, place: { street?, neighborhood?, city?, region?, country? }, seen: [noteId] }
→ { place, notes: [Note], generatedAt, cache: "hit" | "miss" }
```

Pipeline inside it:

1. **Place resolver.** Normalizes the place hint into a ladder of scopes:
   `spot (≤150 m) → street → neighborhood → city → county`.
2. **Source gatherers**, run in parallel, each returning `Source` records
   `{ id, scope, title, url, license, text, images[] }`:
   - Wikipedia geosearch: articles geotagged near the point.
   - Wikipedia title search: the street name plus city, the neighborhood, the
     city. Pulls the "History" section rather than the whole article.
   - Wikidata: nearby items with inception dates and heritage status (for
     example National Register of Historic Places).
   - Wikimedia Commons geosearch: geotagged photos with author and license.
   - Later phases: Library of Congress photo search, OpenStreetMap `historic=*`
     features.
3. **Ranker / trimmer.** Scores sources by scope specificity, distance, and
   history density, then trims to a token budget so the storyteller sees the
   most local material first.
4. **Storyteller.** One Claude call. Input: the trimmed sources with ids.
   Output (structured JSON): 5 to 8 notes, each
   `{ title, body, era, scope, sourceIds[], imageId? }`. Instructions: every
   claim must come from the supplied sources; prefer the most specific scope;
   write nothing rather than guess.
5. **Grounding check.** Server-side validation that every `sourceId` and
   `imageId` exists in what was supplied. Notes failing it are dropped. If no
   notes survive, the response says so honestly rather than inventing filler.
6. **Cell cache.** Results are stored by geohash cell (precision 7, roughly
   150 m) plus street name, for 30 days. Most opens in a populated place become
   cache hits: instant and free.
7. **Abuse and spend guard.** Per-device and per-IP rate limits, a global daily
   spend cap that degrades to cache-only, and (Phase 5) Apple App Attest so
   only the real app can call the API.

### Shared (`shared/`)

Zod schemas and TypeScript types for `Note`, `Source`, request and response,
imported by both app and server so they cannot drift.

## Claude usage

- **Shape:** a single Messages API call per cache miss. No agent loop.
- **Model:** set by `STORYTELLER_MODEL`; currently `claude-haiku-5-5`, the
  cheapest option, at roughly a tenth of a cent per uncached lookup. Whether
  its writing and grounding are good enough is a Phase 2 evaluation question.
- **Structured output:** `output_config.format` with a JSON schema, via the
  official `@anthropic-ai/sdk`. This guarantees parseable notes.
- **Grounding:** notes carry `sourceIds` that the server validates. The API's
  built-in citations feature is not used because it cannot be combined with
  structured output.
- **Prompt caching:** not used yet. The system prompt is far below the minimum
  cacheable size; revisit if it grows.
- **Refusals and errors:** a refusal yields no notes and an API error yields a
  "try again" message; neither ever produces an invented note.
- **Grounding gate:** besides checking cited source ids, the server drops any
  note that states a year its cited sources never mention.
- **Web search fallback (later, optional):** Claude's web search tool can fill
  in when retrieval is thin (ordinary suburban streets). It costs more and is
  harder to ground, so it sits behind a flag in Phase 2 and only ships if the
  evaluation set shows it helps without adding errors.

## Data flow for one open

1. App gets a GPS fix and a place label.
2. App posts to `/v1/notes` with the ids it has already shown.
3. Backend checks the cell cache. Hit: reorder so unseen notes come first, return.
4. Miss: gather sources, rank, call Claude, validate, cache, return.
5. App renders cards, loads images directly from Wikimedia or LoC.

## Privacy

- Location is used only to fetch notes. The backend rounds coordinates to the
  cache cell and does not store them against any device or person.
- No accounts, no ad SDKs, no third-party analytics.
- Photos load from Wikimedia and LoC directly, which the privacy policy states.

## Testing strategy

- **Unit:** ranker, grounding check, cache keys, schema validation.
- **Recorded fixtures:** saved source responses for the reference locations so
  tests run offline and deterministically.
- **Evaluation set:** about 30 real coordinates (dense city, suburb, rural,
  non-US). A judge model scores each note for "supported by its cited source".
  This is the gate for any prompt, model, or source change.
- **End-to-end:** the web build driven in a headless browser with a mocked
  location, with screenshots.
- **On device:** Expo Go on the user's iPhone at each phase end.

## Open risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| Wikimedia rate limits shared cloud addresses | Observed during planning: anonymous Wikipedia API calls from this cloud environment returned "too many requests". A Worker also uses shared addresses. | Use a free Wikimedia API token and a compliant User-Agent; cache aggressively; keep gatherers behind an interface so a host change is easy. Verify in Phase 1 before building further. |
| Thin coverage on ordinary streets | The "random history of this exact road" promise is hardest where nothing is written down. | Scope ladder guarantees a neighborhood or city story; add OSM and LoC; evaluate web search fallback. |
| Wrong history stated confidently | Trust is the product. | Source-only prompt, server-side grounding check, evaluation gate, visible source link on every note, report button. |
| Cost on a free public app | Each uncached lookup costs real money. | Cell cache, rate limits, daily spend cap, model choice. |
| Image licensing | Commons images need author and license shown. | Attribution captured at gather time and always displayed; only free-licensed or public-domain images. |
| App Store review | AI-generated content and location use get scrutiny. | Clear purpose string, privacy policy, report mechanism, sources shown. |
| Testing on a real iPhone without a Mac | Expo Go needs a dev server the phone can reach. | Hosted web preview for every phase; device path confirmed in Phase 1. |
