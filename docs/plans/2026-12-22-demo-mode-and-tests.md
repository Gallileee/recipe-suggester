# Demo mode, tests and CI

Goal: a reviewer can run and verify the project without an API key, and the web server cannot easily be
used by strangers to spend the owner's API money.

## Acceptance criteria

1. `npm run demo` (web) and `--demo` (CLI) return sample recipes through the same schema validation as
   real answers. The CLI, the page and every recipe title say they are samples.
2. Demo mode is only ever explicit (`--demo` or `PROVIDER=demo`). A missing or rejected key stays an error.
3. Tests with fake providers cover input validation, retry and backoff, answer validation, provider choice,
   the provider adapters' error mapping, the HTTP endpoints and the CLI. No test touches the network.
4. CI runs typecheck, build and tests; actions pinned to SHAs, `contents: read` only.
5. Each attack below was tried on the running server, and has a test.

## Attacks tried on the old server

| Attack | Before | Change |
| --- | --- | --- |
| Another website posts `text/plain` JSON to localhost | reached the provider | only `application/json` (needs a CORS preflight, which fails) |
| DNS rebinding (foreign `Host`) | reached the provider | loopback `Host` required when bound to loopback |
| Anyone on the same network | listened on all interfaces | binds to 127.0.0.1 unless `HOST` is set |
| Hammering the endpoint | no limit | global limit per minute, 429 + `Retry-After` |
| Huge body | refused at 10 kB, as 400 | 413, still 10 kB |
| `null` body, object as diet, 1e9 servings | 500 / accepted | 400 |
| Line breaks forging prompt lines | accepted | whitespace collapsed, lengths capped, system prompt treats input as data |
| `<script>` in an ingredient | rendered as text | unchanged, plus a Content-Security-Policy |
| API key in the browser | not present | provider error details now stay in the server log |

## Steps

Core (validation, demo provider), HTTP app split from its start-up so tests can inject a provider, CLI flag,
page, tests, CI, README.
