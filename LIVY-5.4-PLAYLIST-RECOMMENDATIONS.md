# LIVY 5.4 — Kenya/Tanzania Playlist Recommendations

## Goal
Add a **Recommendations** tab to Operations after the separate 404 issue has been addressed. A playlist curator can obtain ordered lists of artists and songs for RnB City, RnB Kenya, or RnB Tanzania, based on actual public release metadata rather than made-up streaming totals.

## Functionality
- **Operations → Recommendations** offers **RnB City (Kenya + Tanzania)**, **RnB Kenya (Kenya only)**, and **RnB Tanzania (Tanzania only)**.
- Starts with a **curated, manually selected discovery roster** of 10 Kenyan and 10 Tanzanian artists:
  - Kenya: Njerae; Xenia Manasseh; Nikita Kering'; Karun; Maya Amolo; Bridget Blue; Bensoul; Charisma; Mutoriah; Otile Brown.
  - Tanzania: Jux; Ben Pol; Abigail Chams; Maua Sama; Mimi Mars; Aslay; Tommy Flavour; Nandy; Jay Melody; Kusah.
- The country associated with an artist is an editorial starting category, **not** a claim inferred from Apple Music. Locally registered WMA artists are added when their country and relevant genre are explicitly present in user-entered artist metadata.
- Public Apple iTunes Search API resolves each artist to an **exact-name match**. Multiple exact-name Apple artist IDs or a similar name alone are not silently confirmed. Existing Apple IDs already saved in the Radar session are used when available.
- Apple Lookup API returns official track ID, artist ID, track title, release date, genre, artwork and track link. Records for other artist IDs are excluded.
- Fetches a small batch of 4 artists per tap (to reduce live API load). Further taps continue the candidate roster; failures are shown under **Skipped artists and API errors**.
- Ranks artists by the average scores of their top three returned songs. Ranks song entries by metadata-based playlist-fit score, release date and artist name. Song rows include official Apple links and score breakdowns.
- **Shortlist** saves selected songs as optional `playlistShortlist` records inside the existing signed-in WMA workspace. Duplicates use Apple's track ID, and selections can be removed. No new database schema is required.
- Everything is review-only: **no automatic playlist creation or music publishing**, no unlicensed music downloads.

## Exact ranking formula
Maximum 100 points:
- **Genre metadata:** 45 for R&B/soul, 25 for Afro/Bongo/Pop/World, 10 otherwise.
- **Date recency:** 30 for up to 1 year old, 20 for 1–3 years old, 10 for older records, 0 if missing or in the future.
- **Already evidenced in the user's registered LIVY artist releases or songs:** 15 points.
- **Complete official track ID, date and Apple URL:** 10 points.

These are **editorial relevance scores**, not stream counts, audience size, chart positions, licensing rights, nationality verification, or independent artist identity proof. A matching official Apple profile can still belong to a different artist with the same name; check the linked profile before publishing selections.

## Limitations
- Results are limited to music available from Apple search and lookup endpoints in Kenya / US storefronts and the configured seed artists. Not all songs/artists are guaranteed to be discoverable.
- No Apple Music user login, Spotify ID, streaming access or API key is required.
- Historical popularity, actual listen counts and current Apple Music chart positions are **not** provided by this recommendation engine. Scores must never be labelled popularity.
- Network or API throttling can reduce results; artist errors should be visible.
- The separate reported HTTP 404 remains a distinct issue. Do not merge this feature until the user's 404 investigation is resolved and the app is syncing normally.

## Test and deployment
- Existing WMA records are not reset or migrated.
- Save a WMA Backup JSON and confirm **Synced** before merging.
- Verify iPhone layout and Apple Music API availability with real candidates.
- Run all CI tests, including `tests/test_playlist_recommendations.js`.
- After successful merge/Pages deployment, LIVY update version **5.4.0** should appear.
