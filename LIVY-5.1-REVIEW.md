# LIVY 5.1 — Operations Command Centre

This is a **substantial operational upgrade**, not merely an update-banner version bump.

## Included features
- Operations tab on desktop and **More → Operations** on mobile.
- Responsive standalone phone viewport with Home, Music, LIVY, Tasks and More navigation.
- Artist recruitment pipeline with stages, follow-up date, notes and a separate save operation. Marking a candidate *onboarded* can add a main Artist Management profile, preventing name duplicates.
- Unified release date, pending-task deadline and artist follow-up calendar.
- Permission register: explicitly recorded statuses, not legal certification or automatic approvals.
- Playlist planning with status tracking, not DSP publication.
- Campus ambassador records and **manually entered verified** registration totals.
- Expanded Excel report and local LIVY assistant answers based on these records.
- Artist-to-Radar watchlist synchronization after a successful workspace cloud sync, including previously registered artists. Scheduled Release Radar performs external artist matching; ambiguous matches still require review.
- Visible **Feature status** tab distinguishing current functionality from planned integrations.

## Not included / cannot be honestly marked complete
- Full cloud AI API model with unconstrained natural-language reasoning.
- Native iOS binary or Apple App Store distribution; this remains a PWA.
- Web Push notifications when LIVY is completely closed.
- Role-based multi-user Supabase security and team permissions.
- Universal rights verification, DSP publication and cross-DSP streams without authorised data.
- End-to-end browser or on-device testing (required before any production merge).

## Data safety
New records are stored as optional arrays `pipeline`, `rights`, `playlists`, `ambassadors` in the existing per-user `wma_workspace.data` JSON. Existing catalogue arrays `artists`, `releases`, `songs`, `tasks`, `activity` are preserved. No SQL migrations or destructive Supabase changes are included.

**Before merging**: in the installed live application, confirm **Synced**; download the **Backup JSON** file. After deployment, sign in and verify old artists/releases are present, add test recruitment/permission/playlist records, reload, verify persistence, test the mobile bottom navigation and confirm unchanged statistics.

The update to **5.1.0** changes code and app assets; the existing update banner can offer this version to an open older version of LIVY. An already-reloaded 5.1.0 instance accurately shows **You are up to date**.
