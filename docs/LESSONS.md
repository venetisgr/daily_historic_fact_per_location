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
- What happened: searching "Leesburg Pike Tysons" returned the town article "Tysons, Virginia" second; it was geotagged 120 m away, so the first matcher accepted it as the street's article.
- Why it mattered: the storyteller would have been told the town's history was the street's history.
- Do instead: a named lookup accepts a candidate only if its title contains the name being looked up (`WikipediaGatherer.article`). Roads known under a route number (Leesburg Pike is Virginia State Route 7) are therefore missed for now; resolving redirects is Phase 2 work.

## A dense downtown returns enough nearby articles to bury the street
- What happened: on Constitution Ave, 14 geotagged buildings within 250 m filled the source list and the street and city articles were cut.
- Why it mattered: the app's core promise is the street's own story first.
- Do instead: `rankAndTrim` places named articles first unconditionally and caps nearby ones (8).
