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
/* On-demand Apple Music back-catalogue. These requests do not modify Supabase. */
const expandedRadarArtists = new Set();
const artistDiscographyCache = new Map();
const artistDiscographyPending = new Map();
const discographyTrackCache = new Map();
const discographyTrackPending = new Map();
function appleArtwork(url) {
  try {
    const parsed = new URL(String(url || ''));
    return parsed.protocol === 'https:' && (parsed.hostname === 'mzstatic.com' || parsed.hostname.endsWith('.mzstatic.com'))
      ? parsed.href : '';
  } catch { return ''; }
}
function discographyReleaseKind(item) {
  const count = Number(item.trackCount) || 0;
  if (count === 1) return 'Single';
  if (count >= 2 && count <= 6) return 'EP';
  return String(item.collectionType || 'Album');
}
async function itunesLookup(params) {
  const url = 'https://itunes.apple.com/lookup?' + new URLSearchParams(params);
  const response = await fetch(url, {cache:'no-store'});
  if (!response.ok) throw Error('Apple Music lookup returned HTTP '+response.status);
  return (await response.json()).results || [];
}
async function fetchArtistDiscography(appleID) {
  const id = String(appleID || '');
  if (!/^\d{4,}$/.test(id)) throw Error('Confirm a valid Apple Music artist ID to load their catalogue.');
  if (artistDiscographyCache.has(id)) return artistDiscographyCache.get(id);
  if (artistDiscographyPending.has(id)) return artistDiscographyPending.get(id);
  const pending = (async()=>{
    const countries=['KE','US'];
    const results=await Promise.allSettled(countries.map(country=>
      itunesLookup({id,entity:'album',limit:'200',country})
    ));
    const good=results.filter(result=>result.status==='fulfilled');
    if (!good.length) throw Error('Apple Music catalogue could not be retrieved. Check your connection and try reopening this artist.');
    const byID=new Map();
    let reachedLimit=false;
    for (const result of good) {
      const entries=result.value||[];
      if (entries.length >= 200) reachedLimit=true;
      for (const item of entries) {
        const collectionID=String(item.collectionId || '');
        if (item.wrapperType!=='collection' || !/^\d+$/.test(collectionID)) continue;
        // The Apple artist ID establishes identity; never include albums from
        // merely similar names or other catalogue artists.
        if (String(item.artistId || '')!==id) continue;
        if (!byID.has(collectionID)) byID.set(collectionID,{
          id:collectionID, title:String(item.collectionName || 'Untitled release'),
          date:String(item.releaseDate || '').slice(0,10),
          type:discographyReleaseKind(item),
          tracks:Number(item.trackCount)||0, cover:appleArtwork(item.artworkUrl100),
          url:String(item.collectionViewUrl || ''),
        });
      }
    }
    const releases=[...byID.values()].sort((a,b)=>b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
    const value={releases,partial:reachedLimit||good.length<countries.length};
    artistDiscographyCache.set(id,value);
    return value;
  })();
  artistDiscographyPending.set(id,pending);
  try{return await pending}finally{artistDiscographyPending.delete(id)}
}
async function fetchDiscographyTracks(releaseID) {
  const id=String(releaseID || '');
  if (!/^\d+$/.test(id)) throw Error('This release does not have a valid Apple Music identifier.');
  if (discographyTrackCache.has(id)) return discographyTrackCache.get(id);
  if (discographyTrackPending.has(id)) return discographyTrackPending.get(id);
  const pending=(async()=>{
    let lastFailure=null;
    for (const country of ['KE','US']) {
      try {
        const entries=await itunesLookup({id,entity:'song',limit:'200',country});
        const tracks=entries.filter(item=>item.wrapperType==='track' &&
          String(item.collectionId || '')===id && item.trackName);
        if (tracks.length) {
          const names=tracks.sort((a,b)=>(Number(a.discNumber)||1)-(Number(b.discNumber)||1) ||
            (Number(a.trackNumber)||0)-(Number(b.trackNumber)||0)).map(track=>String(track.trackName));
          discographyTrackCache.set(id,names);
          return names;
        }
      } catch (error) {lastFailure=error}
    }
    if (lastFailure) throw lastFailure;
    discographyTrackCache.set(id,[]);
    return [];
  })();
  discographyTrackPending.set(id,pending);
  try{return await pending}finally{discographyTrackPending.delete(id)}
}
function discographyReleaseMarkup(item) {
  const cover=item.cover?'<img class="livy-release-cover" src="'+esc(item.cover)+'" alt="" loading="lazy">':
    '<span class="livy-release-cover livy-release-cover-fallback" aria-hidden="true">♫</span>';
  return '<details class="livy-radar-release" data-discography-release="'+esc(item.id)+'">'+
    '<summary>'+cover+'<span class="livy-release-summary-text"><strong>'+esc(item.title)+
    '</strong><small>'+esc(item.type)+' · '+esc(item.date||'Date unavailable')+
    (item.tracks?' · '+item.tracks+' tracks':'')+'</small></span>'+
    '<span class="livy-radar-chevron" aria-hidden="true">⌄</span></summary>'+
    '<div class="livy-release-tracks"><p class="livy-discography-note">Loading track list when expanded.</p></div>'+
    '<div class="livy-release-link">'+releaseLink(item.url)+'</div></details>';
}
function attachDiscographyTrackListeners(scope) {
  scope.querySelectorAll('[data-discography-release]').forEach(details=>{
    details.addEventListener('toggle',async()=>{
      if (!details.open) return;
      const container=details.querySelector('.livy-release-tracks');
      if (!container || details.dataset.loaded==='true') return;
      details.dataset.loaded='true';
      container.textContent='Loading track list…';
      try {
        const tracks=await fetchDiscographyTracks(details.dataset.discographyRelease);
        if (!details.isConnected) return;
        container.innerHTML=tracks.length?
          '<ol>'+tracks.map(track=>'<li>'+esc(track)+'</li>').join('')+'</ol>':
          '<p class="livy-discography-note">No individual track titles are available in the Apple Music lookup.</p>';
      } catch(error) {
        if (!details.isConnected) return;
        details.dataset.loaded='false';
        container.innerHTML='<p class="livy-discography-note">'+esc(error.message)+'</p>';
      }
    });
  });
}
async function openArtistDiscography(details,watch) {
  const container=details.querySelector('[data-artist-discography]');
  if (!container) return;
  if (!watch.apple) {
    container.innerHTML='<p class="livy-discography-note">Apple Music ID not confirmed. Confirm the correct official artist profile above to browse their released music.</p>';
    return;
  }
  container.innerHTML='<p class="livy-discography-note">Loading Apple Music releases…</p>';
  try {
    const result=await fetchArtistDiscography(watch.apple);
    if (!details.isConnected || !details.open) return;
    container.innerHTML='<h4>Previous Apple Music releases · '+result.releases.length+'</h4>'+
      '<p class="livy-discography-note">Select a release to see its songs. Results are based on Apple Music availability, not a guaranteed complete worldwide discography.'+
      (result.partial?' At least one storefront returned partial or limited results.':'')+'</p>'+
      (result.releases.length?
       '<div class="livy-discography-list">'+result.releases.map(discographyReleaseMarkup).join('')+'</div>':
       '<p class="livy-discography-note">No earlier Apple Music collections were returned for this artist ID in the searched storefronts.</p>');
    attachDiscographyTrackListeners(container);
  } catch(error) {
    if (!details.isConnected || !details.open) return;
    container.innerHTML='<p class="livy-discography-note">'+esc(error.message)+'</p>';
  }
}
function artistAccordion(watch) {
  const id=String(watch.catalogue_id || '');
  const ready=Boolean(watch.apple);
  return '<details class="livy-radar-artist" data-artist-accordion="'+esc(id)+'"'+
    (expandedRadarArtists.has(id)?' open':'')+'>'+
    '<summary class="livy-radar-summary"><span class="livy-radar-name"><strong>'+esc(watch.name)+'</strong>'+
    '<small>'+(ready?'Apple Music ID '+esc(watch.apple)+' · Tap to browse releases':
      'Apple Music ID pending · Tap to identify artist')+'</small></span>'+
    '<span class="livy-radar-chevron" aria-hidden="true">⌄</span></summary>'+
    '<div class="livy-radar-body"><section><h4>Artist identity</h4>'+platformIdentity(watch,'apple')+
    '<details><summary>Spotify (optional)</summary>'+platformIdentity(watch,'spotify')+'</details>'+
    searchSpellingControls(watch)+'</section>'+
    '<section data-artist-discography="'+esc(id)+'"><p class="livy-discography-note">'+
    'Open this artist to load their Apple Music release history.</p></section></div></details>';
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
    const watchCards = radar.watchlist.map(artistAccordion).join('');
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
      `<p class="muted">Apple Music only is enough to monitor an artist. Spotify ID is optional and does not affect Apple Music scanning. Find the artist using catalogue spellings or enter their Apple Music numeric artist ID for verification. An Apple Music ID is not a Spotify ID.</p>` +
      `<p id="discoveryError" role="status">${esc(discoveryError)}</p><p class="livy-discography-note">Tap an artist to expand their discography. Tap again to minimise. Albums, EPs and singles are loaded from Apple Music when you open the artist.</p><div class="livy-radar-grid">${watchCards || `<p class="muted">${db.artists.length ? 'No monitoring entries yet. Select Discover catalogue artists.' : 'Add artists to the catalogue to start monitoring.'}</p>`}</div></div>` +
      `<div class="panel"><h3>Platform connection errors</h3>${(radar.scan_errors || []).map(error => `<p>${esc(error)}</p>`).join('') || '<p class="muted">No reported platform errors.</p>'}</div>` +
      `<div><h3>Latest releases · ${radar.releases.length}</h3>${releases || '<p class="muted">No releases detected yet.</p>'}</div>`;
    $('discoverArtists').onclick = event => discoverArtists(event.currentTarget);
    view.querySelectorAll('[data-artist-accordion]').forEach(details => {
      const id=String(details.dataset.artistAccordion);
      const watch=radar.watchlist.find(item=>String(item.catalogue_id)===id);
      if (!watch) return;
      details.addEventListener('toggle',event=>{
        if (event.target !== details) return;
        if (details.open) {
          expandedRadarArtists.add(id);
          openArtistDiscography(details,watch);
        } else {
          expandedRadarArtists.delete(id);
        }
      });
      if (details.open) openArtistDiscography(details,watch);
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
