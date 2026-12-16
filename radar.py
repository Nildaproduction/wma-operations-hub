#!/usr/bin/env python3
"""Discover catalogue artists and monitor their public platform releases."""

import argparse
import base64
import datetime as dt
import hashlib
import json
import os
import re
import unicodedata
import smtplib
import ssl
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.message import EmailMessage
from difflib import SequenceMatcher


SUPABASE_URL = "https://gzmngvikyglzczxzyxwx.supabase.co"
SUPABASE_KEY = "sb_publishable_2_OnrnNK1yjfRlPdcnWzpQ_tBFlZ-Zb"
DEFAULT_EMAIL_SENDER = "livingstonmwaki12@gmail.com"
EMAIL_SENDER = (
    os.environ.get("GMAIL_SENDER", DEFAULT_EMAIL_SENDER).strip() or DEFAULT_EMAIL_SENDER
)
EMAIL_RECIPIENT = "livingstonemwamsindo@gmail.com"
HEADERS = {"apikey": SUPABASE_KEY, "Content-Type": "application/json"}
MAX_MATCH_CANDIDATES = 5
SMTP_TIMEOUT = 20
SMTP_ATTEMPTS = 2


class EmailDeliveryError(RuntimeError):
    """A safe-to-display email delivery failure."""


class EmailAuthenticationError(EmailDeliveryError):
    """Gmail rejected the configured sender credentials."""


def api_request(url, body=None, headers=None, method=None):
    request = urllib.request.Request(
        url,
        data=body,
        headers=headers or {},
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = response.read()
            if not body:
                return None
            return json.loads(body)
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")
        raise RuntimeError(f"HTTP {error.code} from {urllib.parse.urlsplit(url).netloc}: {detail}") from error


def normalize(value):
    """Case/accent/punctuation-insensitive spelling comparison."""
    normalized = unicodedata.normalize("NFKD", str(value or "").casefold())
    without_accents = "".join(character for character in normalized if not unicodedata.combining(character))
    return re.sub(r"[^a-z0-9]+", " ", without_accents).strip()


def artist_spellings(artist):
    """Original catalogue spelling plus explicitly entered alternatives."""
    raw = [artist.get("name", "")]
    for field in ("search_spellings", "aliases", "spellings"):
        value = artist.get(field, "")
        if isinstance(value, str):
            raw.extend(re.split(r"[,;|]", value.replace(chr(10), ",")))
        elif isinstance(value, (list, tuple)):
            raw.extend(value)
    values = []
    seen = set()
    for spelling in raw:
        name = str(spelling or "").strip()
        key = normalize(name)
        if key and key not in seen:
            seen.add(key)
            values.append(name)
    return values[:5]


def catalogue_artists(data):
    """Build matching evidence from the existing artist, release and song records."""
    artists = {}
    for artist in data.get("artists", []):
        artist_id = str(artist.get("id", ""))
        name = str(artist.get("name", "")).strip()
        if not artist_id or not name:
            continue
        artists[artist_id] = {
            "catalogue_id": artist_id,
            "name": name,
            "search_spellings": artist.get("search_spellings", artist.get("aliases", "")),
            "genre": artist.get("genre", ""),
            "albums": set(),
            "songs": set(),
            "features": set(),
        }

    releases = {}
    for release in data.get("releases", []):
        artist = artists.get(str(release.get("artistId", "")))
        if artist:
            title = str(release.get("title", "")).strip()
            if title:
                artist["albums"].add(title)
            releases[str(release.get("id", ""))] = artist

    for song in data.get("songs", []):
        artist = releases.get(str(song.get("releaseId", "")))
        if not artist:
            continue
        title = str(song.get("title", "")).strip()
        if title:
            artist["songs"].add(title)
        for feature in re.split(r"[,;]", str(song.get("features", ""))):
            feature = feature.strip()
            if feature:
                artist["features"].add(feature)

    for artist in artists.values():
        for key in ("albums", "songs", "features"):
            artist[key] = sorted(artist[key])
    return list(artists.values())


def match_score(artist, candidate_name, albums=(), songs=()):
    """Score identity by name and corroborating local catalogue metadata."""
    expected_names = [normalize(value) for value in artist_spellings(artist)]
    actual = normalize(candidate_name)
    if not expected_names or not actual:
        return 0.0
    name_score = max(SequenceMatcher(None, expected, actual).ratio() for expected in expected_names)
    if actual in expected_names:
        name_score = 0.78

    evidence = {normalize(value) for value in [*albums, *songs] if normalize(value)}
    known = {normalize(value) for value in artist["albums"] + artist["songs"] if normalize(value)}
    corroboration = bool(evidence & known)
    return min(1.0, name_score + (0.22 if corroboration else 0.0))


def ranked_matches(artist, candidates):
    merged = {}
    for candidate in candidates:
        identifier = str(candidate.get("id", ""))
        if not identifier:
            continue
        if identifier not in merged:
            merged[identifier] = {**candidate, "albums": [], "songs": []}
        for field in ("albums", "songs"):
            merged[identifier][field].extend(candidate.get(field, []))
        if not merged[identifier].get("url") and candidate.get("url"):
            merged[identifier]["url"] = candidate["url"]

    ranked = []
    for candidate in merged.values():
        score = match_score(
            artist,
            candidate.get("name", ""),
            candidate.get("albums", []),
            candidate.get("songs", []),
        )
        candidate_name = normalize(candidate.get("name", ""))
        exact_spelling = candidate_name in {normalize(value) for value in artist_spellings(artist)}
        candidate_titles = {normalize(value) for value in candidate.get("albums", []) + candidate.get("songs", []) if normalize(value)}
        own_titles = {normalize(value) for value in artist["albums"] + artist["songs"] if normalize(value)}
        ranked.append({
            **candidate,
            "score": round(score, 3),
            "exact_spelling": exact_spelling,
            "catalogue_evidence": bool(candidate_titles & own_titles),
        })
    return sorted(ranked, key=lambda item: (-item["score"], normalize(item.get("name", ""))))[
        :MAX_MATCH_CANDIDATES
    ]


def confident_match(matches):
    """Never automatically assign an ID from spelling similarity alone."""
    if not matches:
        return None
    top = matches[0]
    if top["score"] < 0.9 or not top.get("exact_spelling") or not top.get("catalogue_evidence"):
        return None
    if len(matches) > 1 and top["score"] - matches[1]["score"] < 0.08:
        return None
    return top


def request_json(url, headers=None):
    return api_request(url, headers=headers or {})


def apple_search(artist):
    """Try exact provided spellings in Kenya and, when needed, the US storefront."""
    candidates = {}
    variants = artist_spellings(artist)[:3]
    if not variants:
        return []
    for country in ("KE", "US"):
        for spelling in variants:
            query = urllib.parse.urlencode(
                {"term": spelling, "entity": "musicArtist", "limit": 25, "country": country}
            )
            for item in (request_json("https://itunes.apple.com/search?" + query) or {}).get("results", []):
                artist_id = str(item.get("artistId") or "")
                if artist_id and artist_id not in candidates:
                    candidates[artist_id] = {
                        "id": artist_id,
                        "name": item.get("artistName", ""),
                        "url": item.get("artistViewUrl", ""),
                        "albums": [],
                        "songs": [],
                    }

        for title in (artist["albums"] + artist["songs"])[:3]:
            for spelling in variants[:2]:
                query = urllib.parse.urlencode(
                    {"term": f"{spelling} {title}", "entity": "song", "limit": 25, "country": country}
                )
                for item in (request_json("https://itunes.apple.com/search?" + query) or {}).get("results", []):
                    artist_id = str(item.get("artistId") or "")
                    if not artist_id:
                        continue
                    candidate = candidates.setdefault(artist_id, {
                        "id": artist_id,
                        "name": item.get("artistName", ""),
                        "url": item.get("artistViewUrl", ""),
                        "albums": [],
                        "songs": [],
                    })
                    candidate["albums"].append(item.get("collectionName", ""))
                    candidate["songs"].append(item.get("trackName", ""))
        ranked = ranked_matches(artist, list(candidates.values()))
        if confident_match(ranked):
            return ranked
    return ranked_matches(artist, list(candidates.values()))

def spotify_request(path, token, params=None):
    url = "https://api.spotify.com/v1/" + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    return request_json(url, {"Authorization": "Bearer " + token})


def spotify_search(artist, token):
    """Search the official Spotify API by the catalogue name and saved spellings."""
    variants = artist_spellings(artist)[:3]
    candidates = {}
    for spelling in variants:
        data = spotify_request("search", token, {"q": f'artist:"{spelling}"', "type": "artist", "limit": 20})
        for item in data.get("artists", {}).get("items", []):
            artist_id = str(item.get("id") or "")
            if not artist_id:
                continue
            candidates.setdefault(artist_id, {
                "id": artist_id,
                "name": item.get("name", ""),
                "url": item.get("external_urls", {}).get("spotify", ""),
                "albums": [],
                "songs": [],
            })

    for title in artist["albums"][:3]:
        for spelling in variants[:2]:
            data = spotify_request("search", token, {
                "q": f'album:"{title}" artist:"{spelling}"',
                "type": "album", "limit": 10
            })
            for album in data.get("albums", {}).get("items", []):
                for album_artist in album.get("artists", []):
                    identifier = str(album_artist.get("id") or "")
                    if not identifier:
                        continue
                    candidate = candidates.setdefault(identifier, {
                        "id": identifier,
                        "name": album_artist.get("name", ""),
                        "url": album_artist.get("external_urls", {}).get("spotify", ""),
                        "albums": [],
                        "songs": [],
                    })
                    candidate["albums"].append(album.get("name", ""))

    for title in artist["songs"][:2]:
        for spelling in variants[:2]:
            data = spotify_request("search", token, {
                "q": f'track:"{title}" artist:"{spelling}"',
                "type": "track", "limit": 10
            })
            for track in data.get("tracks", {}).get("items", []):
                for track_artist in track.get("artists", []):
                    identifier = str(track_artist.get("id") or "")
                    if not identifier:
                        continue
                    candidate = candidates.setdefault(identifier, {
                        "id": identifier,
                        "name": track_artist.get("name", ""),
                        "url": track_artist.get("external_urls", {}).get("spotify", ""),
                        "albums": [],
                        "songs": [],
                    })
                    candidate["songs"].append(track.get("name", ""))
    return ranked_matches(artist, list(candidates.values()))

def bearer_token(client_id, client_secret):
    credentials = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    body = urllib.parse.urlencode({"grant_type": "client_credentials"}).encode()
    request = urllib.request.Request(
        "https://accounts.spotify.com/api/token",
        data=body,
        headers={
            "Authorization": "Basic " + credentials,
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)["access_token"]


def login(email, password):
    response = api_request(
        SUPABASE_URL + "/auth/v1/token?grant_type=password",
        json.dumps({"email": email, "password": password}).encode(),
        HEADERS,
    )
    headers = {**HEADERS, "Authorization": "Bearer " + response["access_token"]}
    return response["user"]["id"], headers


def rest_get(path, headers):
    return api_request(SUPABASE_URL + path, headers=headers)


def rest_write(path, data, headers, method="PATCH", prefer="return=representation"):
    write_headers = {**headers, "Prefer": prefer}
    return api_request(
        SUPABASE_URL + path,
        json.dumps(data, separators=(",", ":")).encode(),
        write_headers,
        method,
    )


def ensure_radar_row(user_id, headers):
    path = "/rest/v1/livy_radar?user_id=eq." + urllib.parse.quote(user_id, safe="")
    rows = rest_get(path, headers)
    if rows:
        return path, rows[0]
    rest_write(
        "/rest/v1/livy_radar?on_conflict=user_id",
        {"user_id": user_id, "watchlist": [], "releases": [], "scan_errors": []},
        headers,
        method="POST",
        prefer="resolution=ignore-duplicates,return=minimal",
    )
    rows = rest_get(path, headers)
    if not rows:
        raise RuntimeError("Could not initialise the authenticated user's radar row")
    return path, rows[0]


def merge_watchlist(catalogue, previous, now):
    by_id = {str(item.get("catalogue_id")): item for item in previous if item.get("catalogue_id")}
    by_name = {normalize(item.get("name")): item for item in previous if item.get("name")}
    watchlist = []
    newly_added = set()
    retained = set()
    for artist in catalogue:
        old = by_id.get(artist["catalogue_id"]) or by_name.get(normalize(artist["name"]))
        if old is not None:
            retained.add(id(old))
        item = {
            **(old or {}),
            "catalogue_id": artist["catalogue_id"],
            "name": artist["name"],
            "search_spellings": (old or {}).get("search_spellings") or artist.get("search_spellings", ""),
            "genre": artist.get("genre", ""),
            "albums": artist["albums"],
            "songs": artist["songs"],
            "features": artist["features"],
            "baseline_at": (old or {}).get("baseline_at") or now.date().isoformat(),
            "baseline_pending": (old or {}).get("baseline_pending", not bool(old)),
        }
        if not old:
            newly_added.add(artist["catalogue_id"])
        watchlist.append(item)

    catalogue_ids = {item["catalogue_id"] for item in catalogue}
    watchlist.extend(
        item for item in previous
        if id(item) not in retained
        and (not item.get("catalogue_id") or str(item["catalogue_id"]) not in catalogue_ids)
    )
    return watchlist, newly_added


def release_key(item):
    identity = "|".join(
        normalize(item.get(key, "")) for key in ("artist", "title", "date")
    )
    return hashlib.sha256(identity.encode()).hexdigest()[:24]


def valid_release_date(value):
    return bool(re.fullmatch(r"\d{4}(?:-\d{2}(?:-\d{2})?)?", str(value or "")))


def known_in_catalogue(release, workspace, artist):
    artist_id = str(artist["catalogue_id"])
    release_title = normalize(release.get("title"))
    if any(
        str(item.get("artistId")) == artist_id
        and normalize(item.get("title")) == release_title
        for item in workspace.get("releases", [])
    ):
        return True
    return any(
        str(item.get("releaseId", "")) in {
            str(existing.get("id", ""))
            for existing in workspace.get("releases", [])
            if str(existing.get("artistId", "")) == artist_id
        }
        and normalize(item.get("title")) == release_title
        for item in workspace.get("songs", [])
    )


def apple_releases(watch, artist_name):
    data = request_json(
        "https://itunes.apple.com/lookup?"
        + urllib.parse.urlencode(
            {"id": watch["apple"], "entity": "album", "limit": 200, "country": "KE"}
        )
    )
    releases = []
    for item in data.get("results", []):
        if item.get("wrapperType") != "collection":
            continue
        track_count = int(item.get("trackCount") or 0)
        kind = (
            "Single" if track_count == 1
            else "EP" if 1 < track_count <= 6
            else str(item.get("collectionType") or "Album").title()
        )
        releases.append(
            {
                "id": "apple:" + str(item.get("collectionId", "")),
                "artist": artist_name,
                "title": item.get("collectionName", ""),
                "date": str(item.get("releaseDate", ""))[:10],
                "url": item.get("collectionViewUrl", ""),
                "source": "Apple Music",
                "kind": kind,
                "platform_id": str(item.get("collectionId", "")),
            }
        )
    return releases


def spotify_releases(watch, artist_name, token):
    releases = []
    offset = 0
    while True:
        data = spotify_request(
            "artists/" + urllib.parse.quote(watch["spotify"], safe="") + "/albums",
            token,
            {
                "include_groups": "album,single,compilation,appears_on",
                "market": "KE",
                "limit": 50,
                "offset": offset,
            },
        )
        items = data.get("items", [])
        for item in items:
            group = item.get("album_group", item.get("album_type", "release"))
            releases.append(
                {
                    "id": "spotify:" + str(item.get("id", "")),
                    "artist": artist_name,
                    "title": item.get("name", ""),
                    "date": str(item.get("release_date", ""))[:10],
                    "date_precision": item.get("release_date_precision", "day"),
                    "url": item.get("external_urls", {}).get("spotify", ""),
                    "source": "Spotify",
                    "kind": "Featured appearance" if group == "appears_on" else group.title(),
                    "platform_id": str(item.get("id", "")),
                }
            )
        if not data.get("next") or not items:
            break
        offset += len(items)
    return releases


def release_tracks(release, token=None):
    if release["source"] == "Apple Music":
        data = request_json(
            "https://itunes.apple.com/lookup?"
            + urllib.parse.urlencode(
                {"id": release["platform_id"], "entity": "song", "country": "KE"}
            )
        )
        return [
            item.get("trackName", "")
            for item in data.get("results", [])
            if item.get("wrapperType") == "track" and item.get("trackName")
        ]
    data = spotify_request("albums/" + urllib.parse.quote(release["platform_id"], safe="") + "/tracks", token, {"limit": 50})
    return [item.get("name", "") for item in data.get("items", []) if item.get("name")]


def detect_releases(catalogue, watchlist, radar, workspace, spotify_token, now, new_artist_ids=None):
    """Return merged detections, new notifications, tasks, and platform errors."""
    artists = {artist["catalogue_id"]: artist for artist in catalogue}
    watch_by_id = {str(item.get("catalogue_id", "")): item for item in watchlist}
    known = {release_key(item): item for item in radar.get("releases", [])}
    new_releases = []
    errors = []
    tasks = []
    new_artist_ids = new_artist_ids or set()

    for artist_id, watch in watch_by_id.items():
        artist = artists.get(artist_id)
        artist_name = (artist or {}).get("name", watch.get("name", ""))
        found = []
        if watch.get("apple"):
            try:
                found.extend(apple_releases(watch, artist_name))
            except Exception as error:
                errors.append(f"Apple Music · {artist_name}: {error}")
        if spotify_token and watch.get("spotify"):
            try:
                found.extend(spotify_releases(watch, artist_name, spotify_token))
            except Exception as error:
                errors.append(f"Spotify · {artist_name}: {error}")

        baseline = watch.get("baseline_at") or now.date().isoformat()
        for release in found:
            if not release.get("title") or not valid_release_date(release.get("date")):
                continue
            key = release_key(release)
            existing = known.get(key)
            if existing:
                sources = set(existing.get("sources", [existing.get("source", "")]))
                sources.add(release["source"])
                existing["sources"] = sorted(source for source in sources if source)
                if not existing.get("url") and release.get("url"):
                    existing["url"] = release["url"]
                if existing.get("notification_status") == "pending":
                    new_releases.append(existing)
                task_id = "radar-" + key
                if (
                    existing.get("status") == "Awaiting review"
                    and not any(item.get("id") == task_id for item in workspace.get("tasks", []))
                    and not any(item.get("id") == task_id for item in tasks)
                ):
                    tasks.append(
                        {
                            "id": task_id,
                            "task": f"Review new release: {artist_name} — {existing['title']}",
                            "dueDate": now.date().isoformat(),
                            "priority": "medium",
                            "status": "pending",
                            "dateCompleted": "",
                            "sourceReleaseId": existing["id"],
                        }
                    )
                continue

            in_catalogue = bool(artist and known_in_catalogue(release, workspace, artist))
            is_baseline = (
                not radar.get("checked_at")
                or artist_id in new_artist_ids
                or watch.get("baseline_pending")
                or len(release["date"]) < 10
                or release["date"] < baseline
            )
            release.update(
                {
                    "id": release["id"],
                    "key": key,
                    "sources": [release["source"]],
                    "songs": [],
                    "status": "In catalogue" if in_catalogue else "Baseline" if is_baseline else "Awaiting review",
                    "notification_status": "pending" if not is_baseline and not in_catalogue else "not_required",
                }
            )
            if not is_baseline and not in_catalogue:
                try:
                    release["songs"] = release_tracks(release, spotify_token)
                except Exception as error:
                    errors.append(f"Release details · {artist_name} — {release['title']}: {error}")
                new_releases.append(release)
                task_id = "radar-" + key
                if not any(item.get("id") == task_id for item in workspace.get("tasks", [])):
                    tasks.append(
                        {
                            "id": task_id,
                            "task": f"Review new release: {artist_name} — {release['title']}",
                            "dueDate": now.date().isoformat(),
                            "priority": "medium",
                            "status": "pending",
                            "dateCompleted": "",
                            "sourceReleaseId": release["id"],
                        }
                    )
            known[key] = release

    pending = {
        release["id"]: release
        for release in new_releases
        if release.get("notification_status") == "pending"
    }
    pending.update(
        {
            release["id"]: release
            for release in known.values()
            if release.get("notification_status") == "pending"
        }
    )
    return list(known.values()), list(pending.values()), tasks, errors


def compose_email(new_releases, errors, test=False):
    message = EmailMessage()
    message["From"] = EMAIL_SENDER
    message["To"] = EMAIL_RECIPIENT
    message["Subject"] = "LIVY — Test email" if test else "LIVY — Daily release briefing"
    if test:
        message.set_content("This is a manual test email from the WMA Operations Hub release monitor.")
        return message

    grouped = {}
    for release in new_releases:
        grouped.setdefault(release["artist"], []).append(release)
    lines = ["LIVY daily release briefing"]
    if grouped:
        for artist, releases in sorted(grouped.items()):
            lines.extend(["", artist])
            for release in releases:
                songs = ", ".join(release.get("songs", []))
                sources = ", ".join(release.get("sources", [release.get("source", "")]))
                lines.append(
                    f"- {release['title']} ({release['kind']}) — {release['date']}"
                    + (f"\n  Songs: {songs}" if songs else "")
                    + (f"\n  Platforms: {sources}" if sources else "")
                    + f"\n  {release['url']}"
                    + "\n  Recommended action: review the release and confirm WMA rights/distribution before planning an upload."
                )
    else:
        lines.extend(["", "No new releases detected today."])
    if errors:
        lines.extend(["", "Platform connection / scan errors:"])
        lines.extend(f"- {error}" for error in errors)
    message.set_content("\n".join(lines))
    return message


def _send_via_smtp(message, app_password, use_ssl):
    context = ssl.create_default_context()
    if use_ssl:
        with smtplib.SMTP_SSL(
            "smtp.gmail.com", 465, timeout=SMTP_TIMEOUT, context=context
        ) as server:
            server.login(EMAIL_SENDER, app_password)
            server.send_message(message)
        return

    with smtplib.SMTP("smtp.gmail.com", 587, timeout=SMTP_TIMEOUT) as server:
        server.ehlo()
        server.starttls(context=context)
        server.ehlo()
        server.login(EMAIL_SENDER, app_password)
        server.send_message(message)


def send_email(message, app_password):
    app_password = "".join((app_password or "").split())
    if not app_password:
        raise EmailDeliveryError("GMAIL_APP_PASSWORD is not configured.")

    network_errors = (OSError, smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError)
    for use_ssl in (True, False):
        for attempt in range(SMTP_ATTEMPTS):
            try:
                _send_via_smtp(message, app_password, use_ssl)
                return
            except smtplib.SMTPAuthenticationError as error:
                raise EmailAuthenticationError(
                    f"Gmail authentication failed (SMTP {error.smtp_code}); "
                    "verify GMAIL_SENDER and GMAIL_APP_PASSWORD."
                ) from None
            except network_errors:
                if attempt + 1 == SMTP_ATTEMPTS:
                    break
            except smtplib.SMTPException as error:
                smtp_code = getattr(error, "smtp_code", None)
                code_detail = f" (SMTP {smtp_code})" if smtp_code is not None else ""
                raise EmailDeliveryError(f"Gmail SMTP delivery failed{code_detail}.") from None

    raise EmailDeliveryError(
        f"Gmail network connection failed using SMTP SSL and STARTTLS "
        f"after {SMTP_ATTEMPTS * 2} attempts."
    )


def save_workspace_tasks(user_id, headers, original, tasks):
    if not tasks:
        return
    data = original.get("data") or {}
    data["tasks"] = data.get("tasks", []) + tasks
    updated_at = dt.datetime.now(dt.timezone.utc).isoformat()
    path = (
        "/rest/v1/wma_workspace?user_id=eq."
        + urllib.parse.quote(user_id, safe="")
        + "&updated_at=eq."
        + urllib.parse.quote(str(original["updated_at"]), safe="")
    )
    result = rest_write(
        path,
        {"data": data, "updated_at": updated_at},
        headers,
    )
    if not result:
        raise RuntimeError("Catalogue changed during scan; new review tasks were not saved")


RECENT_RELEASE_START = "2026-12-16"

def youtube_uploads(watch, today):
    channel = str(watch.get("youtube_channel_id", ""))
    if not re.fullmatch(r"UC[A-Za-z0-9_-]{22}", channel):
        return []
    url = "https://www.youtube.com/feeds/videos.xml?" + urllib.parse.urlencode({"channel_id": channel})
    req = urllib.request.Request(url, headers={"User-Agent": "LIVY Release Radar/1.0"})
    with urllib.request.urlopen(req, timeout=15) as response:
        raw = response.read(2_000_001)
    if len(raw) > 2_000_000:
        raise RuntimeError("YouTube feed is too large")
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015", "media": "http://search.yahoo.com/mrss/"}
    root = ET.fromstring(raw)
    found = []
    for entry in root.findall("a:entry", ns):
        video_id = entry.findtext("yt:videoId", "", ns)
        owner = entry.findtext("yt:channelId", "", ns)
        date = entry.findtext("a:published", "", ns)[:10]
        title = entry.findtext("a:title", "", ns).strip()
        if owner != channel or not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id) or not title:
            continue
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or not RECENT_RELEASE_START <= date <= today:
            continue
        thumb = entry.find("media:group/media:thumbnail", ns)
        found.append({"id": "youtube:" + video_id, "key": "youtube:" + video_id + ":" + str(watch.get("catalogue_id", "")),
                      "platform_id": video_id, "catalogue_id": str(watch.get("catalogue_id", "")), "artist": watch.get("name", ""),
                      "title": title, "date": date, "source": "YouTube", "sources": ["YouTube"],
                      "url": "https://www.youtube.com/watch?v=" + video_id, "kind": "Video upload — review",
                      "artwork": thumb.get("url", "") if thumb is not None else "", "songs": [],
                      "status": "Awaiting review", "notification_status": "not_required"})
    return found

def scan(test_email=False):
    if test_email:
        send_email(compose_email([], [], test=True), os.environ.get("GMAIL_APP_PASSWORD", ""))
        print("Manual test email sent.")
        return {"artists": 0, "new_releases": 0, "test_email": True}

    email = os.environ["LIVY_EMAIL"]
    password = os.environ["LIVY_PASSWORD"]
    user_id, headers = login(email, password)
    workspace_rows = rest_get(
        "/rest/v1/wma_workspace?user_id=eq."
        + urllib.parse.quote(user_id, safe="")
        + "&select=data,updated_at",
        headers,
    )
    if not workspace_rows:
        raise RuntimeError("No catalogue workspace exists for the authenticated Supabase user")
    workspace_row = workspace_rows[0]
    workspace = workspace_row.get("data") or {}
    catalogue = catalogue_artists(workspace)
    radar_path, radar = ensure_radar_row(user_id, headers)
    now = dt.datetime.now(dt.timezone.utc)
    watchlist, newly_added = merge_watchlist(catalogue, radar.get("watchlist", []), now)
    platform_errors = []

    spotify_token = None
    client_id = os.getenv("SPOTIFY_CLIENT_ID")
    client_secret = os.getenv("SPOTIFY_CLIENT_SECRET")
    if client_id and client_secret:
        try:
            spotify_token = bearer_token(client_id, client_secret)
        except Exception as error:
            platform_errors.append("Spotify authentication: " + str(error))

    for artist in catalogue:
        watch = next(item for item in watchlist if item["catalogue_id"] == artist["catalogue_id"])
        matching_artist = {**artist, "search_spellings": watch.get("search_spellings", artist.get("search_spellings", ""))}
        if not watch.get("apple"):
            try:
                matches = apple_search(matching_artist)
                match = confident_match(matches)
                watch["apple_candidates"] = matches
                if match:
                    watch["apple"] = match["id"]
                    watch["apple_url"] = match["url"]
                    watch.pop("apple_candidates", None)
            except Exception as error:
                platform_errors.append(f"Apple Music artist search · {artist['name']}: {error}")
        if spotify_token and not watch.get("spotify"):
            try:
                matches = spotify_search(matching_artist, spotify_token)
                match = confident_match(matches)
                watch["spotify_candidates"] = matches
                if match:
                    watch["spotify"] = match["id"]
                    watch["spotify_url"] = match["url"]
                    watch.pop("spotify_candidates", None)
            except Exception as error:
                platform_errors.append(f"Spotify artist search · {artist['name']}: {error}")

    releases, new_releases, tasks, errors = detect_releases(
        catalogue, watchlist, radar, workspace, spotify_token, now, newly_added
    )
    # Channel uploads are leads, not confirmed audio releases.
    video_keys = {item.get('key') for item in releases}
    for watch in watchlist:
        if watch.get('youtube_channel_id'):
            try:
                for item in youtube_uploads(watch, (now + dt.timedelta(hours=3)).date().isoformat()):
                    if item['key'] not in video_keys:
                        releases.append(item)
                        video_keys.add(item['key'])
            except Exception as error:
                errors.append(f"YouTube · {watch.get('name', '')}: {error}")
        watch.pop("baseline_pending", None)
    all_errors = platform_errors + errors
    updated = {
        "user_id": user_id,
        "watchlist": watchlist,
        "releases": releases,
        "checked_at": now.isoformat(),
        "scan_errors": all_errors,
    }
    query = radar_path
    for field in ("watchlist", "releases"):
        query += "&" + field + "=eq." + urllib.parse.quote(
            json.dumps(radar.get(field, []), separators=(",", ":")), safe=""
        )
    if radar.get("checked_at"):
        query += "&checked_at=eq." + urllib.parse.quote(str(radar["checked_at"]), safe="")
    else:
        query += "&checked_at=is.null"
    result = rest_write(query, updated, headers)
    if not result:
        raise RuntimeError("Radar changed during scan; retry to avoid overwriting a concurrent edit")

    save_workspace_tasks(user_id, headers, workspace_row, tasks)
    should_send = bool(new_releases) or now.hour == 4
    if should_send:
        try:
            send_email(
                compose_email(new_releases, all_errors),
                os.environ.get("GMAIL_APP_PASSWORD", ""),
            )
        except EmailDeliveryError as error:
            all_errors.append(str(error))
        else:
            pending_ids = {release["id"] for release in new_releases}
            if pending_ids:
                sent_releases = [
                    {**release, "notification_status": "sent"}
                    if release.get("id") in pending_ids
                    else release
                    for release in releases
                ]
                notification_guard = (
                    radar_path
                    + "&checked_at=eq."
                    + urllib.parse.quote(now.isoformat(), safe="")
                    + "&releases=eq."
                    + urllib.parse.quote(json.dumps(releases, separators=(",", ":")), safe="")
                )
                if not rest_write(notification_guard, {"releases": sent_releases}, headers):
                    raise RuntimeError("Email was sent, but its delivery status could not be saved")
    print(
        f"Artists monitored: {len(watchlist)}; new releases: {len(new_releases)}; "
        f"review tasks: {len(tasks)}; errors: {len(all_errors)}"
    )
    for error in all_errors:
        print("ERROR: " + error)
    return {
        "artists": len(watchlist),
        "new_releases": len(new_releases),
        "tasks": len(tasks),
        "errors": all_errors,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test-email", action="store_true", help="send a manual test email")
    args = parser.parse_args()
    scan(test_email=args.test_email)


if __name__ == "__main__":
    main()
