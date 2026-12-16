# Music research and upload tracking

Open Music research or use Research this artist’s releases on an artist page.

- Search official Apple Kenya artist profiles and release editions.
- Load all available songs to inspect retrieved tracklists. This is bounded to 200 catalogue results and may omit other regions, unavailable releases and collaborations.
- Save researched releases individually, or save all releases with verified types. Unknown types require review.
- Mark Added to WMA after uploading a song. This records the user’s confirmation and does not upload audio or verify publication on WMA Music.
- Repeated imports reuse source identifiers. Partial uploads count individually. A release is fully uploaded when all its stated tracks are confirmed.
- Apple explicitly labels singles and EPs. Other types are cross-checked against matching Deezer releases and MusicBrainz release groups. Track count alone does not determine the type.
- Featured credits are extracted only when explicitly labelled. Source artist credits are retained separately.
- Kenyan discovery combines the current Apple Music Kenya Top 100 with MusicBrainz country associations and a Soundcharts Kenya directory reviewed on 16 December 2026. Exact name matches are required for chart evidence. This is not a comprehensive measure of popularity.
- Browser speech remains enabled. The supplied voice recording was not uploaded to a cloning provider.

Public metadata lookups use the existing authenticated livy-ai function and do not need the Gemini key. Screenshot extraction still uses Gemini.

Validation covered duplicate imports, partial and complete uploads, undo, edition separation, aggregate counts, authentication, source fallback and DOM integration with all existing extensions. Apple search, lookup and Kenya chart feeds returned live data during development. Full signed-in production testing remains to be completed.

Run the dependency-free catalogue regression checks from the repository root with `node tests/research-data.cjs`.
