# LIVY 5.3 — Expandable artist discography and glassmorphism

## Artist monitor interaction
- In **Release Radar**, each monitored artist is a collapsible card.
- Tap/click the artist summary to expand Apple Music catalogue and saved identity tools; tap again to collapse it.
- When an Apple Music artist ID is confirmed, LIVY loads available album, EP and single listings on demand from Apple's public iTunes Lookup API (`entity=album`) in the Kenya and US storefronts, up to 200 results per storefront.
- Entries include the returned artwork (where available), title, release date and track count. Tap an album or single to open an on-demand track-list lookup.
- A separate expandable section shows the previously detected releases already saved in LIVY's Radar database, without changing their review statuses.
- Results are cached in browser memory during the session. The app does **not** upload or store retrieved audio, overwrite existing releases, or count these Apple entries as music uploaded to WMA.
- **Coverage is not guaranteed to be complete worldwide.** Apple availability and catalogue lookup limits vary. Displayed counts refer to results returned from the requested storefronts, not a verified global discography.
- Artists without a confirmed Apple Music ID still show their saved LIVY release history and a prompt to confirm the correct ID.

## Frosted-glass visual system
- New `livy-glass.css` applies translucent panels, blurred dark-red/purple backgrounds, subtle borders, button and form styling, glass login and dialogs, and a fixed translucent iPhone-style bottom navigation.
- Release Radar artist cards and album rows use touch-friendly collapsible panels and preserve native keyboard access.
- Includes graceful visual fallback when backdrop filters are unsupported and reduced-motion support.
- WMA red/black identity is retained; no third-party fonts or image assets are bundled.

## Data and release safety
- Version number `5.3.0`, cache `wma-cloud-v14`.
- No new Supabase SQL or data migrations; no existing catalogue records are mutated by the discography viewer.
- Before merging, verify workspace **Synced** and export **Backup JSON**.
- Automated syntax and discography checks are included. A device/browser test remains necessary to confirm visual appearance, iOS scroll behavior, Apple API availability and track-list expansion.
- Future changes to programme access or background monitoring are not included in this presentation upgrade.

## Test plan
1. Expand an artist with a confirmed Apple Music ID: discography loads, sorting newest first; expanding a release shows tracks.
2. Collapse and reopen the artist: no duplicate request while browser-memory cache is available.
3. Expand an unconfirmed artist: no invented results; saved Radar history is shown separately.
4. Verify a saved Apple Music/Spotify ID is unchanged; review statuses stay intact.
5. Verify the theme and controls on 320, 375, 390, and 430px mobile widths plus desktop, especially the bottom navigation and update banner.
6. Reload, sign in and confirm `Synced` and unchanged totals.
