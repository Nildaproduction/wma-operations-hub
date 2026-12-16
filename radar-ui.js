'use strict';

let radarCache = { watchlist: [], releases: [], scan_errors: [] };
let discoveryError = '';
const radarPath = () => `/rest/v1/livy_radar?user_id=eq.${encodeURIComponent(session.user.id)}`;
const normalized = value => String(value || '').normalize('NFKD').toLocaleLowerCase()
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function artistSpellings(artist) {
  const aliases = artist.search_spellings || artist.aliases || '';
  const names = [artist.name, ...(Array.isArray(aliases) ? aliases : String(aliases).split(/[,;|\n]+/))];
  const seen = new Set();
  return names.map(name => String(name || '').trim()).filter(name => {
    const key = normalized(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 5);
}

function radarOfflineKey(){return KEY+'-radar-cache-'+session.user.id;}
function cacheRadar(row){try{localStorage.setItem(radarOfflineKey(),JSON.stringify(row));}catch{}}
async function loadRadar() {
  if(navigator.onLine===false){const row=JSON.parse(localStorage.getItem(radarOfflineKey())||'null');if(!row)throw Error('No saved Radar snapshot. Open Radar online once.');return row;}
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
  cacheRadar(rows[0]);return rows[0];
}

async function saveRadar(change) {
  if(navigator.onLine===false)throw Error('Radar monitoring settings require internet. Saved catalogue and tasks remain editable offline.');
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
  radarCache = rows[0];cacheRadar(rows[0]);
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
      search_spellings: artist.search_spellings || artist.aliases || '',
      genre: artist.genre || '',
      albums: artistReleases.map(release => release.title),
      songs: songs.map(song => song.title),
      features: [...new Set(songs.flatMap(song => String(song.features || '').split(/[,;]/).map(x => x.trim()).filter(Boolean)))]
    };
  });
}

function candidateMatchInfo(artist, candidate) {
  const match = normalized(candidate.name || candidate.artistName);
  const exact = artistSpellings(artist).some(spelling => normalized(spelling) === match);
  const known = new Set([...(artist.albums || []), ...(artist.songs || [])].map(normalized).filter(Boolean));
  const evidence = (candidate.evidence || []).some(value => known.has(normalized(value)));
  const similarity = artistSpellings(artist).reduce((max, spelling) => {
    const name = normalized(spelling);
    if (!name || !match) return max;
    return Math.max(max, name === match ? 1 : 0);
  }, 0);
  return {exact_spelling: exact, catalogue_evidence: evidence, similarity};
}
function candidateScore(artist, candidate) {
  const flags = candidateMatchInfo(artist, candidate);
  // Never equate spelling similarity alone with a confirmed identity.
  if (flags.exact_spelling) return flags.catalogue_evidence ? 1 : 0.78;
  return flags.catalogue_evidence ? 0.22 : 0;
}
async function appleCandidates(artist) {
  const query = async (term, entity, country) => {
    const params = new URLSearchParams({ term, entity, limit: '25', country });
    const response = await fetch('https://itunes.apple.com/search?' + params);
    if (!response.ok) throw Error('Apple Music search returned HTTP ' + response.status);
    return (await response.json()).results || [];
  };
  const candidates = new Map();
  const spellings = artistSpellings(artist).slice(0, 3);
  for (const country of ['KE', 'US']) {
    for (const spelling of spellings) {
      for (const item of await query(spelling, 'musicArtist', country)) {
        if (!item.artistId) continue;
        const id = String(item.artistId);
        if (!candidates.has(id)) candidates.set(id, {
          id, name: item.artistName || '', url: item.artistViewUrl || '', evidence: []
        });
      }
    }
    for (const title of [...artist.albums, ...artist.songs].slice(0, 3)) {
      for (const spelling of spellings.slice(0, 2)) {
        for (const item of await query(spelling + ' ' + title, 'song', country)) {
          if (!item.artistId) continue;
          const id = String(item.artistId);
          if (!candidates.has(id)) candidates.set(id, {
            id, name: item.artistName || '', url: item.artistViewUrl || '', evidence: []
          });
          candidates.get(id).evidence.push(item.collectionName || '', item.trackName || '');
        }
      }
    }
    const ranked = [...candidates.values()].map(item => ({
      ...item, ...candidateMatchInfo(artist, item), score: candidateScore(artist, item)
    })).sort((x,y) => y.score - x.score).slice(0,5);
    if (bestCandidate(ranked)) return ranked;
  }
  return [...candidates.values()].map(item => ({
    ...item, ...candidateMatchInfo(artist, item), score: candidateScore(artist, item)
  })).sort((x,y) => y.score - x.score).slice(0,5);
}
function bestCandidate(candidates) {
  if (!candidates.length) return null;
  const first = candidates[0];
  if (!first.exact_spelling || !first.catalogue_evidence || first.score < 0.9) return null;
  if (candidates[1] && first.score - candidates[1].score < 0.08) return null;
  return first;
}
function officialArtistProfile(platform, text) {
  let url;
  try { url = new URL(String(text || '').trim()); }
  catch { throw Error('Paste an official artist profile URL, not a search URL or artist name.'); }
  if (url.protocol !== 'https:') throw Error('Use a secure official profile link.');
  const pieces = url.pathname.split('/').filter(Boolean);
  if (platform === 'spotify') {
    const i = pieces.indexOf('artist');
    const id = i >= 0 ? pieces[i+1] : '';
    if (url.hostname !== 'open.spotify.com' || !/^[A-Za-z0-9]{22}$/.test(id || '')) {
      throw Error('Use an official https://open.spotify.com/artist/… profile link.');
    }
    return {id, url:'https://open.spotify.com/artist/'+id};
  }
  if (platform === 'apple') {
    const i = pieces.indexOf('artist');
    const last = pieces[pieces.length-1] || '';
    const id = last.startsWith('id') ? last.slice(2) : last;
    if (!['music.apple.com','itunes.apple.com'].includes(url.hostname) || i < 0 || !/^[0-9]{4,}$/.test(id)) {
      throw Error('Use an official https://music.apple.com/…/artist/… profile link.');
    }
    return {id, url:url.origin+url.pathname};
  }
  throw Error('Unknown platform.');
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
        search_spellings: previousArtist?.search_spellings || artist.search_spellings || '',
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
          const candidates = await appleCandidates({ ...artist, search_spellings: watch.search_spellings });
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
          search_spellings: current.search_spellings || discovery.search_spellings || artist.search_spellings || '',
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

async function resolveAppleMusicArtist(input) {
  const text = String(input || '').trim();
  const numericID = /^\d{4,}$/.test(text) ? text : officialArtistProfile('apple', text).id;
  // Official public Apple lookup: verify that this is a real music artist ID
  // instead of accepting arbitrary numbers as confirmed artist identities.
  for (const country of ['KE','US']) {
    const query = new URLSearchParams({id: numericID, country});
    const response = await fetch('https://itunes.apple.com/lookup?' + query, {cache:'no-store'});
    if (!response.ok) continue;
    const data = await response.json();
    const artist = (data.results || []).find(result =>
      String(result.artistId || result.collectionArtistId || '') === numericID &&
      (result.wrapperType === 'artist' || result.artistType === 'Artist' || result.artistName));
    if (artist) {
      const profileURL = String(artist.artistLinkUrl || artist.artistViewUrl || '');
      const officialURL = profileURL && /^https:\/\//.test(profileURL) ? profileURL : '';
      return {id:numericID, name:String(artist.artistName || ''), url:officialURL};
    }
  }
  throw Error('No matching artist returned for this Apple Music ID. Check the ID or paste an official Apple Music artist link.');
}
function artistMatchMarkup(watch, platform) {
  const candidates = Array.isArray(watch[platform + '_candidates']) ? watch[platform + '_candidates'] : [];
  if (!candidates.length) {
    return '<span class="muted">ID not identified yet. '+(platform==='spotify'
      ? 'Spotify API credentials are required for automatic Spotify discovery.'
      : 'Use Discover Artists to search Apple Music.')+'</span>';
  }
  return candidates.map(candidate =>
    '<div class="livy-radar-candidate"><strong>'+esc(candidate.name||'Artist')+'</strong>' +
    '<div><small>Candidate ID: <code>'+esc(candidate.id)+'</code> · matching score '+Math.round((Number(candidate.score)||0)*100)+'%</small></div>' +
    '<div><small>'+(candidate.exact_spelling?'Exact spelling':'Spelling differs') +
    ' · '+(candidate.catalogue_evidence?'catalogue track/release match':'no matching catalogue tracks verified')+'</small></div>' +
    profileLink(candidate.url) +
    '<button data-confirm-platform="'+platform+'" data-watch-id="'+esc(watch.catalogue_id)+'" data-candidate-id="'+esc(candidate.id)+'">Confirm this artist</button></div>'
  ).join('');
}
function platformIdentity(watch, platform) {
  const id = watch[platform];
  const label = platform === 'apple' ? 'Apple Music' : 'Spotify';
  const profile = id
    ? '<div class="livy-radar-identity"><strong>'+label+' ID: <code>'+esc(id)+'</code></strong>'+
      (profileLink(watch[platform+'_url']))+
      '<small>Saved profile'+(watch[platform+'_source']==='manually_confirmed'?' · manually confirmed':'')+'</small></div>'
    : artistMatchMarkup(watch, platform);
  return '<div>'+profile+
    '<details><summary>'+(id?'Correct saved profile':(platform==='apple'?'Enter Apple Music artist ID':'Optional: Spotify profile'))+'</summary>'+
    '<label class="livy-radar-input">'+(platform==='apple'?'Apple Music artist ID or official artist link':'Optional Spotify artist link')+
    '<input data-profile-url="'+platform+'" data-watch-id="'+esc(watch.catalogue_id)+'" type="text" inputmode="'+(platform==='apple'?'text':'url')+'" placeholder="'+
    (platform==='spotify'?'https://open.spotify.com/artist/...':'Numeric Apple ID, or https://music.apple.com/...')+
    '" autocomplete="off"></label>'+
    '<button data-save-profile="'+platform+'" data-watch-id="'+esc(watch.catalogue_id)+'">'+(platform==='apple'?'Verify Apple ID and save':'Save optional Spotify ID')+'</button>'+
    '</details></div>';
}
function searchSpellingControls(watch) {
  const variants = Array.isArray(watch.search_spellings)
    ? watch.search_spellings.join(', ') : String(watch.search_spellings || '');
  return '<details><summary>Search spellings</summary>'+
    '<label class="livy-radar-input">Alternative spellings or stage names (comma-separated)'+
    '<input data-search-spellings="'+esc(watch.catalogue_id)+'" value="'+esc(variants)+
    '" maxlength="250" placeholder="e.g. Tiki Ziki, Tiki ziki"></label>'+
    '<button data-save-spellings="'+esc(watch.catalogue_id)+'">Save search spellings</button>'+
    '<small>Exact spellings are tried first; ambiguous identities must be confirmed.</small></details>';
}
async function saveSearchSpellings(button) {
  const id = String(button.dataset.saveSpellings);
  const field = [...$('view').querySelectorAll('[data-search-spellings]')]
    .find(input => input.dataset.searchSpellings === id);
  if (!field) throw Error('Artist spelling field is not available.');
  const variants = field.value.trim().slice(0,250);
  radarCache = await saveRadar(current => ({
    watchlist: (current.watchlist||[]).map(watch => String(watch.catalogue_id) === id
      ? { ...watch, search_spellings: variants, apple_candidates:[], spotify_candidates:[] }
      : watch)
  }));
  discoveryError = 'Spelling saved. Select Discover catalogue artists to look up new profile candidates.';
  renderRadar($('view'));
}
async function saveOfficialArtistLink(button) {
  const platform = button.dataset.saveProfile;
  const id = String(button.dataset.watchId);
  const field = [...$('view').querySelectorAll('[data-profile-url]')].find(
    input => input.dataset.profileUrl === platform && input.dataset.watchId === id);
  if (!field) throw Error('Official artist profile URL is missing.');
  const parsed = platform === 'apple'
    ? await resolveAppleMusicArtist(field.value)
    : officialArtistProfile(platform, field.value);
  const currentArtist = (radarCache.watchlist||[]).find(x=>String(x.catalogue_id)===id);
  if (!currentArtist) throw Error('Artist was not found. Reopen Release Radar.');
  const shownName = parsed.name ? ' (' + parsed.name + ')' : '';
  if (!confirm('Is '+currentArtist.name+' the same artist as this '+(platform==='apple'?'Apple Music':'Spotify')+' profile'+shownName+'? Save ID '+parsed.id+' for monitoring?')) return;
  radarCache = await saveRadar(current => ({
    watchlist: (current.watchlist||[]).map(watch => String(watch.catalogue_id)===id
      ? {...watch, [platform]:parsed.id, [platform+'_url']:parsed.url,
        [platform+'_source']:'manually_confirmed', [platform+'_candidates']:[]}
      : watch)
  }));
  renderRadar($('view'));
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


/* On-demand Apple Music discography viewer. Nothing is written to Supabase. */
const discographyCache = new Map();
const discographyTrackCache = new Map();
function radarSavedReleases(watch) {
  const name = normalized(watch.name);
  const aliases = new Set(artistSpellings(watch).map(normalized));
  aliases.add(name);
  return (radarCache.releases || []).filter(item =>
    String(item.catalogue_id || item.artistId || '') === String(watch.catalogue_id) ||
    aliases.has(normalized(item.artist))
  ).sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')));
}
function safeAppleArtwork(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'https:' ||
      !(parsed.hostname === 'mzstatic.com' || parsed.hostname.endsWith('.mzstatic.com')))
      return '';
    return parsed.href;
  } catch { return ''; }
}
function appleAlbumDisplay(record, artistID) {
  const title = String(record.collectionName || '').trim();
  const id = String(record.collectionId || '');
  if (!title || !/^\d+$/.test(id) || String(record.artistId || '') !== String(artistID)) return '';
  return {
    id, title,
    date: String(record.releaseDate || '').slice(0,10),
    kind: String(record.collectionType || 'Release'),
    tracks: Number(record.trackCount) || 0,
    artwork: safeAppleArtwork(record.artworkUrl100),
    url: record.collectionViewUrl || '',
    storefront: record.storefront || 'KE',
  };
}
async function appleLookup(query) {
  const params = new URLSearchParams(query);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const response = await fetch('https://itunes.apple.com/lookup?' + params, {
      cache: 'no-store', signal: controller.signal
    });
    if (!response.ok) throw Error('Apple Music returned HTTP ' + response.status);
    const json = await response.json();
    return Array.isArray(json.results) ? json.results : [];
  } finally { clearTimeout(timeout); }
}
async function loadArtistDiscography(watch) {
  const id = String(watch.apple || '');
  if (!/^\d{4,}$/.test(id)) return {items: [], failures: ['Apple Music artist ID is not confirmed.']};
  if (discographyCache.has(id)) return discographyCache.get(id);
  const all = new Map();
  const failures = [];
  for (const country of ['KE', 'US']) {
    try {
      const rows = await appleLookup({id, entity:'album', country, limit:200});
      for (const record of rows) {
        const album = appleAlbumDisplay({...record,storefront:country}, id);
        if (album && !all.has(album.id)) all.set(album.id, album);
      }
    } catch (error) {
      failures.push(country + ' catalogue: ' + error.message);
    }
  }
  const result = {
    items:[...all.values()].sort((a,b)=>b.date.localeCompare(a.date)),
    failures,
    limited: all.size >= 200
  };
  if (failures.length < 2) discographyCache.set(id, result);
  return result;
}
function discographyDetectedMarkup(watch) {
  const releases = radarSavedReleases(watch);
  return releases.length
    ? '<details class="radar-detected-history"><summary>Previously detected in LIVY · '+
      releases.length+' release'+(releases.length===1?'':'s')+'</summary>'+
      '<div class="radar-discography-list">'+releases.map(r =>
        '<div class="radar-release-row"><div class="radar-release-text"><strong>'+esc(r.title)+'</strong>'+
        '<small>'+esc(r.date||'Date unknown')+' · '+esc(r.kind||'Release')+' · '+
        esc((r.sources || [r.source]).filter(Boolean).join(', '))+'</small></div>'+
        releaseLink(r.url)+'</div>'
      ).join('')+'</div></details>'
    : '';
}
function appleAlbumCard(album) {
  const image=album.artwork
    ? '<img src="'+esc(album.artwork)+'" alt="" width="54" height="54" loading="lazy">'
    : '<span class="radar-art-placeholder" aria-hidden="true">♫</span>';
  const link=profileLink(album.url);
  return '<details class="radar-release-row" data-tracklist="'+esc(album.id)+'" data-storefront="'+esc(album.storefront)+'">'+
    '<summary class="radar-release-toggle">'+image+
    '<span class="radar-release-text"><strong>'+esc(album.title)+'</strong>'+
    '<small>'+esc(album.date||'Date unknown')+' · '+esc(album.kind||'Release')+
    (album.tracks?' · '+album.tracks+' tracks':'')+'</small></span>'+
    '<span class="radar-chevron" aria-hidden="true">⌄</span></summary>'+
    '<div class="radar-track-details"><div class="radar-track-results" data-track-results="'+esc(album.id)+'">Expand to view tracks</div>'+
    '<div class="radar-asset-tools"><button type="button" data-media-cover data-media-album="'+esc(album.title)+'" data-media-artwork="'+esc(album.artwork||'')+'">Export authorised 3000 × 3000 cover</button>'+link+'</div></div></details>';
}
function bindDiscographyTrackToggles(container) {
  if(!container.dataset.mediaBound){container.dataset.mediaBound='true';container.addEventListener('click',event=>{
    const trigger=event.target.closest('[data-media-track],[data-media-cover]');
    if(!trigger||!container.contains(trigger))return;
    const media=window.LivyMediaAssets;
    if(!media){alert('Media Desk is unavailable. Reload LIVY and try again.');return;}
    if(trigger.hasAttribute('data-media-track')){
      media.open({
        title:trigger.dataset.mediaTitle,
        artist:trigger.dataset.mediaArtist,
        album:trigger.dataset.mediaAlbum,
        trackId:trigger.dataset.mediaTrack,
        source:'Apple Music catalogue metadata'
      });
    }else{
      const artistCard=trigger.closest('.radar-artist-card');
      media.open({
        album:trigger.dataset.mediaAlbum,
        artist:artistCard?.querySelector('.radar-artist-title strong')?.textContent||'Artist',
        artwork:trigger.dataset.mediaArtwork||'',
        source:'Apple Music catalogue metadata'
      });
    }
  });}
  container.querySelectorAll('details[data-tracklist]').forEach(details => {
    details.addEventListener('toggle', async () => {
      if (!details.open) return;
      const id=details.dataset.tracklist;
      const spot=details.querySelector('[data-track-results]');
      if (!spot) return;
      if (discographyTrackCache.has(id)) {spot.innerHTML=discographyTrackCache.get(id);return;}
      spot.textContent='Loading track list…';
      try {
        const rows=await appleLookup({id,entity:'song',country:details.dataset.storefront||'KE',limit:200});
        const tracks=rows.filter(r=>r.wrapperType==='track'&&String(r.collectionId)===id&&r.trackName)
          .sort((a,b)=>(Number(a.discNumber||1)-Number(b.discNumber||1))||
             (Number(a.trackNumber||0)-Number(b.trackNumber||0)));
        const markup=tracks.length
          ? '<ol class="radar-track-list">'+tracks.map(track=>
            '<li><div class="radar-track-asset"><span>'+esc(track.trackName)+'</span>'+
            '<button type="button" data-media-track="'+esc(track.trackId||'')+
            '" data-media-title="'+esc(track.trackName)+
            '" data-media-artist="'+esc(track.artistName||'Artist')+
            '" data-media-album="'+esc(track.collectionName||'Release')+
            '">Get authorised audio</button>'+
            profileLink(track.trackViewUrl)+
            '</div></li>').join('')+'</ol>'
          : '<p class="muted">Track list is unavailable in this storefront.</p>';
        discographyTrackCache.set(id,markup);
        if(details.open)spot.innerHTML=markup;
      } catch(error) {
        if(details.open)spot.textContent='Unable to load tracks: '+error.message;
      }
    });
  });
}
const RECENT_RELEASE_START='2026-12-16';
function recentArtistReleases(watch,albums,todayISO){
 const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||''))&&d>=RECENT_RELEASE_START&&d<=todayISO;
 const apples=albums.filter(a=>valid(a.date));
 const appleIDs=new Set(apples.map(a=>String(a.id)));
 const saved=radarSavedReleases(watch).filter(x=>valid(x.date)&&!(String(x.source||'')==='Apple Music'&&appleIDs.has(String(x.platform_id))));
 return {apples,saved};
}
function nairobiDate(){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');}
function recentMarkup(watch,albums){
 const {apples,saved}=recentArtistReleases(watch,albums,nairobiDate());
 return '<section class="panel radar-recent"><div class="tools"><h3>Recent releases</h3><button type="button" data-radar-recent-refresh>Check for new music</button></div><p class="muted">Released from 16 Dec 2026 · newest first. Apple Music and available saved platform detections.</p><p data-radar-recent-status role="status" aria-live="polite"></p>'+
 (apples.length?'<h4>Apple Music · '+apples.length+'</h4><div class="radar-discography-list">'+apples.map(a=>appleAlbumCard({...a,kind:window.LivyCatalogueBrowser?.releaseCategory(a.title,a.tracks,watch.name,a.kind)||a.kind})).join('')+'</div>':'')+
 (saved.length?'<h4>Other platform detections · '+saved.length+'</h4>'+saved.map(x=>'<div class="radar-release-row"><div class="radar-release-text"><strong>'+esc(x.title)+'</strong><small>'+esc(x.date)+' · '+esc(x.kind||'Release')+' · '+esc((x.sources||[x.source]).filter(Boolean).join(', '))+'</small>'+(x.songs?.length?'<p>'+x.songs.map(esc).join(' · ')+'</p>':'')+'</div>'+releaseLink(x.url)+'</div>').join(''):'')+
 (!apples.length&&!saved.length?'<p>No new releases found in the available sources since 16 Dec 2026.</p>':'')+'</section>';
}
async function displayArtistDiscography(details, watch, force=false) {
  const target=details.querySelector('[data-artist-discography-content]');
  if (!target || (!force&&target.dataset.loaded === 'true') || target.dataset.loading==='true') return;
  target.dataset.loading='true';
  target.textContent='Loading Apple Music catalogue…';
  if (!watch.apple) {
    if(force){try{radarCache=await loadRadar();}catch{}}
    target.innerHTML=recentMarkup(watch,[])+'<p class="muted">Confirm the Apple Music artist ID above to browse that artist’s catalogue.</p>'+
      discographyDetectedMarkup(watch);
    target.dataset.loaded='true';target.dataset.loading='false';
    target.querySelector('[data-radar-recent-refresh]').onclick=()=>{target.dataset.loaded='false';void displayArtistDiscography(details,watch,true);};
    return;
  }
  let result;try{if(force){discographyCache.delete(String(watch.apple));try{radarCache=await loadRadar();}catch{}}result=await loadArtistDiscography(watch);}finally{target.dataset.loading='false';}
  if (!details.open||!target.isConnected) return;
  const note=result.limited
    ? '<p class="muted">Apple Music results are limited; additional catalogue releases may exist.</p>':'';
  const errors=result.failures.length
    ? '<p class="muted">'+esc(result.failures.join(' · '))+'</p>':'';
  const recent=recentArtistReleases(watch,result.items,nairobiDate());
  target.innerHTML=recentMarkup(watch,result.items)+'<h4>Apple Music discography · '+result.items.length+' available releases</h4>'+
    '<p class="muted">From Apple’s available KE and US catalogues (up to 200 results per storefront). Tap a release to view its tracks, open the authorised-audio workspace, or prepare a rights-cleared 3000 × 3000 cover. Apple Music does not supply full downloadable audio masters. This is not guaranteed to be a complete worldwide discography.</p>'+
    (result.items.length
      ? '<div class="radar-discography-list">'+result.items.filter(a=>!recent.apples.some(x=>x.id===a.id)).map(appleAlbumCard).join('')+'</div>'
      : '<p class="muted">No albums or singles were returned for this artist ID.</p>')+
    note+errors+discographyDetectedMarkup(watch);
  target.dataset.loaded='true';
  bindDiscographyTrackToggles(target);
  target.querySelector('[data-radar-recent-refresh]').onclick=()=>{target.dataset.loaded='false';void displayArtistDiscography(details,watch,true).catch(e=>{if(target.isConnected)target.textContent='Refresh failed: '+e.message;});};
  if(recent.apples.length&&window.LivyUploadQueue?.addRecent){const status=target.querySelector('[data-radar-recent-status]');try{await window.LivyUploadQueue.addRecent(watch,recent.apples);if(status.isConnected)status.textContent='New Apple Music discoveries checked against your upload queue.';}catch(e){if(status.isConnected)status.textContent='Not saved: '+e.message;}}
}
function radarArtistCard(watch) {
  const history=radarSavedReleases(watch);
  const appleReady=Boolean(watch.apple);
  return '<details class="radar-artist-card" data-artist-card="'+esc(watch.catalogue_id)+'">'+
    '<summary class="radar-artist-summary">'+
      '<span class="radar-artist-avatar" aria-hidden="true">♫</span>'+
      '<span class="radar-artist-title"><strong>'+esc(watch.name)+'</strong>'+
        '<small>'+(appleReady?'Apple Music ID · '+esc(watch.apple):'Apple Music ID pending')+
        ' · '+history.filter(x=>String(x.date||'')>=RECENT_RELEASE_START&&String(x.date||'')<=nairobiDate()).length+' recent detections</small></span>'+
      '<span class="radar-chevron" aria-hidden="true">⌄</span>'+
    '</summary>'+
    '<div class="radar-artist-body">'+
      '<div class="radar-identity-grid">'+
        '<section class="radar-identity-section"><h4>Apple Music</h4>'+platformIdentity(watch,'apple')+'</section>'+
        '<section class="radar-identity-section"><h4>Additional search spellings</h4>'+searchSpellingControls(watch)+
          '<details><summary>YouTube channel (optional)</summary><p class="muted">Confirm the artist’s official channel ID to monitor new videos. Videos require music-release review.</p><input type="text" data-youtube-channel value="'+esc(watch.youtube_channel_id||'')+'" placeholder="UC…"><button type="button" data-save-youtube>Save confirmed channel</button></details>'+
          '<details><summary>Spotify (optional)</summary>'+platformIdentity(watch,'spotify')+'</details>'+
        '</section>'+
      '</div>'+
      '<div class="radar-discography" data-artist-discography-content="'+esc(watch.catalogue_id)+'">Tap to view discography</div>'+
    '</div></details>';
}

async function renderRadar(view) {
  const currentPage = page;
  if(currentPage==='analytics'&&window.LivyIntelligence){window.LivyIntelligence.draw();return;}
  view.innerHTML = '<h2>Release Radar</h2><p>Loading private records…</p>';
  try {
    const radar = await loadRadar();
    if (page !== currentPage) return;
    radar.watchlist = Array.isArray(radar.watchlist) ? radar.watchlist : [];
    radar.releases = Array.isArray(radar.releases) ? radar.releases : [];
    radar.scan_errors = Array.isArray(radar.scan_errors) ? radar.scan_errors : [];
    radarCache = radar;
    if (currentPage === 'analytics' && window.LivyIntelligence) { window.LivyIntelligence.draw(); return; }
    if (currentPage === 'analytics') {
      view.innerHTML = `<h2>Music Intelligence</h2><div class="panel"><h3>Verified streaming totals: unavailable</h3>` +
        `<p>Public Apple Music and Spotify discovery data do not provide combined stream counts. No estimated streams are displayed.</p>` +
        `<p>Detected platform releases: ${radar.releases.length}</p></div>`;
      return;
    }
    const artistCards=radar.watchlist.map(radarArtistCard).join('');
    const releases = [...radar.releases].sort((a, b) => String(b.date).localeCompare(String(a.date))).map(release =>
      `<div class="panel"><strong>${esc(release.artist)} — ${esc(release.title)}</strong>` +
      `<p>${esc(release.kind || 'Release')} · ${esc(release.date)} · ${esc((release.sources || [release.source]).filter(Boolean).join(', '))}</p>` +
      `<p>${(release.songs || []).map(esc).join(' · ')}</p>${releaseLink(release.url)}` +
      `<label>Review status<select data-release-status="${esc(release.id)}">${['Baseline', 'In catalogue', 'Awaiting review', 'Listened to', 'Permission pending', 'Ready for upload', 'Uploaded to WMA'].map(status => `<option ${status === release.status ? 'selected' : ''}>${status}</option>`).join('')}</select></label></div>`
    ).join('');
    view.innerHTML = `<h2>Release Radar</h2>${navigator.onLine===false?'<p>Offline · saved monitoring snapshot. Changes to Radar settings require internet.</p>':''}<p>Last successful scan: ${esc(radar.checked_at || 'Not yet run')}</p>` +
      `<div class="panel"><div class="tools"><h3>Monitored artists · ${radar.watchlist.length}</h3>` +
      `<button class="primary" id="discoverArtists">Discover catalogue artists</button>` +
      `<a href="https://github.com/Nildaproduction/wma-operations-hub/actions/workflows/radar.yml" target="_blank" rel="noopener noreferrer">Manual test email (GitHub Actions)</a></div>` +
      `<p class="muted">Apple Music only is enough to monitor an artist. Spotify ID is optional and does not affect Apple Music scanning. Find the artist using catalogue spellings or enter their Apple Music numeric artist ID for verification. An Apple Music ID is not a Spotify ID.</p>` +
      `<p id="discoveryError" role="status">${esc(discoveryError)}</p><p class="muted">Tap an artist card to expand their music catalogue; tap again to collapse it.</p><div class="radar-artist-list">${artistCards || '<p class="muted">Add artists to the catalogue, then select Discover catalogue artists.</p>'}</div></div>` +
      `<div class="panel"><h3>Platform connection errors</h3>${(radar.scan_errors || []).map(error => `<p>${esc(error)}</p>`).join('') || '<p class="muted">No reported platform errors.</p>'}</div>` +
      `<div><h3>Stored release history · ${radar.releases.length}</h3>${releases || '<p class="muted">No releases detected yet.</p>'}</div>`;
    $('discoverArtists').onclick = event => discoverArtists(event.currentTarget);
    view.querySelectorAll('[data-artist-card]').forEach(details => {
      details.addEventListener('toggle', () => {
        if (!details.open) return;
        const watch=radar.watchlist.find(item=>String(item.catalogue_id)===String(details.dataset.artistCard));
        if (watch) displayArtistDiscography(details,watch).catch(error => {
          const area=details.querySelector('[data-artist-discography-content]');
          if (area && details.open) area.textContent='Discography unavailable: '+error.message;
        });
      });
    });
    view.querySelectorAll('[data-save-youtube]').forEach(button=>{
      button.onclick=async()=>{
        const card=button.closest('[data-artist-card]'),input=card.querySelector('[data-youtube-channel]');
        let value=input.value.trim();
        try{const url=new URL(value);if(['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)&&url.pathname.startsWith('/channel/'))value=url.pathname.split('/')[2]||'';}catch{}
        if(value&&!/^UC[A-Za-z0-9_-]{22}$/.test(value)){alert('Enter an official YouTube channel ID or /channel/ URL.');return;}
        if(value&&!confirm('Confirm that this is the artist’s official YouTube channel?'))return;
        try{await saveRadar(current=>({watchlist:current.watchlist.map(x=>String(x.catalogue_id)===card.dataset.artistCard?{...x,youtube_channel_id:value}:x)}));renderRadar(view);}catch(e){alert(e.message);}
      };
    });
    view.querySelectorAll('[data-confirm-platform]').forEach(button => {
      button.onclick = async () => {
        try { await confirmCandidate(button); } catch (error) { alert(error.message); }
      };
    });
    view.querySelectorAll('[data-save-spellings]').forEach(button => {
      button.onclick = async () => {
        try { await saveSearchSpellings(button); } catch (error) { alert(error.message); }
      };
    });
    view.querySelectorAll('[data-save-profile]').forEach(button => {
      button.onclick = async () => {
        try { await saveOfficialArtistLink(button); } catch (error) { alert(error.message); }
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
