# Here Before

An iPhone app that tells you the history of wherever you are standing: the
street, the neighborhood, the town. Notes are written from real sources and
link back to them. Working title; see `docs/` for the plan.

**Live preview:** https://here-before.herebefore.workers.dev (open on a phone and allow location).

## Layout

- `app/`: the Expo (React Native) app. Runs on iPhone and in a browser.
- `server/`: the API. Finds sources for a location and writes the notes.
- `shared/`: request and response types used by both.
- `docs/`: architecture, roadmap, what is needed from you, and working state.

## Run it

```bash
npm install
```

**Server.** Copy `server/.dev.vars.example` to `server/.dev.vars` and fill it in, then:

```bash
npm run dev -w server
```

It listens on port 8787. To run without a Claude key (notes become plain
excerpts from the sources), set `STORYTELLER=excerpt` in `.dev.vars`.

**App in a browser.**

```bash
npm run web -w app
```

**App on your iPhone.** Install Expo Go from the App Store. On a computer on
the same Wi-Fi as the phone, set `EXPO_PUBLIC_API_URL` in `app/.env` to that
computer's address (for example `http://192.168.1.20:8787`), then:

```bash
npm run start -w app
```

Scan the QR code with the iPhone camera.

## Check it

```bash
npm test
```

```bash
npm run typecheck
```

Browser test of the whole loop, offline, against recorded Wikipedia data:

```bash
(cd server && npx tsx scripts/replay-server.ts) &
(cd app && EXPO_PUBLIC_API_URL=http://localhost:8787 npx expo export --platform web && node e2e/smoke.mjs)
```

## Deploy

The app's web build and the API are served from one Cloudflare Worker.
With `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` set in your shell:

```bash
npm run deploy -w server
```

Secrets are set once with `npx wrangler secret put ANTHROPIC_API_KEY` (and
`ANTHROPIC_WORKSPACE_ID` if the key needs one), run from `server/`. Lookups are
capped per day by `DAILY_LOOKUP_LIMIT` in `server/wrangler.toml`.
