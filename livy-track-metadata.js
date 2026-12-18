/* Tracked song metadata: identified recordings only, shared across LIVY editions. */
(()=>{
'use strict';
const VERSION=1, E=x=>esc(String(x??''));
const norm=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const hosts={appleUrl:['music.apple.com','itunes.apple.com'],spotifyUrl:['open.spotify.com'],youtubeUrl:['www.youtube.com','youtube.com','youtu.be'],youtubeMusicUrl:['music.youtube.com'],tiktokUrl:['www.tiktok.com','tiktok.com'],songUrl:['song.link','odesli.co']};
function link(key,raw){try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||!hosts[key]?.includes(u.hostname))return '';if(key==='appleUrl'&&!(u.pathname.includes('/song/')||u.pathname.includes('/album/')&&/^\d+$/.test(u.searchParams.get('i')||'')||u.pathname.endsWith('/viewAlbum')&&/^\d+$/.test(u.searchParams.get('i')||'')))return '';if(key==='spotifyUrl'&&!/^\/track\/[A-Za-z0-9]+\/?$/.test(u.pathname))return '';if(key==='youtubeUrl'&&!((u.hostname==='youtu.be'&&/^\/[A-Za-z0-9_-]{11}$/.test(u.pathname))||(u.pathname==='/watch'&&/^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v')||''))))return '';if(key==='youtubeMusicUrl'&&!(u.pathname==='/watch'&&/^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v')||'')))return '';if(key==='tiktokUrl'&&!u.pathname.startsWith('/music/'))return '';return u.href;}catch{return '';}}
function artwork(raw){try{const value=String(raw||'').replace(/\{w\}/g,'600').replace(/\{h\}/g,'600').replace(/\{f\}/g,'jpg').replace(/\{c\}/g,'bb');const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&(/(^|\.)mzstatic\.com$/.test(u.hostname)||u.hostname==='i.scdn.co')&&!/[{}]|%7B|%7D/i.test(u.href)?u.href:'';}catch{return '';}}
function initial(m){return {artwork:artwork(m?.artwork),artworkSource:['Apple Music','Spotify'].includes(m?.artworkSource)?m.artworkSource:'',appleUrl:link('appleUrl',m?.appleUrl),spotifyUrl:link('spotifyUrl',m?.spotifyUrl),youtubeUrl:link('youtubeUrl',m?.youtubeUrl),youtubeMusicUrl:link('youtubeMusicUrl',m?.youtubeMusicUrl),tiktokUrl:link('tiktokUrl',m?.tiktokUrl),songUrl:link('songUrl',m?.songUrl||m?.url)};}
function coverHTML(r){const art=artwork(r.artwork);return '<span class="mi-track-cover">'+(art?'<img alt="Release artwork" loading="lazy" referrerpolicy="no-referrer" src="'+E(art)+'">':'')+'<span class="mi-track-placeholder" aria-hidden="true">♫</span></span>';}
const platforms=[
 ['Apple Music','appleUrl',q=>'https://music.apple.com/ke/search?term='+q],
 ['Spotify','spotifyUrl',q=>'https://open.spotify.com/search/'+q],
 ['YouTube','youtubeUrl',q=>'https://www.youtube.com/results?search_query='+q],
 ['YouTube Music','youtubeMusicUrl',q=>'https://music.youtube.com/search?q='+q],
 ['TikTok','tiktokUrl',q=>'https://www.tiktok.com/search?q='+q]
];
function previewHTML(r){const direct=link('appleUrl',r.appleUrl);if(!direct)return '';const u=new URL(direct);const id=u.searchParams.get('i')||u.pathname.split('/').filter(Boolean).pop();if(!/^\d+$/.test(id||''))return '';const country=/^[a-z]{2}$/.test(u.pathname.split('/')[1])?u.pathname.split('/')[1]:'ke';return '<iframe title="Apple Music preview" loading="lazy" allow="autoplay; encrypted-media" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" style="width:100%;height:150px;border:0;border-radius:12px" src="https://embed.music.apple.com/'+country+'/song/'+id+'"></iframe>';}
function linksHTML(r){
 const q=encodeURIComponent(r.artist+' '+r.title);
 const items=platforms.map(([name,key,search])=>{const direct=link(key,r[key]);return '<a class="mi-track-link'+(direct?' is-direct':'')+'" href="'+E(direct||search(q))+'" target="_blank" rel="noopener noreferrer" title="'+E(direct?'Open matching track':'Search for this song on '+name)+'">'+E(direct?name:'Search '+name)+'</a>';});
 const multi=link('songUrl',r.songUrl||r.url);if(multi)items.push('<a class="mi-track-link is-direct" href="'+E(multi)+'" target="_blank" rel="noopener noreferrer">All platforms</a>');
 return previewHTML(r)+'<div class="mi-track-links">'+items.join('')+'</div>';
}
let working=false,attempts=new Map(),owner='',last=0,uiMessage='';
function rowFor(r){const fields=initial(r);return {...r,...fields};}
function merge(r,received){
 const fields=initial(received);
 const old=initial(r);
 const next={...r,...old};
 // Exact provider matches can repair historical incomplete artwork; never replace an existing direct identity link.
 for(const key of Object.keys(hosts))if(fields[key]&&!old[key])next[key]=fields[key];
 if(fields.artwork&&(!old.artwork||!old.artworkSource||fields.artworkSource==='Apple Music'||old.artworkSource!=='Apple Music')){next.artwork=fields.artwork;next.artworkSource=fields.artworkSource;}
 next.album=String(r.album||received.album||'');
 next.genre=String(r.genre||received.genre||'');next.releaseDate=String(r.releaseDate||received.releaseDate||'');
 next.metadataVersion=VERSION;
 return next;
}
function current(){return Array.isArray(db.livyTracked)?db.livyTracked.filter(x=>x.status==='identified'&&x.title&&x.artist):[];}
function renderCard(r){
 const x=rowFor(r);
 return '<article class="mi-track-card" data-mi-tracked-id="'+E(r.id)+'"><div class="mi-track-main">'+coverHTML(x)+'<div class="mi-title"><strong>'+E(x.title)+'</strong><small>'+E(x.artist)+'</small>'+(x.album?'<small>'+E(x.album)+'</small>':'')+'<small>'+E(new Date(x.createdAt).toLocaleString())+'</small>'+(x.artworkSource&&x.artwork?'<small>Cover: '+E(x.artworkSource)+'</small>':'')+'</div></div>'+linksHTML(x)+'<div class="mi-track-actions">'+(r.discoveryId?'<button data-mi-review-tracked="'+E(r.discoveryId)+'">Review</button>':'')+'<button data-mi-refresh-metadata="'+E(r.id)+'"'+(working?' disabled':'')+'>Refresh details</button></div></article>';
}
function header(){return '<p class="muted">Direct links are shown when an exact match is available. Search links help find releases without a confirmed match.</p><p id="miMetadataStatus" role="status">'+E(uiMessage)+'</p>';}
function bind(view){
 view.querySelectorAll('.mi-track-cover img').forEach(img=>{const fail=()=>{img.hidden=true;};img.addEventListener('error',fail,{once:true});if(img.complete&&img.naturalWidth===0)fail();});
 view.querySelectorAll('[data-mi-refresh-metadata]').forEach(b=>b.onclick=()=>void enrich(b.dataset.miRefreshMetadata,true));
 // Auto-fill only while Tracked is visible, not while recognition is active.
 if(view.querySelector('#miTrackedSection')&&!view.querySelector('.mi-orbit-active'))void enrich();
}
function report(message){uiMessage=message;const el=document.getElementById('miMetadataStatus');if(el)el.textContent=message;}
async function enrich(id='',manual=false){
 if(!session||conflict||navigator.onLine===false||working)return;
 const user=session.user.id;if(owner!==user){owner=user;attempts.clear();last=0;uiMessage='';}
 if(!manual&&Date.now()-last<12000)return;
 const rows=current();
 const row=id?rows.find(x=>x.id===id):rows.slice().reverse().find(x=>x.metadataVersion!==VERSION&&(attempts.get(x.id)||0)<Date.now());
 if(!row)return;
 working=true;last=Date.now();attempts.set(row.id,Date.now()+300000);
 report('Checking artwork and music links for '+row.title+'…');
 const original={id:row.id,title:row.title,artist:row.artist,album:row.album||''};
 try{
  await refresh();if(session?.user.id!==user||conflict)return;
  const data=await request('/functions/v1/livy-intelligence-feeds',{method:'POST',body:JSON.stringify({action:'track-metadata',title:original.title,artist:original.artist,album:original.album,hasApple:!manual&&!!link('appleUrl',row.appleUrl),hasSpotify:!manual&&!!link('spotifyUrl',row.spotifyUrl),hasArtwork:!manual&&!!row.artworkSource&&!!artwork(row.artwork),hasYouTube:!manual&&!!link('youtubeUrl',row.youtubeUrl)})});
  if(session?.user.id!==user||conflict)return;
  const d=clone(),target=d.livyTracked?.find(x=>x.id===original.id&&x.status==='identified'&&x.title===original.title&&x.artist===original.artist&&String(x.album||'')===original.album);
  if(!target)return;
  const next=merge(target,data||{});Object.assign(target,next);
  // Only enrich the linked discovery if its song identity still matches.
  const item=d.musicDiscoveryInbox?.find(x=>x.id===target.discoveryId&&norm(x.title)===norm(target.title)&&norm(x.artist)===norm(target.artist));
  if(item){if(next.artwork)item.artwork=next.artwork;if(next.appleUrl&&!item.appleUrl)item.appleUrl=next.appleUrl;if(next.spotifyUrl&&!item.spotifyUrl)item.spotifyUrl=next.spotifyUrl;if(next.genre&&!item.genre)item.genre=next.genre;if(next.releaseDate&&!item.releaseDate)item.releaseDate=next.releaseDate;}
  validate(d);if(!commit(d))throw Error('Metadata could not be saved.');
  report(data?.partial?'Details saved; some providers were unavailable. Search links remain available.':'Details updated for '+target.title+'.');
  window.LivyIntelligence?.refreshTracked();
 }catch(e){if(session?.user.id===user)report('Unable to refresh details. Search links still work. Try again when connected.');}
 finally{working=false;const view=document.getElementById('view');view?.querySelectorAll('[data-mi-refresh-metadata]').forEach(b=>b.disabled=false);}
}
window.LivyTrackMetadata={initial,artwork,link,coverHTML,linksHTML,renderCard,header,bind,enrich,merge};
setInterval(()=>{if(document.getElementById('miTrackedSection')&&!document.querySelector('.mi-orbit-active'))void enrich();},15000);
})();
