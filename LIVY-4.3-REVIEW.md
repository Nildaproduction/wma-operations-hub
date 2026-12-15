# LIVY 4.3 — catalogue automation (review branch)

This upgrade keeps the existing Supabase `wma_workspace` JSON structure and does **not** run destructive SQL migrations. Existing records remain valid. The code is proposed for review; it has not been deployed.

## Release registration
- Single sets its count to 1 automatically.
- EP defaults to 2 tracks; an album requires a positive track count.
- Enter title, artist, release date, track count, WMA upload status and optional collaborators.
- Track counts are stored as `release.trackCount`; detailed song entries are still supported.
- A release counts `max(trackCount, detailedSongs)` to avoid double counting.
- A legacy single without an explicit track count is counted as one track. Legacy EPs/albums without explicit counts remain based on detailed song records until edited.
- `uploadStatus: uploaded` and `uploadDate` are explicitly recorded; registering a release does not imply it is published.
- Dashboard distinguishes registered counts from confirmed uploaded counts.

## Collaborators
- Saving a release with names in `collaborators` creates deduplicated artist profiles with `role: collaborator` when missing.
- The artist directory separates main artists and collaborators. A button promotes a collaborator to a main artist.
- Collaborators are excluded from zero-upload alerts until promoted.
- Existing artist profiles are never renamed or overwritten by collaborator discovery.

## Tasks
- A main artist with no release **explicitly marked uploaded** receives a single zero-upload task.
- When uploaded music is recorded, that task automatically closes.
- Main artists who have uploaded music but no recorded WMA upload this week receive a weekly review task.
- Weekly tasks use a stable per-artist/week key to avoid duplicates. Entering an upload with a date in the current week closes that week's task.
- Set `remindersPaused: true` in an artist record to exclude it from automatic reminders. A dedicated interface for this is not yet provided.
- Task reconciliation runs on login, after catalogue edits, and hourly while the app is open. This is **not** background push delivery.

## Safety and verification
Before merging, export **Backup JSON** from the signed-in application and check the sync status reads `Synced`.
Manually test a new single, EP, album, collaborator promotion, an artist with zero uploads, upload-status change, and export/re-import of a backup.
No live Supabase data has been fetched or modified by this PR. Any ongoing login or sync conflicts require resolution before updating.

## Not included yet
Background iPhone Web Push, independent server-side weekly scheduling, explicit uploaded-song track titles, and a complete native-style mobile redesign require additional implementation and testing.
