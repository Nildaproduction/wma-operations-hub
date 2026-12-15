# LIVY 5.2 — Spotify and Apple Music artist identity

## Delivered
- In Release Radar, each saved Apple Music and Spotify **artist ID** is displayed under its own platform, with a direct link to the official artist page when known.
- Unconfirmed search candidates show their real API-supplied platform IDs and a matching score, plus whether the *exact artist spelling* and existing catalogue release/track evidence match.
- Names are compared case/accent/punctuation-insensitively. LIVY starts with the spelling used in **Artist Management** and accepts user-entered alternative spellings in **Release Radar → Search spellings**.
- Artist matching runs on official Apple iTunes Search API results, searching Kenya and the US storefronts as a fallback. The GitHub Actions scanner also uses official Spotify Web API artist/track/album search when Spotify API credentials exist.
- Conservative auto-confirmation requires an **exact entered spelling plus matching release or song metadata and an unambiguous winner**. A similar name alone is never silently confirmed.
- **Only the Apple Music artist ID is needed for Apple Music release monitoring.** Spotify ID, Spotify API credentials and Spotify profile confirmation are optional, not prerequisites.
- You may enter a numeric Apple Music artist ID directly or paste its official profile URL. LIVY checks Apple's official lookup API for a matching artist before asking you to confirm the identity and saving it.
- Spotify/Apple official profile URLs can still be pasted and explicitly confirmed, even if automatic discovery is unavailable.
- Existing IDs and watchlist entries are preserved, including when the existing Operations Command Centre synchronises artist records.
- No song publication, direct message, audio download, or paid AI integration is added.

## Limitations
- Spotify is **not required** for the Apple Music Radar. Spotify API search is an optional enhancement requiring `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` GitHub Actions secrets. Without them, Apple Music discovery and monitoring still work for identified artists. The application does **not** expose these secrets to the browser.
- Apple Music IDs identify artists in Apple's catalogue; they cannot be used as Spotify artist IDs or by themselves retrieve Spotify-only releases.
- Platform availability is not universal. Some artists have no official profile, multiple near-identical names, or little metadata to corroborate an identity. Such cases must be manually confirmed rather than guessed.
- Apple iTunes Search results vary by storefront. Searching Kenya and the US improves coverage but does not guarantee a result for every artist worldwide.
- “Matching score” is an internal ranking heuristic; it is not independent identity verification.
- Previously saved confirmed IDs remain in place; LIVY does not automatically rewrite or audit them.

## How to test
1. Before merging, confirm the currently installed LIVY shows **Synced** and download a **Backup JSON** from the dashboard.
2. Merge only after CI checks succeed and review the GitHub pull request.
3. Open LIVY. Install the **5.2.0** update when offered, then go to **Radar**.
4. Inspect the Apple Music and Spotify artist ID columns for artists already being monitored.
5. Expand **Search spellings** to enter exact alternative names separated by commas, then click **Save search spellings** and **Discover catalogue artists**.
6. Confirm a candidate only after opening the linked official profile and checking the artist/release metadata.
7. For a missing Apple Music ID, enter the **numeric Apple Music ID** or an official Apple Music artist link, verify the returned name, and click **Verify Apple ID and save**. No Spotify ID is needed.
8. If you choose to use Spotify later, expand its optional section and paste the artist's official Spotify artist profile URL.
8. Check that existing releases, artist records, confirmed IDs and Supabase synchronisation are unchanged.

No Supabase SQL migration is required: additional spelling information is stored in existing optional watchlist fields.
