import datetime as dt
import unittest
from unittest.mock import patch

import radar


class RadarTests(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime(2026, 12, 14, 4, tzinfo=dt.timezone.utc)
        self.artist = {
            "catalogue_id": "artist-1",
            "name": "North Star",
            "albums": ["First Light"],
            "songs": ["Dawn"],
            "features": [],
        }
        self.watch = {
            **self.artist,
            "apple": "123",
            "baseline_at": "2026-12-01",
        }

    def test_empty_watchlist_creates_authenticated_users_radar_row(self):
        headers = {"Authorization": "Bearer user-token"}
        with patch.object(radar, "rest_get", side_effect=[[], [{"user_id": "user-1", "watchlist": [], "releases": []}]]), \
             patch.object(radar, "rest_write", return_value=None) as write:
            path, row = radar.ensure_radar_row("user-1", headers)
        self.assertIn("user_id=eq.user-1", path)
        self.assertEqual(row["watchlist"], [])
        self.assertEqual(write.call_args.args[1]["user_id"], "user-1")

    def test_artist_match_requires_catalogue_corroboration_and_resolves_clear_match(self):
        candidates = radar.ranked_matches(self.artist, [
            {"id": "wrong", "name": "North Star", "albums": [], "songs": []},
            {"id": "right", "name": "North Star", "albums": ["First Light"], "songs": []},
        ])
        self.assertEqual(radar.confident_match(candidates)["id"], "right")
        self.assertIsNone(radar.confident_match([candidates[1], {**candidates[1], "id": "other"}]))

    def test_watchlist_population_preserves_previously_confirmed_platform_ids(self):
        previous = [{
            "catalogue_id": "artist-1",
            "name": "North Star",
            "apple": "apple-confirmed",
            "spotify": "spotify-confirmed",
            "baseline_at": "2026-12-01",
        }]
        watchlist, newly_added = radar.merge_watchlist([self.artist], previous, self.now)
        self.assertEqual(watchlist[0]["apple"], "apple-confirmed")
        self.assertEqual(watchlist[0]["spotify"], "spotify-confirmed")
        self.assertEqual(newly_added, set())

    def test_new_release_is_deduplicated_across_platforms_and_creates_one_review_task(self):
        release = {
            "artist": "North Star",
            "title": "Afterglow",
            "date": "2026-12-13",
            "url": "https://music.apple.com/album/1",
            "source": "Apple Music",
            "kind": "Single",
            "platform_id": "1",
            "id": "apple:1",
        }
        spotify_release = {
            **release,
            "url": "https://open.spotify.com/album/2",
            "source": "Spotify",
            "platform_id": "2",
            "id": "spotify:2",
        }
        with patch.object(radar, "apple_releases", return_value=[release]), \
             patch.object(radar, "spotify_releases", return_value=[spotify_release]), \
             patch.object(radar, "release_tracks", return_value=["Afterglow"]):
            stored, new, tasks, errors = radar.detect_releases(
                [self.artist], [{**self.watch, "spotify": "spotify-artist"}],
                {"checked_at": self.now.isoformat(), "releases": []},
                {"releases": [], "songs": [], "tasks": []}, "spotify-token", self.now
            )
        self.assertEqual(len(new), 1)
        self.assertEqual(len(stored), 1)
        self.assertEqual(len(tasks), 1)
        self.assertEqual(stored[0]["sources"], ["Apple Music", "Spotify"])
        self.assertEqual(errors, [])

    def test_existing_release_and_initial_baseline_do_not_create_notifications(self):
        historical = {
            "id": "apple:old", "artist": "North Star", "title": "First Light",
            "date": "2026-11-20", "url": "https://music.apple.com/album/old",
            "source": "Apple Music", "kind": "Album", "platform_id": "old",
        }
        with patch.object(radar, "apple_releases", return_value=[historical]):
            _, new, tasks, _ = radar.detect_releases(
                [self.artist], [self.watch], {"checked_at": self.now.isoformat(), "releases": []},
                {"releases": [{"id": "release-1", "artistId": "artist-1", "title": "First Light"}],
                 "songs": [], "tasks": []}, None, self.now
            )
        self.assertEqual(new, [])
        self.assertEqual(tasks, [])

    def test_same_day_release_after_baseline_is_new_but_new_artist_is_quietly_baselined(self):
        release = {
            "id": "apple:today", "artist": "North Star", "title": "Afterglow",
            "date": "2026-12-14", "url": "https://music.apple.com/album/today",
            "source": "Apple Music", "kind": "Single", "platform_id": "today",
        }
        with patch.object(radar, "apple_releases", return_value=[release]), \
             patch.object(radar, "release_tracks", return_value=["Afterglow"]):
            _, new, tasks, _ = radar.detect_releases(
                [self.artist], [self.watch], {"checked_at": self.now.isoformat(), "releases": []},
                {"releases": [], "songs": [], "tasks": []}, None, self.now
            )
            _, baseline, no_tasks, _ = radar.detect_releases(
                [self.artist], [self.watch], {"checked_at": self.now.isoformat(), "releases": []},
                {"releases": [], "songs": [], "tasks": []}, None, self.now, {"artist-1"}
            )
        self.assertEqual(len(new), 1)
        self.assertEqual(len(tasks), 1)
        self.assertEqual(baseline, [])
        self.assertEqual(no_tasks, [])

    def test_pending_email_and_review_task_are_retried_after_a_prior_partial_failure(self):
        release = {
            "id": "apple:retry", "artist": "North Star", "title": "Afterglow",
            "date": "2026-12-13", "url": "https://music.apple.com/album/retry",
            "source": "Apple Music", "kind": "Single", "platform_id": "retry",
            "status": "Awaiting review", "notification_status": "pending",
        }
        with patch.object(radar, "apple_releases", return_value=[release]):
            _, new, tasks, _ = radar.detect_releases(
                [self.artist], [self.watch], {"checked_at": self.now.isoformat(), "releases": [release]},
                {"releases": [], "songs": [], "tasks": []}, None, self.now
            )
        self.assertEqual(len(new), 1)
        self.assertEqual(len(tasks), 1)

    def test_email_delivery_groups_release_and_supports_no_new_release_briefings(self):
        message = radar.compose_email([
            {"artist": "North Star", "title": "Afterglow", "date": "2026-12-13",
             "kind": "Single", "url": "https://music.apple.com/album/1", "songs": ["Afterglow"]}
        ], [])
        self.assertEqual(message["From"], radar.EMAIL_SENDER)
        self.assertEqual(message["To"], radar.EMAIL_RECIPIENT)
        self.assertIn("North Star", message.get_content())
        self.assertIn("Afterglow", message.get_content())
        self.assertIn("https://music.apple.com/album/1", message.get_content())

        with patch.object(radar.smtplib, "SMTP_SSL") as smtp:
            smtp.return_value.__enter__.return_value = smtp.return_value
            radar.send_email(radar.compose_email([], []), "app-password")
        smtp.return_value.__enter__.return_value.login.assert_called_once_with(
            radar.EMAIL_SENDER, "app-password"
        )
        smtp.return_value.__enter__.return_value.send_message.assert_called_once()
        self.assertIn("No new releases detected", radar.compose_email([], []).get_content())


if __name__ == "__main__":
    unittest.main()
