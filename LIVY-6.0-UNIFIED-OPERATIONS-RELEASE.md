# LIVY 6.0 — Unified Head of Operations

## Release scope — 15 December 2026

LIVY 6.0 merges the functionality developed across the unmerged playlist recommendation, playlist-description scanner, Gemini Vision/Voice, and AI Meeting Room work with a new solo-first executive control centre.

### Working inside the existing owner-scoped WMA workspace

- Executive dashboard using only recorded user-entered WMA data
- Unified Operations Inbox with priority, source, category, status, notes, due date and **Head of Operations (You)** as owner
- Targets and OKRs, partnership pipeline, campaign manager, manual financial records, incident tracking, decisions and contract reference register
- Release metadata quality checks, downloadable executive summaries/CSV/JSON and system health screen
- Existing artist/release/song catalogue, recruitment, permissions, calendar, campus ambassadors and Release Radar preserved
- Playlist descriptions, Apple/iTunes metadata search by official artist ID, recommendations, and shortlist (not automatic publishing)
- Gemini AI chat, explicit screenshot metadata extraction and human-reviewed catalogue saving
- Private AI meeting room with camera preview, screen preview, one-frame visual analysis, browser push-to-talk and audio replies, and local in-memory notes export
- Owner-authorised Apple Music public country chart proxy: exact official source + UTC retrieval timestamp; blank/error state when the source cannot be fetched
- Responsive mobile/desktop styling, new version manifest and refreshed PWA cache

### Not implemented / intentionally disconnected

- Real team login and per-staff permission enforcement — *not implemented*. The inbox remains fully usable for one person; no fake staff accounts are created.
- Direct incoming Gmail, WhatsApp, artist portal form or WMA admin-event ingestion — *not connected*. Inbox items are manually entered.
- Continuous Gemini Live low-latency audio/video, AI looking at the full screen automatically, multi-party WebRTC meetings, or true phone calls — *not included*. Each image is sent only when the user chooses a source and presses **Ask LIVY**.
- Paid or authenticated Spotify, TikTok, Instagram, YouTube, streaming royalty and financial data — *not connected*.
- WhatsApp messages and telephony — *not connected*. No billing is enabled automatically.
- Actual music audio downloads or publishing to streaming services — *not provided*. Existing Media Desk is for user-authorised files and cover exports.
- Background push notifications or live cross-platform streaming totals — *not implemented*. LIVY cannot claim these as available.

### Data safety

- Uses the existing `wma_workspace` authenticated, owner-scoped Supabase JSON document and the current `commit()`/optimistic syncing pipeline. New record collections are optional keys and do not require schema migrations.
- Existing catalogue arrays are not replaced or cleared. Only explicit user actions create/edit/delete new records.
- All published/public media links are allowlisted; external feed errors are displayed rather than replaced with simulated figures.
- Gemini API key stays exclusively in Supabase secrets. Screenshots and camera frames are sent only after the user explicitly selects and approves a frame.
- Avoid sending confidential contracts, private contacts, royalties or financial statements through free-tier Gemini; provider terms may permit human review or model improvement.
- Existing user-facing updater requires a genuinely newer published version to show a notification and protects unsynchronised local edits.

### QA

GitHub Actions runs the existing compatibility tests plus:

```bash
node tests/test_playlist_description_scanner.js
node tests/test_playlist_recommendations.js
node tests/test_gemini_vision_voice.js
node tests/test_livy_meeting_room.js
node tests/test_livy_executive.js
```

The scripted tests use mocked network calls. They are not a substitute for physical camera/microphone permissions, browser and device checks or live authenticated Gemini/API acceptance tests.

### Rollout

1. Validate GitHub Actions green on PR #22.
2. Deploy the updated `livy-ai` Edge Function for WMA project `gzmngvikyglzczxzyxwx` with custom authentication: `verify_jwt=false`, internal user lookup. Existing secret name is `GEMINI_API_KEY`. The function supports `chat`, `vision`, `meeting`, and `charts`.
3. Verify the Edge Function is ACTIVE. A real Gemini response still requires signing in to LIVY; no authentication tokens are handled by GitHub.
4. Merge PR #22 only after checks succeed, then verify GitHub Pages deployment and `version.json` is 6.0.0.
5. In LIVY → Operations → Updates, check for new version and install. Some devices need a full reload when their previous service worker is stale.

### Real integration boundaries

Apple Music Marketing Tools RSS is a public Apple-hosted source, but per-country chart availability can vary and is verified only when fetched. The playlist scanner uses Apple iTunes artist and track metadata; a title/genre match is editorial metadata relevance, *not* confirmed audio mood or stream count.
