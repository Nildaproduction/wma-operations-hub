# LIVY 5.5 — Authorised Media Desk

## User request and what the Apple APIs actually provide
The user wants to click an artist's Apple Music discography, select a song, download full audio onto a computer, and export release covers at 3000×3000.

**Apple's iTunes Search/Lookup API exposes metadata, artwork images and sometimes streamed short previews; it does not provide a rightsholder's downloadable full-length masters.** Apple's promotional Search API terms require previews to be streamed rather than downloaded/cached. The Media Desk therefore deliberately **does not download music from Apple/Spotify streaming services** or strip encryption/DRM.

## Delivered functionality
- In Release Radar → artist → Apple Music discography → release → track list, the button **Get authorised audio** opens an accessible Media Desk modal with the correct track/artist/release metadata.
- In each release panel, **Export authorised 3000 × 3000 cover** opens the same Media Desk with the matching release selected.
- Rights confirmation is required before exporting or opening a download source.
- **Audio:** user can select a rights-cleared MP3, WAV, FLAC, M4A or AIFF master from their own computer/device and save a copy named `Artist - Track.ext`; maximum file size 700MB. Audio is never uploaded by LIVY.
- Alternatively, the user can paste an **HTTPS link to an authorised master-delivery page** provided by an artist, label or distributor. The application opens that delivery page. It does **not** promise that every external URL will automatically download; the provider controls access and downloadable files.
- Official Apple Music/Spotify and related preview/CDN domains are rejected as master-delivery URL entries.
- **Artwork:** user selects an authorised original JPG, PNG or WebP cover. The UI displays the source pixel size, requires a square original (no silent cropping) and exports a **3000 × 3000 JPEG at quality 0.95** using a local canvas. If the original is below 3000 px, the user must explicitly allow enlargement. Enlargement does not add real image detail.
- The Apple Music cover displayed in Radar remains metadata/promotional art, **not** a cleared file for reproduction; original artwork must come from the rightsholder or another authorised source.
- All operations occur on the device/browser. No Supabase schema or workspace records are changed. No persistent storage of masters, artwork, provider links, credentials or audio is added. On mobile, saved files may be routed to Safari Downloads or Files according to device settings.
- Preserve the existing discography viewer, glass-style UI, artist IDs, playlist planning and update flow.

## Explicit limitations
- Cannot download a commercial Apple Music full song using its Apple artist ID, album ID, track ID, streaming subscription, or Search API preview URL.
- No downloader via unofficial Spotify/Apple ripping sites.
- There is no universal Apple API that supplies full downloadable masters to the public. Rightsholders should obtain masters via their recording archive, distributor delivery, or original artist.
- User must have legal permission for the assets being exported.
- A 3000×3000 export from a smaller file is a resample, not native 3000px detail.
- Browser downloads of locally selected files should be tested on desktop and iPhone; external HTTPS delivery links may require authentication and may not force downloads.

## Release and verification
- Staged as a **separate PR** built from live v5.3.1, proposed as v5.5.0 (service-worker cache v17), to integrate after PR #17 for playlist recommendations if the playlist upgrade is merged first.
- Automated syntax and regression checks cover safe source URLs, file type/size, media buttons, cover canvas dimensions and non-download of Apple previews.
- Before merging/deploying: confirm LIVY says Synced, download a JSON backup, and test on actual desktop and installed iPhone.
- This PR should not be merged until the user has reviewed the scope and the playlist recommendations PR merge order is reconciled to avoid version conflicts.

## Official documentation
- Apple iTunes Search API terms: https://performance-partners.apple.com/search-api
- Apple Music API: https://developer.apple.com/documentation/applemusicapi
- Apple Provider Support: https://itunespartner.apple.com/music/support/5215-digital-packaging-music
