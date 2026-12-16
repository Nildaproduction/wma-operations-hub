# Spotify catalogue connection

In Supabase Edge Functions Secrets, save SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET from your Spotify developer app. This can be done from a phone browser. Do not put these credentials in public files or frontend code.

In Music research, select Spotify and use Check Spotify connection. Search an artist or release, or paste a direct Spotify artist, album or track link. A track link opens its parent release. Search provides ten results per page with a More results control. Artist catalogue lookup retrieves up to 500 albums and singles available in Kenya. Release lookup retrieves up to 500 tracks.

Existing release cards include Match with Spotify. Review the matching edition, then save it. Source identifiers and exact normalized artist/title/date matches are used to reuse records. Spotify IDs and links are stored separately from Apple identifiers. Existing upload confirmations are retained. Different names or editions can still require manual reconciliation.

Spotify artist credits are retained without claiming that every credited artist is a featured performer. Partial dates remain partial in source metadata. Multi-track releases labelled single by Spotify require review because the API does not supply a separate EP type. Compilations are grouped under Albums with a visible note.

The integration uses server-side Client Credentials. It does not access personal Spotify playlists, control playback or download audio. Redirect URIs are not used by this authentication flow. Spotify account and access-tier requirements apply.

Tests covered token caching, authentication/configuration errors, pagination, metadata precision, identifiers, merge preservation and DOM integration. They used mock Spotify responses. Live access with the owner's app credentials has not been confirmed.
