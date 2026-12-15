import unittest
from unittest.mock import patch

import radar


class ArtistIdentityTests(unittest.TestCase):
    def setUp(self):
        self.artist = {
            "catalogue_id": "artist-1",
            "name": "Tiki ziki",
            "search_spellings": "Tíki Zíki, Tiki-Ziki; Tiki Ziki Music",
            "albums": ["Don't You Know"],
            "songs": ["Don't You Know"],
            "features": [],
        }

    def test_spelling_normalisation_keeps_name_match_strict(self):
        self.assertEqual(radar.normalize("Tíki-Zíki"), "tiki ziki")
        self.assertEqual(radar.normalize("TIKI ZIKI"), "tiki ziki")
        self.assertEqual(radar.artist_spellings(self.artist), ["Tiki ziki", "Tiki Ziki Music"])

    def test_matching_candidate_has_real_id_and_catalogue_corroboration(self):
        candidates = radar.ranked_matches(self.artist, [
            {"id": "apple-1", "name": "Tiki ziki", "albums": ["Don't You Know"], "songs": []},
            {"id": "apple-2", "name": "Tiki ziki", "albums": [], "songs": []},
        ])
        self.assertEqual(radar.confident_match(candidates)["id"], "apple-1")
        self.assertTrue(candidates[0]["exact_spelling"])
        self.assertTrue(candidates[0]["catalogue_evidence"])

    def test_name_alone_and_typo_never_autoconfirm(self):
        exact = radar.ranked_matches(self.artist, [
            {"id": "apple-1", "name": "Tiki ziki", "albums": [], "songs": []}
        ])
        typo = radar.ranked_matches(self.artist, [
            {"id": "spotify-1", "name": "Tiki Ziki Man", "albums": ["Don't You Know"], "songs": []}
        ])
        self.assertIsNone(radar.confident_match(exact))
        self.assertIsNone(radar.confident_match(typo))
        self.assertEqual(typo[0]["id"], "spotify-1")

    def test_exact_saved_variant_and_track_can_confirm(self):
        matches = radar.ranked_matches(self.artist, [
            {"id": "spotify-id", "name": "Tiki Ziki Music", "albums": [], "songs": ["Don't You Know"]}
        ])
        self.assertEqual(radar.confident_match(matches)["id"], "spotify-id")

    def test_merge_preserves_legacy_confirmed_ids_and_spellings(self):
        previous = [{
            "catalogue_id": "artist-1", "name": "Tiki ziki",
            "apple": "1534272288", "spotify": "abcdefghijklmnopqrstuv",
            "search_spellings": "Tiki Ziki Music",
        }]
        watchlist, newly = radar.merge_watchlist([self.artist], previous, radar.dt.datetime.now(radar.dt.timezone.utc))
        self.assertEqual(newly, set())
        self.assertEqual(watchlist[0]["apple"], "1534272288")
        self.assertEqual(watchlist[0]["spotify"], "abcdefghijklmnopqrstuv")
        self.assertEqual(watchlist[0]["search_spellings"], "Tiki Ziki Music")

    def test_apple_search_uses_artist_spellings_and_official_result_id(self):
        def fake_request(url):
            if "entity=musicArtist" in url and "Tiki+Ziki+Music" in url:
                return {"results": [{
                    "artistId": 1534272288, "artistName": "Tiki Ziki Music",
                    "artistViewUrl": "https://music.apple.com/us/artist/tiki-ziki-music/1534272288"
                }]}
            if "entity=song" in url and "Tiki+Ziki+Music" in url:
                return {"results": [{
                    "artistId": 1534272288, "artistName": "Tiki Ziki Music",
                    "collectionName": "Don't You Know", "trackName": "Don't You Know"
                }]}
            return {"results": []}
        with patch.object(radar, "request_json", side_effect=fake_request) as call:
            matches = radar.apple_search(self.artist)
        self.assertEqual(radar.confident_match(matches)["id"], "1534272288")
        self.assertTrue(any("entity=musicArtist" in entry.args[0] for entry in call.call_args_list))

    def test_spotify_api_search_uses_alternate_spelling(self):
        def fake_api(path, token, params):
            if params.get("type") == "artist":
                return {"artists": {"items": [{
                    "id": "ABCDEFGHIJKLMNOPQRSTUV", "name": "Tiki Ziki Music",
                    "external_urls": {"spotify": "https://open.spotify.com/artist/ABCDEFGHIJKLMNOPQRSTUV"}
                }]}}
            if params.get("type") == "album":
                return {"albums": {"items": [{
                    "name": "Don't You Know",
                    "artists": [{"id": "ABCDEFGHIJKLMNOPQRSTUV", "name": "Tiki Ziki Music"}]
                }]}}
            return {"tracks": {"items": []}}
        with patch.object(radar, "spotify_request", side_effect=fake_api) as call:
            matches = radar.spotify_search(self.artist, "mock-token")
        self.assertEqual(radar.confident_match(matches)["id"], "ABCDEFGHIJKLMNOPQRSTUV")
        self.assertTrue(any("Tiki Ziki Music" in entry.args[2]["q"] for entry in call.call_args_list))


if __name__ == "__main__":
    unittest.main()
