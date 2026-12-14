# WMA Operations Hub

WMA United Africa's private catalogue and operations workspace. The Release Radar reads the signed-in user's existing `wma_workspace` catalogue and stores per-user monitoring data in `livy_radar`; scheduled scans and the app use the same Supabase account and row-level security.

## Release Radar setup

1. Run `radar.sql` in the Supabase SQL editor. It creates or upgrades the radar table and enables per-user row-level security without changing catalogue records.
2. Add these repository Actions secrets:
   - `LIVY_EMAIL` and `LIVY_PASSWORD`: the Supabase account used by the app.
   - `GMAIL_APP_PASSWORD`: a Google App Password for `livingstonmwaki12@gmail.com` (the account must have 2-Step Verification enabled).
   - `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`: optional Spotify developer app credentials. Without them, Apple Music discovery and monitoring continue.
3. Keep the existing `LIVY release radar` schedule enabled. The first successful scan seeds the watchlist from catalogue artists and establishes a quiet release baseline. Confident matches are saved automatically; ambiguous candidates appear in the app for confirmation.
4. To test email delivery, open **Actions → LIVY release radar → Run workflow**, select **Send a manual test email instead of running a scan**, then run the workflow. Normal runs send grouped notifications for new releases and a daily briefing at 04:00 UTC, including on days with no detections.

Newly detected releases create review tasks in the existing workspace. Release discovery uses public Apple/iTunes data and Spotify's official API; no streaming statistics are inferred, restricted services scraped, audio or artwork uploaded, or music published automatically.

## Tests

Run the radar unit tests with:

```sh
python3 -m unittest discover -s tests -v
```
