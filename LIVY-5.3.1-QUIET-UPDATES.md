# LIVY 5.3.1 — Quiet update notifications

## Problem
The screenshot shows an update banner containing “LIVY 5.3.0 installed · You are up to date with published software” and a “Check now” button on the login page. The old `app-update.js` unconditionally set `banner.hidden=false` on page load and rendered every successful “up to date” check as a popup.

## Expected behavior
- Automatically check the public `version.json` on launch, on browser focus/connection and hourly.
- **No banner** when the installed software is current, offline or version checking fails.
- **Only show an install banner** if published `version.json` has a *higher semantic version* than the installed version.
- Manual **Check for updates** lives inside **More → Updates** on mobile (also **Operations → Updates** on desktop). Results stay on that Updates screen.
- Dismissal of a new-version notification survives background focus checks for the same version within the page session; selecting manual Check for updates can reopen it.
- The app still **asks before installation**, and stops installation while catalogue records are unsynced or conflicting.
- No changes to artist records, Supabase tables, playlist records, passwords or authentication.

## Release
- Version 5.3.1; service worker cache v16.
- Existing user installation version 5.3.0 will show a *real* update available message when v5.3.1 is deployed; installing it removes the persistent “up to date” banner.
- Regression tests simulate equal version, newer version, dismissal, manual recheck, network HTTP error, offline, and unsynced edits.
- Manual device testing required for the installed PWA.

## Verification
GitHub Actions: `LIVY frontend syntax checks`, plus `tests/test_quiet_update_notifications.js`.
