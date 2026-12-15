'use strict';

let radarCache = { watchlist: [], releases: [], scan_errors: [] };
let discoveryError = '';
const radarPath = () => `/rest/v1/livy_radar?user_id=eq.${encodeURIComponent(session.user.id)}`;
const normalized = value => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

async function loadRadar() {
  await refresh();
  let rows;
  try {
    rows = await request(radarPath());
  } catch (error) {
    throw Error('Radar database read failed: ' + error.message);
  }
  if (!rows.length) {
    await request('/rest/v1/livy_radar?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: session.user.id, watchlist: [], releases: [], scan_errors: [] })
    });
    rows = await request(radarPath());
  }
  if (!rows.length) throw Error('Radar row was not available to the signed-in Supabase user');
  return rows[0];
}

async function saveRadar(change) {
  const current = await loadRadar();
  const patch = typeof change === 'function' ? change(current) : change;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw Error('Invalid Radar update request.');
  }
  // Avoid sending the entire watchlist and release history as URL filters.
  // Those long URLs can fail at the API gateway as the catalogue grows.
  const changedKeys = Object.keys(patch).filter(key =>
    JSON.stringify(patch[key]) !== JSON.stringify(current[key])
  );
  if (!changedKeys.length) {
    radarCache = current;
    return current;
  }
  // Preserve the last scan's revision when a scheduled scan runs concurrently.
  // Only fields explicitly present in patch are updated, never the entire row.
  const scanGuard = current.checked_at
    ? `checked_at=eq.${encodeURIComponent(current.checked_at)}`
    : 'checked_at=is.null';
  let rows;
  try {
    rows = await request(`${radarPath()}&${scanGuard}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(patch)
    });
  } catch (error) {
    throw Error('Radar update request failed: ' + error.message +
      '. The upload catalogue is unaffected; Radar changes could not be verified.');
  }
  if (!rows?.length) {
    throw Error('Radar was updated by another scan or device. Reopen Radar and retry; your previous records are retained.');
  }
  radarCache = rows[0];
  return rows[0];
}

function catalogueEvidence() {
  return db.artists.map(artist => {
    const artistReleases = db.releases.filter(release => release.artistId === artist.id);
    const releaseIds = new Set(artistReleases.map(release => release.id));
    const songs = db.songs.filter(song => releaseIds.has(song.releaseId));
    return {
      catalogue_id: artist.id,
      name: artist.name,
      genre: artist.genre || '',
      albums: artistReleases.map(release => release.title),
      songs: songs.map(song => song.title),
      features: [...new Set(songs.flatMap(song => String(song.features || '').split(/[,;]/).map(x => x.trim()).filter(Boolean)))]
    };
  });
}

function candidateScore(artist, candidate) {
  const name = normalized(artist.name);
  const match = normalized(candidate.artistName);
  if (!name || !match) return 0;
  let score = name === match ? 0.78 : Math.min(0.7, name.length / Math.max(name.length, match.length));
  if (candidate.evidence?.some(value => [...artist.albums, ...artist.songs].some(x => normalized(x) === normalized(value)))) score += 0.22;
  return Math.min(1, score);
}

async function appleCandidates(artist) {
  const query = async (term, entity) => {
    const params = new URLSearchParams({ term, entity, limit: '25', country: 'KE' });
    const response = await fetch(`https://itunes.apple.com/search?${params}`);
    if (!response.ok) throw Error(`Apple Music search returned HTTP ${response.status}`);
    return (await response.json()).results || [];
  };
  const candidates = new Map();
  for (const item of await query(artist.name, 'musicArtist')) {
    if (!item.artistId) continue;
    candidates.set(String(item.artistId), {
      id: String(item.artistId), name: item.artistName, url: item.artistViewUrl, evidence: []
    });
  }
  for (const title of [...artist.albums, ...artist.songs].slice(0, 3)) {
    for (const item of await query(`${artist.name} ${title}`, 'song')) {
      if (!item.artistId) continue;
      const id = String(item.artistId);
      if (!candidates.has(id)) candidates.set(id, {
        id, name: item.artistName, url: item.artistViewUrl, evidence: []
      });
      candidates.get(id).evidence.push(item.collectionName, item.trackName);
    }
  }
  return [...candidates.values()].map(item => ({ ...item, score: candidateScore(artist, item) }))
    .sort((a, b) => b.score - a.score).slice(0, 5);
}

function bestCandidate(candidates) {
  if (!candidates.length || candidates[0].score < 0.9) return null;
  if (candidates[1] && candidates[0].score - candidates[1].score < 0.08) return null;
  return candidates[0];
}

async function discoverArtists(button) {
  button.disabled = true;
  discoveryError = '';
  button.textContent = 'Discovering…';
  try {
    const artists = catalogueEvidence();
    const current = await loadRadar();
    const previous = current.watchlist || [];
    const byId = new Map(previous.filter(item => item.catalogue_id).map(item => [String(item.catalogue_id), item]));
    const byName = new Map(previous.filter(item => item.name).map(item => [normalized(item.name), item]));
    const watchlist = artists.map(artist => {
      const previousArtist = byId.get(String(artist.catalogue_id)) || byName.get(normalized(artist.name));
      return {
        ...(previousArtist || {}),
        ...artist,
        baseline_at: previousArtist?.baseline_at || new Date().toISOString().slice(0, 10),
        baseline_pending: previousArtist?.baseline_pending ?? !previousArtist
      };
    });
    const catalogIds = new Set(artists.map(artist => String(artist.catalogue_id)));
    watchlist.push(...previous.filter(item => !item.catalogue_id || !catalogIds.has(String(item.catalogue_id))));

    for (const artist of artists) {
      const watch = watchlist.find(item => String(item.catalogue_id) === String(artist.catalogue_id));
      if (!watch.apple) {
        try {
          const candidates = await appleCandidates(artist);
          const match = bestCandidate(candidates);
          if (match) {
            watch.apple = match.id;
            watch.apple_url = match.url || '';
            delete watch.apple_candidates;
          } else {
            watch.apple_candidates = candidates;
          }
        } catch (error) {
          discoveryError = `Apple Music discovery: ${error.message}`;
        }
      }
    }
    const discoveredById = new Map(watchlist
      .filter(item => item.catalogue_id)
      .map(item => [String(item.catalogue_id), item]));
    const saved = await saveRadar(latest => {
      const currentById = new Map((latest.watchlist || [])
        .filter(item => item.catalogue_id)
        .map(item => [String(item.catalogue_id), item]));
      const currentByName = new Map((latest.watchlist || [])
        .filter(item => item.name)
        .map(item => [normalized(item.name), item]));
      const updated = artists.map(artist => {
        const discovery = discoveredById.get(String(artist.catalogue_id)) || {};
        const current = currentById.get(String(artist.catalogue_id)) || currentByName.get(normalized(artist.name)) || {};
        const merged = {
          ...discovery,
          ...artist,
          ...current,
          catalogue_id: artist.catalogue_id,
          name: artist.name,
          genre: artist.genre,
          albums: artist.albums,
          songs: artist.songs,
          features: artist.features,
          baseline_at: current.baseline_at || discovery.baseline_at,
          baseline_pending: current.baseline_pending ?? discovery.baseline_pending ?? !Object.keys(current).length
        };
        for (const platform of ['apple', 'spotify']) {
          if (current[platform] || discovery[platform]) {
            merged[platform] = current[platform] || discovery[platform];
            merged[`${platform}_url`] = current[`${platform}_url`] || discovery[`${platform}_url`] || '';
            delete merged[`${platform}_candidates`];
          } else {
            merged[`${platform}_candidates`] = current[`${platform}_candidates`] || discovery[`${platform}_candidates`] || [];
          }
        }
        return merged;
      });
      const currentIds = new Set(artists.map(artist => String(artist.catalogue_id)));
      const currentNames = new Set(artists.map(artist => normalized(artist.name)));
      updated.push(...(latest.watchlist || []).filter(item =>
        (!item.catalogue_id || !currentIds.has(String(item.catalogue_id)))
        && (!item.name || !currentNames.has(normalized(item.name)))));
      return { watchlist: updated };
    });
    radarCache = saved;
    renderRadar($('view'));
  } catch (error) {
    discoveryError = error.message;
    renderRadar($('view'));
  } finally {
    button.disabled = false;
    button.textContent = 'Discover catalogue artists';
  }
}

function releaseLink(url) {
  try {
    const link = new URL(url);
    return link.protocol === 'https:' && ['music.apple.com', 'itunes.apple.com', 'open.spotify.com'].includes(link.hostname)
      ? `<a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">Open release</a>`
      : '';
  } catch {
    return '';
  }
}

function profileLink(url) {
  try {
    const link = new URL(url);
    return link.protocol === 'https:' && ['music.apple.com', 'itunes.apple.com', 'open.spotify.com'].includes(link.hostname)
      ? `<a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">Profile</a>`
      : '';
  } catch {
    return '';
  }
}

function artistMatchMarkup(watch, platform) {
  const candidates = watch[`${platform}_candidates`] || [];
  if (!candidates.length) return '<span class="muted">No unresolved candidates</span>';
  return candidates.map(candidate =>
    `<div class="tools"><span>${esc(candidate.name)} · confidence ${Math.round(candidate.score * 100)}%</span>` +
    `${profileLink(candidate.url)}` +
    `<button data-confirm-platform="${platform}" data-watch-id="${esc(watch.catalogue_id)}" data-candidate-id="${esc(candidate.id)}">Confirm</button></div>`
  ).join('');
}

async function confirmCandidate(button) {
  const { confirmPlatform: platform, watchId, candidateId } = button.dataset;
  radarCache = await saveRadar(current => {
    let found = false;
    const watchlist = current.watchlist.map(item => {
      if (String(item.catalogue_id) !== String(watchId)) return item;
      const candidate = item[`${platform}_candidates`]?.find(value => String(value.id) === candidateId);
      if (!candidate) return item;
      found = true;
      const updated = { ...item, [platform]: candidate.id, [`${platform}_url`]: candidate.url || '' };
      delete updated[`${platform}_candidates`];
      return updated;
    });
    if (!found) throw Error('This candidate is no longer available. Reload the radar and retry.');
    return { watchlist };
  });
  renderRadar($('view'));
}

async function renderRadar(view) {
  const currentPage = page;
  view.innerHTML = '<h2>Release Radar</h2><p>Loading private records…</p>';
  try {
    const radar = await loadRadar();
    if (page !== currentPage) return;
    radar.watchlist = Array.isArray(radar.watchlist) ? radar.watchlist : [];
    radar.releases = Array.isArray(radar.releases) ? radar.releases : [];
    radar.scan_errors = Array.isArray(radar.scan_errors) ? radar.scan_errors : [];
    radarCache = radar;
    if (currentPage === 'analytics') {
      view.innerHTML = `<h2>Music Intelligence</h2><div class="panel"><h3>Verified streaming totals: unavailable</h3>` +
        `<p>Public Apple Music and Spotify discovery data do not provide combined stream counts. No estimated streams are displayed.</p>` +
        `<p>Detected platform releases: ${radar.releases.length}</p></div>`;
      return;
    }
    const watchRows = radar.watchlist.map(watch => {
      const appleProfile = watch.apple_url ? releaseLink(watch.apple_url) : '';
      return `<tr><td>${esc(watch.name)}</td><td>${watch.apple ? `Confirmed · ${esc(watch.apple)} ${appleProfile}` : artistMatchMarkup(watch, 'apple')}</td>` +
        `<td>${watch.spotify ? `Confirmed · ${esc(watch.spotify)} ${watch.spotify_url ? releaseLink(watch.spotify_url) : ''}` : artistMatchMarkup(watch, 'spotify')}</td></tr>`;
    }).join('');
    const releases = [...radar.releases].sort((a, b) => String(b.date).localeCompare(String(a.date))).map(release =>
      `<div class="panel"><strong>${esc(release.artist)} — ${esc(release.title)}</strong>` +
      `<p>${esc(release.kind || 'Release')} · ${esc(release.date)} · ${esc((release.sources || [release.source]).filter(Boolean).join(', '))}</p>` +
      `<p>${(release.songs || []).map(esc).join(' · ')}</p>${releaseLink(release.url)}` +
      `<label>Review status<select data-release-status="${esc(release.id)}">${['Baseline', 'In catalogue', 'Awaiting review', 'Listened to', 'Permission pending', 'Ready for upload', 'Uploaded to WMA'].map(status => `<option ${status === release.status ? 'selected' : ''}>${status}</option>`).join('')}</select></label></div>`
    ).join('');
    view.innerHTML = `<h2>Release Radar</h2><p>Last successful scan: ${esc(radar.checked_at || 'Not yet run')}</p>` +
      `<div class="panel"><div class="tools"><h3>Monitored artists · ${radar.watchlist.length}</h3>` +
      `<button class="primary" id="discoverArtists">Discover catalogue artists</button>` +
      `<a href="https://github.com/Nildaproduction/wma-operations-hub/actions/workflows/radar.yml" target="_blank" rel="noopener noreferrer">Manual test email (GitHub Actions)</a></div>` +
      `<p class="muted">Spotify monitoring uses GitHub Secrets when available; Apple Music monitoring continues without Spotify credentials.</p>` +
      `<p id="discoveryError" role="status">${esc(discoveryError)}</p><div class="scroll"><table><thead><tr><th>Catalogue artist</th><th>Apple Music</th><th>Spotify</th></tr></thead><tbody>${watchRows || `<tr><td colspan="3">${db.artists.length ? 'No monitoring entries yet. Select Discover catalogue artists.' : 'Add artists to the catalogue to start monitoring.'}</td></tr>`}</tbody></table></div></div>` +
      `<div class="panel"><h3>Platform connection errors</h3>${(radar.scan_errors || []).map(error => `<p>${esc(error)}</p>`).join('') || '<p class="muted">No reported platform errors.</p>'}</div>` +
      `<div><h3>Latest releases · ${radar.releases.length}</h3>${releases || '<p class="muted">No releases detected yet.</p>'}</div>`;
    $('discoverArtists').onclick = event => discoverArtists(event.currentTarget);
    view.querySelectorAll('[data-confirm-platform]').forEach(button => {
      button.onclick = async () => {
        try { await confirmCandidate(button); } catch (error) { alert(error.message); }
      };
    });
    view.querySelectorAll('[data-release-status]').forEach(select => {
      select.onchange = async () => {
        try {
          radarCache = await saveRadar(current => ({
            releases: current.releases.map(release =>
              release.id === select.dataset.releaseStatus ? { ...release, status: select.value } : release)
          }));
          renderRadar($('view'));
        } catch (error) { alert(error.message); }
      };
    });
  } catch (error) {
    if (page === currentPage) view.textContent = `Radar unavailable: ${error.message}. Apply radar.sql in Supabase and sign in again.`;
  }
}

const previousLivyAnswer = livyAnswer;
livyAnswer = question => {
  if (/release|radar|detected|new music|new song/i.test(question)) {
    const releases = [...(radarCache.releases || [])]
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    if (!releases.length) return 'No releases have been detected yet. The next scheduled radar scan will populate this view.';
    return releases.slice(0, 10).map(release =>
      `${release.artist} — ${release.title} (${release.date}) · ${release.status}. ${release.url || 'No direct link available.'}`
    ).join('\n');
  }
  return previousLivyAnswer(question);
};
