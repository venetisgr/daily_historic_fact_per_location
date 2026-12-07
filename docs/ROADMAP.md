# Roadmap

Status: ⬜ not started · 🔄 in progress · ✅ done

Each phase ends with something you can check yourself, listed under
"You can verify".

---

## 🔄 Phase 1: Walking skeleton

**Goal:** the whole loop works end to end, however plain: open, locate, get
real history notes with source links.

**Design**
- Monorepo: `app/` (Expo), `server/` (Hono on Cloudflare Workers), `shared/` (types).
- App: one screen. Asks for location, shows a list of note cards, pull to refresh.
  A debug field accepts typed coordinates so any place can be tried from anywhere.
- Server: `POST /v1/notes` with two gatherers (Wikipedia geosearch, and the
  History section of the street, neighborhood and city articles), one Claude
  call with structured output, the grounding check.
- Confirm the Wikimedia access approach (token and User-Agent) works from the
  deployed backend.
- Deploy the backend and a web preview of the app.

**You can verify**
- Open the web preview link on your iPhone, allow location, and see at least
  three notes about where you are, each with a working source link.
- Enter `38.9187, -77.2311` (Tysons) and get a note about its farmland and
  crossroads past before the 1950s and 60s.
- Enter `38.8921, -77.0260` (Constitution Ave NW) and get a note about the
  avenue itself, not just a nearby museum.
- The same app runs in Expo Go on your iPhone.

**Progress (2026-12-07)**
- ✅ Server pipeline, app screen, shared types; tests and a browser smoke test pass.
- ✅ Wikipedia access works from the server without a token (throttled at times; token still advised before launch).
- ✅ Claude-written notes work for both reference places and for a live unrecorded place (about 4 to 6 seconds each).
- ✅ Deployed: https://here-before.herebefore.workers.dev serves the web app and the API.
- ⬜ Expo Go on an iPhone.

---

## ⬜ Phase 2: Depth, relevance, and "random"

**Goal:** notes feel specific to the spot and fresh on each open.

**Design**
- Scope ladder (spot, street, neighborhood, city, county) with a badge on each card.
- More gatherers: Wikidata (dates, heritage listings), OpenStreetMap historic features.
- Ranker with a token budget that favors the most local sources.
- Seen-notes memory on device and a "Tell me another" action.
- Cell cache (about 150 m, 30 days).
- Honest empty state when sources are thin.
- Evaluation set of about 30 coordinates with a judge model scoring grounding (26 are already in `server/eval/locations.json`).
- Trial of the web search fallback behind a flag; keep only if the evaluation improves.

**You can verify**
- Reopen the app in the same place three times and see different notes first each time.
- Walk or type coordinates two blocks apart and get noticeably different notes.
- A second request for the same spot returns in under a second.
- The evaluation report shows at least 95% of notes supported by their cited source.

---

## ⬜ Phase 3: Pictures

**Goal:** notes show photos when they exist, with historic ones preferred.

**Design**
- Lead images from Wikipedia articles; geotagged photos from Wikimedia Commons.
- Historic photos from the Library of Congress matched by place name.
- Each image carries author, license and source; shown under the photo.
- Full-screen viewer with pinch to zoom.
- Notes without a fitting image show none rather than an unrelated one.

**You can verify**
- Constitution Ave shows at least one historic photograph with a credit line.
- Tapping a photo opens it full screen with author and license.
- No card shows a broken image or a photo of somewhere else.

---

## ⬜ Phase 4: Product polish

**Goal:** it looks and feels like an app worth keeping.

**Design**
- Visual design pass: typography, card layout, dark mode, app icon, splash.
- First-run screen explaining what it does before the location prompt.
- States for loading, no signal, location denied, nothing found.
- Small map showing where each note is anchored.
- Save a note; share a note as text plus link.
- Last results kept on device for offline viewing.
- VoiceOver labels and Dynamic Type.

**You can verify**
- A first-time open explains itself, then asks for location once.
- Airplane mode shows the last notes instead of an error.
- Sharing a note to Messages sends readable text with its source link.

---

## ⬜ Phase 5: Public-release hardening

**Goal:** safe to put in strangers' hands without surprise bills or bad content.

**Design**
- App Attest so only the genuine app can call the backend; per-device and
  per-IP rate limits.
- Daily spend cap that degrades to cached results, plus an alert to you.
- Privacy policy and support pages (hosted with the web preview).
- "Report a problem" on every note, stored for review; reported notes can be
  pulled from the cache.
- Attribution screen for Wikipedia, Wikimedia Commons, Library of Congress,
  OpenStreetMap.
- Error monitoring without tracking users.

**You can verify**
- Calling the API from outside the app is rejected.
- Hitting the rate limit shows a friendly message, not a crash.
- A reported note disappears on the next open.
- The privacy policy link opens from inside the app.

---

## ⬜ Phase 6: Ship to the App Store

**Goal:** approved and downloadable.

**Design**
- Expo cloud build for iOS; TestFlight build for you and friends first.
- Store listing: name, subtitle, description, keywords, screenshots, age
  rating, privacy "nutrition label".
- Fix TestFlight feedback, then submit for review.

**You can verify**
- You install the TestFlight build on your iPhone.
- The App Store listing is live after Apple's review.

---

Out-of-scope ideas (background walking mode, audio narration, Android and so
on) are parked in `IDEAS.md` once the project memory is set up.
