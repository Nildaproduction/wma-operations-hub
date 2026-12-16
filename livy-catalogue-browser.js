/* Artist A–Z navigation and source links for the existing catalogue. */
(() => {
'use strict';
const E=esc, collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
const state={artists:{letter:'All',query:'',role:'all'},releases:{letter:'All',query:'',artist:'all',type:'all'},artistType:'all',lastArtist:'',expanded:new Set()};
function initial(name){const first=String(name||'').trim().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').charAt(0).toUpperCase();return /^[A-Z]$/.test(first)?first:'#';}
function spotifyURL(raw,type){try{let text=String(raw||'').trim();if(/^spotify:(album|track):[A-Za-z0-9]{22}$/.test(text))text='https://open.spotify.com/'+text.split(':').slice(1).join('/');const u=new URL(text);if(u.protocol!=='https:'||u.hostname!=='open.spotify.com')return '';const path=u.pathname.replace(/^\/intl-[a-z-]+\//i,'/').replace(/^\/embed\//,'/');const m=path.match(/^\/(album|track)\/([A-Za-z0-9]{22})\/?$/);if(!m||(type!=='single'&&m[1]!=='album'))return '';return 'https://open.spotify.com/'+m[1]+'/'+m[2];}catch{return '';}}
function sourceURL(raw){try{const u=new URL(raw);return u.protocol==='https:'&&['music.apple.com','itunes.apple.com','open.spotify.com','www.deezer.com','deezer.com','album.link','song.link'].includes(u.hostname)?u.href:'';}catch{return '';}}
function sourceName(url){try{const h=new URL(url).hostname;return h.includes('apple')?'Apple Music':h.includes('spotify')?'Spotify':h.includes('deezer')?'Deezer':'Release link';}catch{return 'Release link';}}
function letterBar(active,artists){const counts=new Map();for(const a of artists)counts.set(initial(a.name),(counts.get(initial(a.name))||0)+1);return '<div class="catalogue-letters" role="group" aria-label="Filter artists by first letter">'+['All',...'ABCDEFGHIJKLMNOPQRSTUVWXYZ','#'].map(l=>'<button type="button" data-catalogue-letter="'+l+'" aria-pressed="'+(active===l)+'" class="'+(active===l?'primary':'')+'"'+(l!=='All'&&!counts.has(l)?' disabled':'')+'>'+l+(l==='All'?'':' <small>'+String(counts.get(l)||0)+'</small>')+'</button>').join('')+'</div>';}
function typeTabs(active,releases){return '<div class="tools" role="group" aria-label="Release categories">'+[['all','All releases'],['album','Albums'],['EP','EPs'],['single','Singles']].map(([value,label])=>'<button type="button" data-catalogue-type="'+value+'" aria-pressed="'+(active===value)+'" class="'+(active===value?'primary':'')+'">'+label+' · '+(value==='all'?releases.length:releases.filter(r=>r.type===value).length)+'</button>').join('')+'</div>';}
function artistsFor(s){const text=s.query.trim().toLocaleLowerCase();return db.artists.filter(a=>(s.letter==='All'||initial(a.name)===s.letter)&&(!s.role||s.role==='all'||(s.role==='main'?a.role!=='collaborator':a.role==='collaborator'))&&(!text||a.name.toLocaleLowerCase().includes(text))).sort((a,b)=>collator.compare(a.name,b.name));}
function counts(a){const releases=db.releases.filter(r=>r.artistId===a.id);return releases.length+' releases · '+releases.reduce((sum,r)=>sum+trackCount(r),0)+' tracks · '+releases.reduce((sum,r)=>sum+uploadedTracks(r),0)+' added to WMA';}
function releaseLinks(r){const source=sourceURL(r.sourceUrl),spotify=spotifyURL(r.spotifyUrl||'',r.type);const search='https://open.spotify.com/search/'+encodeURIComponent(artistName(r.artistId)+' '+r.title);return '<div class="catalogue-links">'+(source?'<a href="'+E(source)+'" target="_blank" rel="noopener">'+E(sourceName(source))+'</a><button data-copy-link="'+E(source)+'">Copy '+E(sourceName(source))+' link</button>':'<span class="muted">No source link saved</span>')+(spotify?' <a href="'+E(spotify)+'" target="_blank" rel="noopener">Spotify</a><button data-copy-link="'+E(spotify)+'">Copy Spotify link</button>':' <a href="'+E(search)+'" target="_blank" rel="noopener">Find on Spotify</a>')+'<button data-research-links="'+E(r.id)+'">Research release links</button><button data-match-spotify="'+E(r.id)+'">Match with Spotify</button><button data-edit-spotify="'+E(r.id)+'">'+(spotify?'Edit Spotify link':'Save Spotify link')+'</button></div>';}
function dateLabel(value,fallback='Not recorded'){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return fallback;const d=new Date(value+'T12:00:00Z');return Number.isNaN(d.getTime())?fallback:new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(d);}
function safeArt(raw){try{const u=new URL(raw);return u.protocol==='https:'&&(u.hostname==='mzstatic.com'||u.hostname.endsWith('.mzstatic.com')||u.hostname==='i.scdn.co')?u.href:''}catch{return '';}}
function artwork(r){return safeArt(r.artworkUrl||r.artwork||r.coverUrl||r.artworkUrl100||'');}
function artMarkup(r,small=false){const url=artwork(r);return '<span class="livy-cover'+(small?' livy-cover-sm':'')+'"'+(small?'':' data-cover-release="'+E(r.id)+'"')+'>'+(url?'<img loading="lazy" alt="" src="'+E(url)+'">':'<span aria-hidden="true">♫</span>')+'</span>';}
function appleID(r){if(/^\d+$/.test(String(r.appleCollectionId||'')))return String(r.appleCollectionId);try{const u=new URL(r.sourceUrl);if(['music.apple.com','itunes.apple.com'].includes(u.hostname)&&u.pathname.includes('/album/')){const id=u.pathname.split('/').pop().replace(/^id/,'');if(/^\d+$/.test(id))return id;}}catch{}return '';}
let verifiedProfiles=[];
function verifiedArtist(id){try{return (verifiedProfiles.length?verifiedProfiles:(radarCache.watchlist||[])).find(w=>String(w.catalogue_id)===String(id)&&/^\d+$/.test(String(w.apple||'')))}catch{return null}}
const portraits=new Map(),portraitPending=new Set();
function portraitMarkup(a){return '<div class="livy-artist-avatar" data-artist-portrait="'+E(a.id)+'"><span aria-hidden="true">'+E(initial(a.name))+'</span></div>';}
function displayPortrait(el,url){if(!url||!el.isConnected)return;const img=document.createElement('img');img.alt='';img.loading='lazy';img.src=url;img.onerror=()=>img.remove();el.append(img);}
async function updatePortraits(){
 if(!session)return;const user=session.user.id;
 const visible=[...document.querySelectorAll('[data-artist-portrait]')];
 const groups=new Map();
 for(const el of visible){const w=verifiedArtist(el.dataset.artistPortrait);if(!w)continue;const id=String(w.apple);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(el);}
 for(const [id,els] of groups){const cached=portraits.get(id);if(cached&&cached.until>Date.now())for(const el of els)if(!el.querySelector('img'))displayPortrait(el,cached.url);}
 const pending=[...groups.keys()].filter(id=>!portraitPending.has(id)&&(!portraits.has(id)||portraits.get(id).until<=Date.now()));
 for(const id of pending)portraitPending.add(id);
 for(let i=0;i<pending.length;i+=6){const ids=pending.slice(i,i+6);try{if(session?.user.id!==user)return;await refresh();const result=await request('/functions/v1/livy-artist-portraits',{method:'POST',body:JSON.stringify({ids})});if(session?.user.id!==user)return;
 for(const id of ids){const match=(result.portraits||[]).find(x=>String(x.id)===id);const url=safeArt(match?.url||'');portraits.set(id,{url,until:Date.now()+(url?86400000:3600000)});}
 for(const el of document.querySelectorAll('[data-artist-portrait]')){const w=verifiedArtist(el.dataset.artistPortrait);const url=w?portraits.get(String(w.apple))?.url:'';if(url&&!el.querySelector('img'))displayPortrait(el,url);}
 }catch{for(const id of ids)portraits.set(id,{url:'',until:Date.now()+60000});}finally{for(const id of ids)portraitPending.delete(id);}}
}
function identityBadge(id){return '<span class="livy-verified" data-verified-artist="'+E(id)+'"'+(verifiedArtist(id)?'':' hidden')+'>✓ Apple Music profile verified</span>';}
/* Automatically populate saved releases from verified Apple Music tracklists. */
const tracklistJobs=new Map(),tracklistFailures=new Map(),tracklistDiscographies=new Map();
let tracklistRunning=false,tracklistUser='';
const titleKey=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s*[-–]\s*(single|ep)\s*$/i,'').replace(/\s+/g,' ').trim();
function releaseCategory(title,count,artist='',previous='',duration=0){
 const name=titleKey(title),n=Number(count)||0;
 // WMA catalogue override requested by the operator; Apple storefront type is retained separately.
 if(titleKey(artist)==='yammi'&&name==='three hearts')return 'EP';
 if(/[-–]\s*EP\s*$/i.test(title))return 'EP';
 if(/[-–]\s*Single\s*$/i.test(title))return 'single';
 if(n>=7||duration>1800000)return 'album';
 if(n>=4)return 'EP';
 if(n===1)return 'single';
 return ['EP','single','album'].includes(previous)?previous:(n>1?'EP':'album');
}
function trackSignature(data){return data.tracks.map(t=>titleKey(t.trackName)+'|'+Math.round(Number(t.trackTimeMillis||0)/1000)).join('\n');}
function sameTrackNames(d,r,data){
 const tracks=d.songs.filter(t=>t.releaseId===r.id),names=new Set(data.tracks.map(t=>titleKey(t.trackName)));
 return tracks.every(t=>names.has(titleKey(t.title)));
}
function compatibleDuplicate(d,r,other,data){
 if(other.id===r.id||other.artistId!==r.artistId||titleKey(other.title)!==titleKey(r.title))return false;
 if(String(other.appleCollectionId||'')===String(data.id))return sameTrackNames(d,other,data);
 if(other.appleCollectionId)return false;
 const tracks=d.songs.filter(t=>t.releaseId===other.id),names=tracks.map(t=>titleKey(t.title)).sort(),target=data.tracks.map(t=>titleKey(t.trackName)).sort();
 return names.length===target.length&&names.every((x,i)=>x===target[i]);
}
function mergeDuplicate(d,r,other,data){
 const original=JSON.stringify({release:other,songs:d.songs.filter(t=>t.releaseId===other.id)});
 const targets=d.songs.filter(t=>t.releaseId===r.id);
 for(const old of d.songs.filter(t=>t.releaseId===other.id)){
  const matches=targets.filter(t=>t.appleTrackId&&t.appleTrackId===old.appleTrackId||titleKey(t.title)===titleKey(old.title)&&Number(t.trackNumber)===Number(old.trackNumber));
  if(matches.length!==1)throw Error('Duplicate song records require review before merging.');
  const t=matches[0];
  if(old.uploadStatus==='uploaded'||other.uploadStatus==='uploaded'){
   const dates=[t.uploadDate,old.uploadDate,other.uploadStatus==='uploaded'?other.uploadDate:''].filter(Boolean).sort();t.uploadStatus='uploaded';t.uploadDate=dates[0]||'';t.dateAdded=t.uploadDate||t.dateAdded||'';
  }
  t.features=t.features||old.features||'';t.creditedArtists=t.creditedArtists||old.creditedArtists||'';
 }
 if(other.uploadStatus==='uploaded'){for(const t of targets){t.uploadStatus='uploaded';t.uploadDate=t.uploadDate||other.uploadDate||'';t.dateAdded=t.uploadDate||t.dateAdded||'';}}
 const dates=[r.dateAdded,other.dateAdded,...targets.filter(t=>t.uploadStatus==='uploaded').map(t=>t.uploadDate)].filter(Boolean).sort();
 if(targets.every(t=>t.uploadStatus==='uploaded')&&targets.length===data.tracks.length){r.uploadStatus='uploaded';r.uploadDate=[r.uploadDate,other.uploadDate,...targets.map(t=>t.uploadDate)].filter(Boolean).sort().at(-1)||'';r.status='live';}
 if(dates.length&&targets.some(t=>t.uploadStatus==='uploaded'))r.dateAdded=dates[0];
 for(const field of ['spotifyUrl','spotifyAlbumId','collaborators','notes'])r[field]=r[field]||other[field]||'';
 d.songs=d.songs.filter(t=>t.releaseId!==other.id);d.releases=d.releases.filter(x=>x.id!==other.id);
 log(d,'Merged','releases',r.title,'Duplicate record retained in activity history: '+original);
}
function needsTracklist(r,d=db){const tracks=d.songs.filter(t=>t.releaseId===r.id);return r.appleMetadataVersion!=='2'||!r.appleCollectionId||!r.appleReleaseDate||!artwork(r)||tracks.length<trackCount(r,d)||tracks.some(t=>!t.appleTrackId);}
function lookupArtist(r){
 const a=get('artists',r.artistId),w=verifiedArtist(r.artistId);
 return w||(/^\d{4,}$/.test(String(a?.appleArtistId||''))?{apple:String(a.appleArtistId),catalogue_id:a.id}:null);
}
function showTracklistState(id,message){for(const el of document.querySelectorAll('[data-tracklist-status]'))if(el.dataset.tracklistStatus===id)el.textContent=message;}
async function sourceCollections(r,w){
 const saved=appleID(r);if(saved)return [{id:saved,storefront:'KE'}];
 if(!w)throw Error('Verify the artist in Release Radar, or save an official Apple Music release link.');
 const artist=String(w.apple);
 if(!tracklistDiscographies.has(artist)){const job=loadArtistDiscography(w);tracklistDiscographies.set(artist,job);job.catch(()=>tracklistDiscographies.delete(artist));}
 const result=await tracklistDiscographies.get(artist);
 let matches=result.items.filter(x=>titleKey(x.title)===titleKey(r.title));
 if(!matches.length)throw Error('No matching release in the available Apple Music catalogue.');
 if(matches.length>12)throw Error('Too many matching editions. Save the official release link.');
 return matches;
}
async function retrieveEdition(r,w,collection){
 const id=String(collection.id);let lastError='Apple Music did not return a complete tracklist.';
 for(const country of [...new Set([collection.storefront||'KE','KE','US'])]){
  try{
   const rows=await appleLookup({id,entity:'song',country,limit:200});
   const album=rows.find(x=>x.wrapperType==='collection'&&String(x.collectionId)===id);
   if(!album)throw Error('Release unavailable in '+country);
   if(w&&String(album.artistId)!==String(w.apple))throw Error('Apple Music release belongs to a different artist.');
   if(!w&&titleKey(album.collectionName)!==titleKey(r.title))throw Error('Saved Apple Music release title does not match.');
   if(!w&&titleKey(album.artistName)!==titleKey(artistName(r.artistId)))throw Error('Saved Apple Music release artist does not match.');
   const tracks=[...new Map(rows.filter(x=>x.wrapperType==='track'&&String(x.collectionId)===id&&/^\d+$/.test(String(x.trackId||''))&&x.trackName).map(x=>[String(x.trackId),x])).values()].sort((a,b)=>Number(a.discNumber||1)-Number(b.discNumber||1)||Number(a.trackNumber||0)-Number(b.trackNumber||0));
   const count=Number(album.trackCount);
   if(!Number.isInteger(count)||count<1||tracks.length!==count)throw Error('Incomplete Apple Music tracklist ('+tracks.length+' of '+(count||'?')+').');
   return {id,album,tracks,country};
  }catch(e){lastError=e.message;}
 }
 throw Error(lastError);
}
async function retrieveTracks(r,w){
 const candidates=await sourceCollections(r,w);
 if(candidates.length===1)return retrieveEdition(r,w,candidates[0]);
 const found=[];
 for(const c of candidates){try{found.push(await retrieveEdition(r,w,c));}catch{}}
 let matches=found.filter(x=>sameTrackNames(db,r,x));
 if(!matches.length)throw Error('No Apple Music edition matches the existing songs.');
 // Prefer full title/track evidence, not a manually entered release date.
 const songs=db.songs.filter(t=>t.releaseId===r.id);
 const idMatches=matches.filter(x=>songs.some(t=>t.appleTrackId&&x.tracks.some(a=>String(a.trackId)===String(t.appleTrackId))));
 if(idMatches.length)matches=idMatches;
 const expected=trackCount(r);
 if(expected){const same=matches.filter(x=>x.tracks.length===expected);if(same.length)matches=same;}
 const exactNames=matches.filter(x=>songs.length===x.tracks.length&&sameTrackNames(db,r,x));if(exactNames.length)matches=exactNames;
 if(matches.length===1)return matches[0];
 const signatures=new Set(matches.map(trackSignature));
 if(signatures.size===1){
  const dates=matches.map(x=>Date.parse(x.album.releaseDate||'')).filter(Number.isFinite);
  if(dates.length===matches.length&&Math.max(...dates)-Math.min(...dates)<=86400000){
   const linked=matches.find(x=>db.releases.some(other=>other.id!==r.id&&other.artistId===r.artistId&&titleKey(other.title)===titleKey(r.title)&&String(other.appleCollectionId||'')===x.id));
   return linked||matches.find(x=>x.country==='KE')||matches[0];
  }
 }
 const exactDate=matches.filter(x=>String(x.album.releaseDate||'').slice(0,10)===r.appleReleaseDate);
 if(exactDate.length===1)return exactDate[0];
 // A previously linked sister record with identical full track names is strong evidence.
 const linked=matches.filter(x=>db.releases.some(other=>other.id!==r.id&&other.artistId===r.artistId&&titleKey(other.title)===titleKey(r.title)&&String(other.appleCollectionId||'')===x.id&&sameTrackNames(db,other,x)&&db.songs.filter(t=>t.releaseId===other.id).length===x.tracks.length));
 if(linked.length===1)return linked[0];
 throw Error('Different Apple Music editions remain. Choose the official edition in Research.');
}
function mergeTracklist(d,releaseId,data){
 const r=d.releases.find(x=>x.id===releaseId);if(!r)throw Error('Release removed.');
 const id=String(data.id);
 if(r.appleCollectionId&&String(r.appleCollectionId)!==id)throw Error('The saved release ID has changed.');
 const duplicates=d.releases.filter(x=>compatibleDuplicate(d,r,x,data));
 if(d.releases.some(x=>x.id!==r.id&&x.artistId===r.artistId&&String(x.appleCollectionId||'')===id&&!duplicates.includes(x)))throw Error('Existing linked edition has conflicting song records.');
 const existing=d.songs.filter(x=>x.releaseId===r.id),used=new Set();
 const allUploaded=r.uploadStatus==='uploaded',albumDate=String(data.album.releaseDate||'').slice(0,10);
 let added=0;
 for(const [index,t] of data.tracks.entries()){
  const tid=String(t.trackId),number=index+1;
  let song=existing.find(x=>String(x.appleTrackId||'')===tid);
  if(!song){const matches=existing.filter(x=>!x.appleTrackId&&!used.has(x.id)&&titleKey(x.title)===titleKey(t.trackName)&&Number(x.trackNumber)===number);if(matches.length===1)song=matches[0];}
  if(!song){const matches=existing.filter(x=>!x.appleTrackId&&!used.has(x.id)&&titleKey(x.title)===titleKey(t.trackName));if(matches.length===1)song=matches[0];}
  if(song&&used.has(song.id))throw Error('Existing track records need review before matching.');
  if(!song){
   if(existing.some(x=>!used.has(x.id)&&Number(x.trackNumber)===number))throw Error('Existing track '+number+' differs from Apple Music. Review the release before importing.');
   song={id:uid(),releaseId:r.id,title:String(t.trackName),trackNumber:number,features:'',creditedArtists:String(t.artistName||''),dateAdded:allUploaded?(r.uploadDate||''):'',metadataAddedDate:today(),uploadStatus:allUploaded?'uploaded':'not uploaded',uploadDate:allUploaded?(r.uploadDate||''):''};d.songs.push(song);added++;
  }
  used.add(song.id);song.appleTrackId=tid;song.discNumber=Number(t.discNumber)||1;song.trackNumber=number;song.sourceUrl=sourceURL(t.trackViewUrl)||song.sourceUrl||'';song.title=String(t.trackName);song.creditedArtists=String(t.artistName||song.creditedArtists||'');
 }
 if(existing.some(t=>!used.has(t.id)))throw Error('Existing songs do not all match this edition. No records were changed.');
 r.appleCollectionId=id;r.sourceUrl=sourceURL(data.album.collectionViewUrl)||r.sourceUrl||'';r.artworkUrl=safeArt(data.album.artworkUrl100)||r.artworkUrl||'';
 if(/^\d{4}-\d{2}-\d{2}$/.test(albumDate)){r.releaseDate=albumDate;r.appleReleaseDate=albumDate;}
 r.trackCount=data.tracks.length;r.appleOriginalTitle=String(data.album.collectionName||r.title);r.appleStoreType=/[-–]\s*Single$/i.test(r.appleOriginalTitle)?'single':/[-–]\s*EP$/i.test(r.appleOriginalTitle)?'EP':'album';r.title=r.appleOriginalTitle.replace(/\s*[-–]\s*(single|ep)\s*$/i,'');r.type=releaseCategory(r.appleOriginalTitle,r.trackCount,d.artists.find(a=>a.id===r.artistId)?.name,r.type,data.tracks.reduce((n,t)=>n+Number(t.trackTimeMillis||0),0));r.appleMetadataVersion='2';r.metadataCheckedAt=stamp();
 for(const other of duplicates)mergeDuplicate(d,r,other,data);
 return added;
}
async function hydrateRelease(id,force=false){
 if(!session||conflict||!get('releases',id)||tracklistJobs.has(id))return;
 const r=get('releases',id);if(!force&&!needsTracklist(r))return;
 if(!force&&tracklistFailures.get(id)?.until>Date.now())return;
 const user=session.user.id,snapshot={...r},w=lookupArtist(r);if(force&&w){tracklistDiscographies.delete(String(w.apple));try{discographyCache.delete(String(w.apple));}catch{}}
 if(!w&&!appleID(r)){showTracklistState(id,'Verify artist in Release Radar to retrieve songs automatically.');return;}
 tracklistJobs.set(id,true);showTracklistState(id,'Retrieving Apple Music songs…');
 try{
  const data=await retrieveTracks(snapshot,w);
  if(!session||session.user.id!==user||conflict)return;
  const current=get('releases',id);
  if(!current||current.artistId!==snapshot.artistId||current.title!==snapshot.title||appleID(current)!==appleID(snapshot))return;
  const d=clone(),added=mergeTracklist(d,id,data);
  reconcileAutoTasks(d);weeklyFollowups(d);validate(d);
  log(d,'Updated','releases',current.title,added+' songs automatically imported from Apple Music; upload dates preserved.');
  if(!commit(d))throw Error('Could not save retrieved tracks.');
  tracklistFailures.delete(id);if(['artist','releases'].includes(page))render();
 }catch(e){tracklistFailures.set(id,{message:e.message,until:Date.now()+300000});showTracklistState(id,e.message);}
 finally{tracklistJobs.delete(id);}
}
async function autoTracklists(){
 if(!session||conflict||tracklistRunning||typeof appleLookup!=='function')return;
 if(tracklistUser!==session.user.id){tracklistUser=session.user.id;tracklistFailures.clear();tracklistDiscographies.clear();}
 tracklistRunning=true;const user=session.user.id;
 try{
  // Artist screen: hydrate all displayed releases, not just the expanded one.
  // Global releases screen: hydrate expanded cards to avoid bulk API requests.
  const ids=[...document.querySelectorAll('[data-release-detail]')].filter(el=>page==='artist'||el.open).map(el=>el.dataset.releaseDetail);
  for(const id of ids){if(session?.user.id!==user||conflict||!['artist','releases'].includes(page))break;await hydrateRelease(id);}
 }finally{tracklistRunning=false;}
}

function releaseCard(r){
 const songs=db.songs.filter(s=>s.releaseId===r.id).sort((a,b)=>Number(a.trackNumber)-Number(b.trackNumber)||collator.compare(a.title,b.title));
 const total=trackCount(r),done=uploadedTracks(r),percent=total?Math.min(100,Math.round(done/total*100)):0,complete=r.uploadStatus==='uploaded'||(total>0&&done>=total),source=sourceURL(r.sourceUrl),apple=appleID(r),appleLink=apple?'https://music.apple.com/ke/album/'+apple:'';
 const firstDate=r.uploadDate||songs.some(s=>s.uploadStatus==='uploaded'&&s.uploadDate)?dateLabel(r.dateAdded||r.uploadDate):done?'Date unknown':'Not added yet';
 return '<details class="panel catalogue-release livy-release-card" data-release-detail="'+E(r.id)+'"'+(state.expanded.has(r.id)?' open':'')+'>'+
 '<summary class="livy-release-heading">'+artMarkup(r)+'<span class="livy-release-heading-text"><strong>'+E(r.title)+'</strong><span>'+E(artistName(r.artistId))+'</span><span class="livy-release-meta"><span class="livy-type">'+E(r.type==='single'?'Single':r.type==='album'?'Album':r.type)+'</span> '+total+' tracks · '+done+' added</span>'+(apple?'<span class="livy-apple-source">♫ Apple Music'+(r.appleReleaseDate?' · metadata verified':'')+'</span>':'')+'</span><span class="livy-release-chevron" aria-hidden="true">⌄</span></summary>'+
 '<div class="livy-release-body"><div class="livy-date-grid"><div class="livy-date-card"><span class="livy-date-icon">▦</span><div><small>Original release date</small><strong>'+E(dateLabel(r.releaseDate,'Unknown'))+'</strong><small>'+E(r.appleReleaseDate?'Apple Music metadata':'Recorded release date')+'</small></div></div><div class="livy-date-card livy-date-upload"><span class="livy-date-icon">↑</span><div><small>Date added to WMA</small><strong>'+E(firstDate)+'</strong><small>First confirmed upload</small></div></div></div>'+
 '<div class="livy-progress-card"><div class="livy-progress-head"><strong>Upload progress</strong><span>'+done+' / '+total+' songs</span>'+(complete?'<span class="livy-verified">✓ Uploaded</span>':'')+'</div><div class="livy-progress-line"><progress max="100" value="'+percent+'" aria-label="Upload progress"></progress><span>'+percent+'%</span></div>'+(r.uploadDate?'<small>Fully uploaded: '+E(dateLabel(r.uploadDate))+'</small>':'')+'</div>'+
 '<div class="livy-track-heading"><h3>Tracks ('+total+')</h3>'+btn('+ Add song','add','songs',r.id)+'</div>'+
 '<p class="muted" data-tracklist-status="'+E(r.id)+'">'+E(tracklistFailures.get(r.id)?.message||(conflict?'Resolve the sync conflict before importing tracks.':needsTracklist(r)?songs.length+' of '+total+' songs saved. Apple Music metadata will load automatically.':'Apple Music metadata linked.'))+'</p><button type="button" data-refresh-tracklist="'+E(r.id)+'">Refresh Apple Music songs</button>'+
 '<div class="livy-tracks">'+songs.map((t,i)=>{const uploaded=t.uploadStatus==='uploaded'||r.uploadStatus==='uploaded',url=sourceURL(t.sourceUrl),spotify=spotifyURL(t.spotifyUrl||'','single');return '<article class="livy-track"><span class="livy-track-no">'+E(t.trackNumber||i+1)+'</span>'+artMarkup(r,true)+'<div class="livy-track-title"><strong>'+E(t.title)+'</strong><small>'+E(t.features||t.creditedArtists||artistName(r.artistId))+'</small><small class="'+(uploaded?'livy-upload-ok':'muted')+'">'+(uploaded?'✓ Uploaded':'Pending upload')+'</small></div><button class="livy-track-done'+(uploaded?' is-done':'')+'" data-catalogue-upload="'+E(t.id)+'" data-uploaded="'+uploaded+'">'+(uploaded?'✓ Done':'Done')+'</button><details class="livy-track-more"><summary aria-label="Track actions">···</summary><div class="tools">'+(url?'<a href="'+E(url)+'" target="_blank" rel="noopener">Open song</a><button data-copy-link="'+E(url)+'">Copy link</button>':'')+(spotify&&spotify!==url?'<a href="'+E(spotify)+'" target="_blank" rel="noopener">Spotify</a><button data-copy-link="'+E(spotify)+'">Copy Spotify link</button>':'')+btn('Edit','edit','songs',t.id)+btn('Delete','delete','songs',t.id)+'</div></details></article>';}).join('')+'</div>'+
 '<div class="livy-release-actions">'+(appleLink?'<a href="'+E(appleLink)+'" target="_blank" rel="noopener noreferrer">♫ View on Apple Music ↗</a>':source?'<a href="'+E(source)+'" target="_blank" rel="noopener noreferrer">Open source ↗</a>':'')+(complete?'<button class="livy-release-complete" disabled>✓ Release uploaded</button>':'<button class="primary" data-confirm-release="'+E(r.id)+'">✓ Mark release as done</button>')+'</div>'+
 '<button type="button" data-download-cover="'+E(r.id)+'">↓ Download cover · 3000 × 3000</button><details class="livy-release-options"><summary>Release links & settings</summary>'+releaseLinks(r)+'<div class="tools">'+btn('Edit release','edit','releases',r.id)+'</div></details></div></details>';
}
const coverCache=new Map(),coverPending=new Map();
async function loadCover(el){
 const r=get('releases',el.dataset.coverRelease);if(!r||artwork(r)||!appleID(r))return;
 const id=appleID(r);if(!coverCache.has(id)&&!coverPending.has(id)){
  const pending=(async()=>{try{const response=await fetch('https://itunes.apple.com/lookup?id='+encodeURIComponent(id)+'&country=KE&entity=album&limit=1');if(!response.ok)return '';const data=await response.json();const match=(data.results||[]).find(x=>String(x.collectionId)===id&&x.wrapperType==='collection');const artist=verifiedArtist(r.artistId);if(!match||(artist&&String(match.artistId)!==String(artist.apple)))return '';return safeArt(match.artworkUrl100||'');}catch{return '';}})();
  coverPending.set(id,pending);pending.then(url=>{coverCache.set(id,url);coverPending.delete(id);});
 }
 const url=coverCache.has(id)?coverCache.get(id):await coverPending.get(id);
 if(url&&el.isConnected){el.innerHTML='<img alt="" loading="lazy" src="'+E(url)+'">';const card=el.closest('[data-release-detail]');card?.querySelectorAll('.livy-cover-sm').forEach(x=>{x.innerHTML='<img alt="" loading="lazy" src="'+E(url)+'">';});}
}
async function downloadCover(id,button){
 const r=get('releases',id);if(!r)return;
 if(!confirm('Download this cover only if you have permission to use the artwork. Continue?'))return;
 let original=artwork(r);
 if(!original){await hydrateRelease(id,true);const current=get('releases',id);original=current?artwork(current):'';}
 if(!original)throw Error('No matched artwork available. Refresh Apple Music metadata first.');
 button.disabled=true;
 try{
  const high=original.replace(/\/\d+x\d+[^/]*\.(?:jpg|jpeg|png|webp)(?:\?.*)?$/i,'/3000x3000bb.jpg');
  let img;
  for(const url of [...new Set([high,original])]){try{const res=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!res.ok)continue;const blob=await res.blob();if(!blob.type.startsWith('image/'))continue;img=await createImageBitmap(blob);break;}catch{}}
  if(!img)throw Error('Artwork could not be downloaded from its source.');
  try{
   if(img.width!==img.height)throw Error('Source artwork is not square. Use the original square cover.');
   if(img.width<3000&&!confirm('The available cover is '+img.width+' × '+img.height+'. Enlarge it to 3000 × 3000? This does not improve original detail.'))return;
   const canvas=document.createElement('canvas');canvas.width=canvas.height=3000;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image export unavailable');ctx.drawImage(img,0,0,3000,3000);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));if(!blob)throw Error('Could not encode artwork.');
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=window.LivyMediaAssets.fileName(artistName(r.artistId)+' - '+r.title)+' - 3000x3000.jpg';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }finally{img.close?.();}
 }finally{button.disabled=false;}
}
function confirmRelease(id){
 const old=get('releases',id);if(!old||old.uploadStatus==='uploaded')return;
 if(conflict||!session)throw Error('Resolve sync conflicts and sign in before saving.');
 if(!confirm('Confirm that every track in '+old.title+' has already been uploaded to WMA? This records your confirmation; it does not upload audio.'))return;
 const d=clone(),r=d.releases.find(x=>x.id===id),tracks=d.songs.filter(x=>x.releaseId===id);
 for(const t of tracks){if(t.uploadStatus!=='uploaded'){t.uploadStatus='uploaded';t.uploadDate=today();t.dateAdded=t.uploadDate;}}
 const dates=tracks.filter(t=>t.uploadDate).map(t=>t.uploadDate).sort();r.dateAdded=dates[0]||today();r.uploadStatus='uploaded';r.uploadDate=today();r.status='live';
 reconcileAutoTasks(d);weeklyFollowups(d);validate(d);log(d,'Completed','releases',r.title,'Manually confirmed all tracks uploaded to WMA');
 if(commit(d)){render();notify('Release marked uploaded.');}
}

function showArtists(){const s=state.artists,artists=artistsFor(s);return '<h2>Artists A–Z</h2><p>Choose a letter, then an artist to browse their albums, EPs, singles and songs.</p><div class="tools"><input id="catalogueQuery" aria-label="Search artist names" placeholder="Search artists" value="'+E(s.query)+'"><select id="catalogueRole" aria-label="Artist category"><option value="all">All artists</option><option value="main"'+(s.role==='main'?' selected':'')+'>Main catalogue</option><option value="collaborator"'+(s.role==='collaborator'?' selected':'')+'>Collaborators</option></select>'+btn('Add artist','add','artists')+'</div>'+letterBar(s.letter,db.artists)+'<p>'+artists.length+' artists shown</p><div class="catalogue-artist-grid">'+artists.map(a=>'<article class="panel"><div class="livy-artist-list-head">'+portraitMarkup(a)+'<button class="catalogue-artist-open" data-action="artist" data-type="artists" data-id="'+E(a.id)+'">' +E(a.name)+'</button></div><p>'+E(counts(a))+'</p><small>'+E(a.role==='collaborator'?'Collaborator':a.status||'Catalogue artist')+'</small><div class="tools">'+btn('Open catalogue','artist','artists',a.id)+btn('Edit','edit','artists',a.id)+(a.role==='collaborator'?btn('Promote','promote','artists',a.id):'')+btn('Delete','delete','artists',a.id)+'</div></article>').join('')+'</div>'+(artists.length?'':'<p>No artists match this filter.</p>');}
function showReleases(){const s=state.releases,eligible=artistsFor({...s,query:''}),allowed=new Set(eligible.map(a=>a.id));let releases=db.releases.filter(r=>allowed.has(r.artistId)&&(s.artist==='all'||r.artistId===s.artist));const types=typeTabs(s.type,releases);const text=s.query.trim().toLocaleLowerCase();releases=releases.filter(r=>(s.type==='all'||r.type===s.type)&&(!text||(artistName(r.artistId)+' '+r.title).toLocaleLowerCase().includes(text)));return '<h2>Releases by artist</h2><div class="tools"><input id="catalogueQuery" aria-label="Search releases or artists" placeholder="Search artist or release" value="'+E(s.query)+'"><select id="catalogueArtist" aria-label="Choose an artist"><option value="all">All matching artists</option>'+eligible.map(a=>'<option value="'+E(a.id)+'"'+(s.artist===a.id?' selected':'')+'>'+E(a.name)+'</option>').join('')+'</select>'+btn('Add release','add','releases')+'</div>'+letterBar(s.letter,db.artists)+types+(releases.length?eligible.filter(a=>releases.some(r=>r.artistId===a.id)).map(a=>'<section><h3><button data-action="artist" data-type="artists" data-id="'+E(a.id)+'">'+E(a.name)+'</button></h3>'+releases.filter(r=>r.artistId===a.id).sort((a,b)=>collator.compare(a.title,b.title)).map(releaseCard).join('')+'</section>').join(''):'<p>No releases match this filter.</p>');}
function showArtist(a){const newArtist=state.lastArtist!==a.id;if(newArtist){state.artistType='all';state.lastArtist=a.id;}const releases=db.releases.filter(r=>r.artistId===a.id);if(newArtist&&releases.length)state.expanded.add(releases[0].id);return '<div class="livy-artist-hero"><button class="livy-back" data-action="nav" data-type="artists" aria-label="Back to artists">‹</button>'+portraitMarkup(a)+'<div class="livy-artist-info"><h2>'+E(a.name)+'</h2>'+identityBadge(a.id)+'<p>'+E(counts(a))+'</p></div></div><div class="tools">'+btn('Add release','add','releases',a.id)+btn('Edit artist','edit','artists',a.id)+'</div>'+typeTabs(state.artistType,releases)+releases.filter(r=>state.artistType==='all'||r.type===state.artistType).sort((a,b)=>collator.compare(a.title,b.title)).map(releaseCard).join('')+(releases.length?'':'<p>No releases saved yet. Research this artist to add their available catalogue.</p>');}
async function copyLink(url){const safe=sourceURL(url);if(!safe)return;try{await navigator.clipboard.writeText(safe);$('catalogueStatus').textContent='Link copied.';}catch{const box=$('catalogueCopyFallback');box.hidden=false;box.value=safe;box.focus();box.select();$('catalogueStatus').textContent='Select and copy the highlighted link.';}}
function editSpotify(id){const r=get('releases',id);if(!r)return;let dialog=$('catalogueSpotifyDialog');if(dialog)dialog.remove();dialog=document.createElement('dialog');dialog.id='catalogueSpotifyDialog';dialog.setAttribute('aria-labelledby','catalogueSpotifyTitle');dialog.innerHTML='<form id="catalogueSpotifyForm"><h3 id="catalogueSpotifyTitle">Spotify link for '+E(r.title)+'</h3><p>Paste the direct Spotify '+(r.type==='single'?'track or album':'album')+' link. Clear the field to remove a saved link.</p><label>Spotify URL<input id="catalogueSpotifyUrl" type="text" autocomplete="off" value="'+E(r.spotifyUrl||'')+'" placeholder="https://open.spotify.com/album/…"></label><p id="catalogueSpotifyError" role="alert"></p><div class="tools"><button type="submit" class="primary">Save link</button><button type="button" id="catalogueSpotifyCancel">Cancel</button></div></form>';document.body.append(dialog);$('catalogueSpotifyCancel').onclick=()=>dialog.close();$('catalogueSpotifyForm').onsubmit=e=>{e.preventDefault();const raw=$('catalogueSpotifyUrl').value.trim(),url=spotifyURL(raw,r.type);if(raw&&!url){$('catalogueSpotifyError').textContent='Enter a direct Spotify '+(r.type==='single'?'track or album':'album')+' link. A search page is not a release link.';return;}const d=clone(),release=d.releases.find(x=>x.id===id);release.spotifyUrl=url;validate(d);log(d,'Updated','releases',release.title,'Spotify link '+(url?'saved':'removed'));if(commit(d)){dialog.close();render();}};dialog.showModal();$('catalogueSpotifyUrl').focus();}
function bind(){document.querySelectorAll('[data-download-cover]').forEach(b=>b.onclick=()=>void downloadCover(b.dataset.downloadCover,b).catch(e=>alert(e.message)));document.querySelectorAll('[data-refresh-tracklist]').forEach(b=>b.onclick=()=>void hydrateRelease(b.dataset.refreshTracklist,true));document.querySelectorAll('[data-confirm-release]').forEach(b=>b.onclick=()=>{try{confirmRelease(b.dataset.confirmRelease)}catch(e){$('catalogueStatus').textContent=e.message;}});document.querySelectorAll('[data-cover-release]').forEach(el=>{if(el.closest('details')?.open)void loadCover(el);});document.querySelectorAll('[data-match-spotify]').forEach(b=>b.onclick=()=>{const r=get('releases',b.dataset.matchSpotify);window.LivyResearch.openSpotifyRelease(artistName(r.artistId),r.title);});const expand=$('catalogueExpand'),collapse=$('catalogueCollapse');if(page==='artists'){expand.hidden=true;collapse.hidden=true;}else{expand.onclick=()=>{document.querySelectorAll('[data-release-detail]').forEach(d=>{d.open=true;state.expanded.add(d.dataset.releaseDetail);});};collapse.onclick=()=>{document.querySelectorAll('[data-release-detail]').forEach(d=>{d.open=false;state.expanded.delete(d.dataset.releaseDetail);});};}document.querySelectorAll('[data-research-links]').forEach(b=>b.onclick=()=>{const r=get('releases',b.dataset.researchLinks);window.LivyResearch.openRelease(artistName(r.artistId),r.title,null);});const s=page==='artists'?state.artists:state.releases;document.querySelectorAll('[data-catalogue-letter]').forEach(b=>b.onclick=()=>{s.letter=b.dataset.catalogueLetter;if(page==='releases')s.artist='all';render();});const query=$('catalogueQuery');if(query)query.oninput=()=>{const pos=query.selectionStart;s.query=query.value;render();const next=$('catalogueQuery');next?.focus();try{next?.setSelectionRange(pos,pos);}catch{}};const role=$('catalogueRole');if(role)role.onchange=()=>{state.artists.role=role.value;render();};const artist=$('catalogueArtist');if(artist)artist.onchange=()=>{state.releases.artist=artist.value;render();};document.querySelectorAll('[data-catalogue-type]').forEach(b=>b.onclick=()=>{if(page==='artist')state.artistType=b.dataset.catalogueType;else state.releases.type=b.dataset.catalogueType;render();});document.querySelectorAll('[data-release-detail]').forEach(d=>d.ontoggle=()=>{if(d.open){state.expanded.add(d.dataset.releaseDetail);const el=d.querySelector('[data-cover-release]');if(el)void loadCover(el);void autoTracklists();}else state.expanded.delete(d.dataset.releaseDetail);});document.querySelectorAll('[data-copy-link]').forEach(b=>b.onclick=()=>void copyLink(b.dataset.copyLink));document.querySelectorAll('[data-edit-spotify]').forEach(b=>b.onclick=()=>editSpotify(b.dataset.editSpotify));document.querySelectorAll('[data-catalogue-upload]').forEach(b=>b.onclick=()=>{try{window.LivyResearch.markSong(b.dataset.catalogueUpload,b.dataset.uploaded!=='true');}catch(e){$('catalogueStatus').textContent=e.message;}});}
const style=document.createElement('style');style.textContent='.catalogue-letters{display:flex;flex-wrap:wrap;gap:6px;margin:16px 0}.catalogue-letters button{min-width:40px}.catalogue-letters small{opacity:.65}.catalogue-artist-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:14px}.catalogue-artist-open{font-size:1.25rem;font-weight:700}.catalogue-release summary{cursor:pointer;padding:8px 0;display:flex;flex-wrap:wrap;gap:10px;align-items:center}.catalogue-release summary::before{content:"▸"}.catalogue-release[open] summary::before{content:"▾"}.catalogue-release summary strong{font-size:1.1rem}.catalogue-release summary span{opacity:.75}.catalogue-links{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:12px 0}.catalogue-links a{overflow-wrap:anywhere}#catalogueSpotifyDialog{max-width:min(540px,92vw)}#catalogueSpotifyUrl{width:100%;box-sizing:border-box}#catalogueCopyFallback{width:100%;box-sizing:border-box}';document.head.append(style);
const previousRender=render;render=function(){previousRender();if(!['artists','artist','releases'].includes(page))return;const view=$('view');const research=[...view.querySelectorAll('button')].find(b=>b.textContent==='Research this artist’s releases'||b.textContent==='Discover Kenyan artists');const a=page==='artist'?get('artists',selected):null;if(page==='artist'&&!a)return;view.innerHTML=(page==='artists'?showArtists():page==='releases'?showReleases():showArtist(a))+'<div class="tools"><button id="catalogueExpand">Expand all releases</button><button id="catalogueCollapse">Collapse all releases</button></div><p id="catalogueStatus" role="status" aria-live="polite"></p><input id="catalogueCopyFallback" readonly hidden aria-label="Link to copy">';if(research)view.prepend(research);bind();if(['artist','artists','releases'].includes(page))void refreshVerification();};
let lastVerify=0,verifyUser='';
async function refreshVerification(){if(!session||typeof loadRadar!=='function')return;const user=session.user.id;if(verifyUser===user&&Date.now()-lastVerify<60000){void updatePortraits();void autoTracklists();return;}if(verifyUser!==user){verifiedProfiles=[];portraits.clear();portraitPending.clear();}verifyUser=user;lastVerify=Date.now();try{const radar=await loadRadar();if(session?.user.id!==user)return;verifiedProfiles=radar.watchlist||[];for(const el of document.querySelectorAll('[data-verified-artist]')){el.hidden=!(radar.watchlist||[]).some(w=>String(w.catalogue_id)===el.dataset.verifiedArtist&&/^\d+$/.test(String(w.apple||'')));}void updatePortraits();void autoTracklists();}catch{void autoTracklists();}}
window.LivyCatalogueBrowser={initial,spotifyURL,releaseCategory};
})();
