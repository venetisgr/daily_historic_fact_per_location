# LESSONS

<!-- One lesson per entry, one-line summary first. Corrections and
     confirmed approaches both. Don't duplicate what the repo or chat
     history already records; update entries rather than adding twins;
     remove entries proven wrong. Check before non-trivial attempts. -->

## Wikipedia rejects anonymous API calls from this cloud address (HTTP 429)
- What happened: `en.wikipedia.org/w/api.php` and `api.wikimedia.org` returned 429 with `retry-after: 36` on the very first request, with a descriptive User-Agent. Wikidata SPARQL, Nominatim and DBpedia answered 200.
- Why it mattered: the limit is on the shared egress address, not on our request rate, so slowing down does not fix it. Changing the User-Agent to look like a browser is evasion and is not acceptable.
- Do instead: authenticate with a Wikimedia API token (`WIKIMEDIA_TOKEN`); keep tests on recorded fixtures so they never need the network.

## The supplied Anthropic key needs a workspace header
- What happened: key prefix `sk-ant-usr-`; every call fails with "not scoped to a workspace" until `anthropic-workspace-id: wrkspc_...` is sent. The key cannot list workspaces itself.
- Why it mattered: looks like an auth failure but is a missing setting.
- Do instead: set `ANTHROPIC_WORKSPACE_ID` in `server/.dev.vars`; the client passes it as a default header.
