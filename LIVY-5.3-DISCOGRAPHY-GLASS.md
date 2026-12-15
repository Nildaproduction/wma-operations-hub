# LIVY 5.3 — Expandable artist history & touch-friendly glass design

## What changed
- **Release Radar** displays each monitored artist as a collapsed card. Tap the artist's name to expand. Tap again to minimise; the card remembers its open/closed state while you navigate within the current app session.
- When expanded, the app requests that artist's Apple Music **albums, EPs and singles** using the confirmed numeric artist ID, rather than guessing from the name alone. Results are retrieved on demand via the public iTunes/Apple Music lookup API for Kenya and the US storefronts, then deduplicated and sorted by release date.
- Each release shows available artwork, title, date, approximate release type, track count and its official link. Tap a release to expand its **song titles**; tap again to collapse.
- Discography data is **read-only** and cached in memory for the current app session; opening an artist does not add, change, delete or upload catalogue records in Supabase.
- Artists without an Apple Music ID show a clear explanation, plus the existing matching and manual confirmation controls.
- Spotify remains optional; a Spotify ID is not needed to browse or monitor Apple Music releases.

## Glassmorphism
- App-wide translucent panels, glass borders, frosted backgrounds, dark pink/violet radial glows, input fields and touch states.
- Glass styling covers login, desktop header, executive dashboard, operations, Radar artist cards, dialogs, update banner and bottom mobile navigation.
- Touch controls maintain visible pressed/focus states, 44px minimum button height on mobile, reduced-motion support and an opaque fallback when blur is unsupported.
- CSS-only treatment: no paid image assets or third-party dependencies.

## Important scope and limits
- “Previous releases” means releases **returned by Apple's official lookup for that artist ID** in the searched storefronts. Apple limits results (200 per request), and music may differ by territory; this cannot guarantee literally every historical release worldwide.
- The initial release collection can be displayed even while individual track titles are loading. Track lookup is also on demand.
- No automatic Spotify ID detection, background notifications or music publication is added in this version.
- On-device rendering/appearance remains subject to device testing.

## Installation checks
1. In the existing LIVY app, confirm the workspace shows **Synced** and download **Backup JSON**.
2. Review the PR checks and merge the release only after they pass.
3. Open LIVY and install update **5.3.0** (or reopen if already updated). Go to **Radar**.
4. Tap a confirmed artist, e.g. Lilmaina, to expand its available previous releases; tap a release to load the track list. Collapse both.
5. Check artists without IDs display the identification prompt rather than fabricated songs.
6. Check glass styling on both iPhone and desktop, including the fixed mobile bottom navigation.
7. Confirm your existing catalogue, artist IDs and detected releases are preserved.

No Supabase SQL migration is required for these UI and read-only lookup features.
