# CLAUDE.md

## Project
"Here Before" (working title): an iPhone app that shows short, source-grounded
history notes, with photos, about wherever the user is standing. Headed for a
public App Store release. Full picture: docs/ARCHITECTURE.md

## Commands
- Setup: `npm install` (root; npm workspaces: shared, server, app)
- Run server: `npm run dev -w server` (Node, port 8787; reads server/.dev.vars)
- Run app (web): `npm run web -w app`
- Browser smoke test (offline, recorded data): see README "Check it"
- Test: `npm test`
- Typecheck: `npm run typecheck`

## Conventions
- TypeScript everywhere. Expo SDK 58 (expo-router, routes in `app/src/app`) app; read `app/AGENTS.md` before touching Expo APIs, Hono server that runs on both
  Node and Cloudflare Workers, zod schemas in `shared/` imported by both sides.
- Every note must cite sources it was given; `server/src/grounding.ts` enforces it.
  Never loosen it to make output look fuller.
- Claude calls go through `@anthropic-ai/sdk` only. Model comes from the
  `STORYTELLER_MODEL` setting; do not hardcode a model in code paths.
- Secrets live in `server/.dev.vars` (git-ignored) and the host's secret store.
  Never commit or print them.
- External sources sit behind gatherer interfaces; tests use recorded fixtures,
  not the network.

## Memory
Read docs/STATE.md and the current docs/ROADMAP.md phase at session start;
update STATE.md after every task. Record lessons in docs/LESSONS.md (one per
entry, one-line summary, why it mattered; update rather than duplicate;
remove ones proven wrong). Park out-of-scope ideas in docs/IDEAS.md.

## Working rules
Verify before claiming done — point to real tool output. Small commits after
each verified change. Two failures on one approach → record the lesson and
change course. Only interrupt the user for the irreversible, scope changes,
or questions only they can answer.
