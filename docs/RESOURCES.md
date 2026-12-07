# Resources and decisions needed

Ordered by when work stops without each one. Secrets are never pasted into
chat or committed to the repo: they go through the secure credential form in
this session and into the backend's secret store.

## Needed to start Phase 1

| # | What | Why | How |
|---|---|---|---|
| 1 | **Anthropic API key** | The backend calls Claude to write the notes. | Create one at console.anthropic.com (separate from a claude.ai login; needs billing set up). I will request it through the secure form when the first Claude call is ready to test. |
| 2 | **Model choice** (decision) | Sets cost per uncached lookup. | Default is Claude Opus 5.5 (about 4 cents per uncached lookup). Claude Haiku 5.5 is about a tenth of a cent with lower writing quality. Suggestion: start on the default, then let the Phase 2 evaluation show whether a cheaper model holds quality. |
| 3 | **Wikimedia API token** | Anonymous Wikipedia calls from cloud servers get rate limited (seen during planning). | Free: create an account at api.wikimedia.org and make a personal API token. Supplied through the secure form. |
| 4 | **Network access for this cloud environment** | Development and tests here need to reach Wikipedia, Wikidata, Commons, the Library of Congress and OpenStreetMap. Two of these timed out or reset during planning. | I will propose the exact hosts when Phase 1 starts; you approve in a prompt. |

## Needed by the end of Phase 1

| # | What | Why | How |
|---|---|---|---|
| 5 | **Cloudflare account** (free tier) | Hosts the backend and the web preview you open on your phone. | Sign up at cloudflare.com, then create an API token with Workers permissions. Alternative hosts are possible if you prefer one. |
| 6 | **Expo Go on your iPhone** | Runs the real app on your phone without a Mac. | Free from the App Store. It needs a development server your phone can reach: either a computer of yours running one command, or a cloud build (item 9). Phase 1 confirms which path suits you. |

## Needed for Phase 5

| # | What | Why |
|---|---|---|
| 7 | **Contact email for the app** | Required in the privacy policy, App Store support field, and the User-Agent that Wikimedia asks API clients to send. A dedicated address is better than a personal one. |
| 8 | **Monthly spend ceiling** (decision) | The app is free to users, so you pay for Claude usage. The daily cap is derived from this number. |

## Needed for Phase 6

| # | What | Why |
|---|---|---|
| 9 | **Apple Developer Program membership** ($99 per year) | Required for TestFlight and the App Store. Enrollment can take a day or two, so start it during Phase 4. |
| 10 | **Expo account** (free) | Builds the iOS app in the cloud, no Mac needed. |
| 11 | **App name, icon direction, bundle id** (decision) | Working title is "Here Before". The name must be unique on the App Store. |

## Decisions already made

| Date | Decision |
|---|---|
| 2026-12-07 | Build with Expo / React Native rather than native Swift. |
| 2026-12-07 | Content is real sources plus an AI storyteller grounded in them. |
| 2026-12-07 | Target a public App Store release. |

## Open questions that do not block Phase 1

- Launch scope: English only at first? (Wikipedia coverage works worldwide, but
  notes would be in English.)
- Is "open the app and read" the whole experience, or do you eventually want it
  to speak notes aloud or nudge you while walking? Currently parked as later ideas.
