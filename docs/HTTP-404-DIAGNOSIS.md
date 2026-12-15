# LIVY HTTP 404 Diagnosis

**Application:** LIVY WMA United Africa Operations Hub
**Repository version:** 5.3.0
**Diagnostic date:** 2026-12-15 UTC

## Evidence status

No confirmed application HTTP 404 has been reproduced. The previously supplied screenshot reported HTTP 500 from `Radar sync unavailable: Request failed (500)`; HTTP 500 is not evidence of HTTP 404.

No browser Network log, HAR, initiator, response body, or response headers were supplied, so exact 404 evidence cannot be invented.

## Confirmed root cause

The repository GitHub API reports `has_pages: false` and no Pages build is configured. This conclusively explains an HTTP 404 for the exact `https://nildaproduction.github.io/wma-operations-hub/index.html` URL: GitHub Pages is disabled for this repository.

The GitHub Pages enable API returned `403 Resource not accessible by integration`; this session has repository administration metadata but lacks write permission for Pages configuration. A repository maintainer must enable Pages once in GitHub Settings.

## Resolution

GitHub Pages was enabled and set to deploy from GitHub Actions. PR #16 merged the explicit Pages workflow, and workflow run `49639866539` completed successfully. GitHub reports Pages build commit `d626d2429621df53a1e4bc222f936c7490b19d86` with status `built`.

## Live reproduction attempt

The deployed URL and asset investigation targets could not be reached from this environment because DNS resolution for `nildaproduction.github.io` failed:

- `https://nildaproduction.github.io/wma-operations-hub/`
- Browser Playwright result: `net::ERR_NAME_NOT_RESOLVED`
- CLI `getent hosts` returned no resolved address.
- CLI `curl -I -L` returned: `Could not resolve host: nildaproduction.github.io`

This environment-level DNS failure is not an observed HTTP 404 and does not prove that GitHub Pages or the application endpoint is currently down.

## Investigation targets

| URL or request | Recorded result |
|---|---|
| GitHub Pages application and assets | Not reachable because of local DNS resolution failure |
| `https://itunes.apple.com/search` | Not independently reached in this environment |
| `https://itunes.apple.com/lookup` | Not independently reached in this environment |
| `/rest/v1/livy_radar` | Not independently reached; no credentials or browser session were available |
| `/rest/v1/wma_workspace` | Not independently reached; no credentials or browser session were available |

Apple and Supabase request shapes are defined in `radar-ui.js` and `index.html`. The diagnosis tool does not contain credentials or private catalogue data.

## Code corrections

1. Supabase API failures now retain the exact status, complete request URL in the browser console, parsed response message, response body excerpt, and relevant content-type/server/cache headers.
2. Apple Music lookup failures already expose status numbers and now remain distinguishable from missing IDs. Missing IDs display `Apple Music artist ID is not confirmed.` rather than making a catalogue request.
3. The service-worker cache generation was advanced from `wma-cloud-v14` to `wma-cloud-v15` so deployed application assets cannot remain pinned to the previous cache generation.
4. GitHub Pages project assets continue to use relative `./` paths, preserving `/wma-operations-hub/` compatibility.

No existing Supabase records are read, modified, reset, or deleted by these changes.

## Regression verification

Before correction:

- Supabase 404/500 responses were reduced to `Request failed (status)`, losing the server response and diagnosis.
- An old `wma-cloud-v14` cache could remain available until cache cleanup.

After correction:

- `tests/test_http_404_diagnostics.js` verifies 404 status and server message retention, cache-generation advancement, and missing-ID messaging.
- `tests/test_artist_discography.js` verifies Apple KE/US discography merging, wrong-artist rejection, caching, and expandable release markup.
- `tests/test_radar_sync.js` verifies short safe Radar PATCH URLs, no-op saves, release-history preservation, and concurrency protection.

The full GitHub Actions frontend workflow remains the authoritative deployed verification; browser/PWA evidence could not be completed from this environment because the GitHub Pages hostname did not resolve.

## Required manual/browser evidence still outstanding

A browser Network/HAR capture is required to confirm any real 404. It must identify:

- exact request URL and HTTP method;
- actual status, response body and relevant headers;
- initiator and exact user action;
- desktop/mobile/PWA environment;
- timestamp;
- whether the service worker intercepted the request.
