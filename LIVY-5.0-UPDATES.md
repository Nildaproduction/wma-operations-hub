# LIVY 5.0 — app update system

This release implements a one-tap update experience for the **installed Progressive Web App**. It does not distribute LIVY through Apple's App Store.

## How an update works
1. An authorized developer merges a tested release into `main`; GitHub Pages deploys those files.
2. The installed LIVY app checks `version.json` when launched, brought to the foreground, online again, and approximately hourly while open.
3. When a *higher* version is published, LIVY displays **Update available** with an **Install update** button.
4. The user clicks Install update; LIVY checks for unsynced data, asks the browser to download the newer service worker, and activates it when available.
5. LIVY reloads with the new interface. The existing login and Supabase data are not intentionally replaced.

## Publishing later versions (required)
- Set the next matching release number in `version.json` and `app-update.js` (`CURRENT_VERSION`).
- Increment `CACHE_VERSION` in `sw.js`.
- If app files are added/renamed, update `ASSETS` in `sw.js`.
- Test with the existing LIVY frontend workflow.
- Publish by merging to `main`; do not manually replace or clear live Supabase data.
- Test on an installed iPhone Home Screen PWA and desktop install. Device behavior differs between browsers. Install this version first to receive future in-app prompts.

## Data safety
- Updates only replace static application code/assets. Supabase data and workspace records remain separate.
- The updater refuses to reload if the current tab has unsynced local edits, an active sync, or a known conflict.
- Before a major release, use **Backup JSON** and confirm **Synced**.
- A web browser can suspend background tabs. Checks resume the next time the user opens LIVY; this is not a guaranteed immediate push notification.

## Scope
This is the LIVY 5.0 **update foundation**. Full generative AI conversations, App Store publication, native iOS packaging, Web Push, and further operational modules are not included in this change.
