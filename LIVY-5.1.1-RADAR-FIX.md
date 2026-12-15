# LIVY 5.1.1 — Radar synchronisation hotfix

The operations screen reports `Radar sync unavailable: Request failed (500)` when trying to add all previously registered artists to Release Radar.

## Change
- Radar updates no longer include the full JSON `watchlist` and `releases` arrays in the request URL.
- The request is now scoped to the signed-in user and guarded by the previous successful scan timestamp, which prevents overwriting a scan that finished in the meantime.
- Radar updates only the fields named in the change, preserving existing detected releases and review statuses.
- No-op artist synchronisations skip the database write.
- Read errors are distinguished from update errors for troubleshooting.
- Regression tests simulate a Radar catalogue with 2,000 existing releases.

## Existing user data
No Supabase SQL, catalogue deletion, migration or album/artist record edits are required by this patch. Existing WMA workspace data and detected Radar releases are preserved by design.

## Before deployment
Back up the current WMA workspace JSON and confirm it is synced. Test on your device after GitHub Pages deploys LIVY 5.1.1.

A generic HTTP 500 does not prove the cause of the failure. If this update still produces HTTP 500, the new message should identify whether it occurs while reading Radar or saving its watchlist. Supabase server logs would then be needed for definitive diagnosis.
