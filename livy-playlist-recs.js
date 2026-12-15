/* LIVY 5.4 — data-ranked playlist suggestions from official Apple iTunes metadata.
   Suggestion scores are transparent editorial fit metrics, NOT platform plays/charts.
   No song/audio download, write to external services or automatic playlist publishing. */
(function(){
'use strict';
const STARTERS={
  KE:['Njerae','Xenia Manasseh',"Nikita Kering'",'Karun','Maya Amolo','Bridget Blue','Bensoul','Charisma','Mutoriah','Otile Brown'],
  TZ:['Jux','Ben Pol','Abigail Chams','Maua Sama','Mimi Mars','Aslay','Tommy Flavour','Nandy','Jay Melody','Kusah']
};
const countryName={KE:'Kenya',TZ:'Tanzania'};
const state={mode:'city',artists:[],songs:[],errors:[],visited:new Set(),working:false,status:'',shortlisted:''};
const normalize=x=>String(x||'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const escapeHtml=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const allowedUrl=x=>{
 try {const u=new URL(String(x||''));return u.protocol==='https:'&&['music.apple.com','itunes.apple.com'].includes(u.hostname)?u.href:''}
 catch{return ''}
};
const artworkUrl=x=>{
 try {const u=new URL(String(x||''));return u.protocol==='https:'&&(u.hostname==='mzstatic.com'||u.hostname.endsWith('.mzstatic.com'))?u.href:''}
 catch{return ''}
};
function artistSeed(db){
 const rows=state.mode==='kenya'?STARTERS.KE.map(name=>({name,country:'KE'})):
   state.mode==='tanzania'?STARTERS.TZ.map(name=>({name,country:'TZ'})):
   [...STARTERS.KE.map(name=>({name,country:'KE'})),...STARTERS.TZ.map(name=>({name,country:'TZ'}))];
 // Only add existing local artists when their country is explicitly recorded.
 const known=new Set(rows.map(x=>normalize(x.name)));
 for(const artist of Array.isArray(db?.artists)?db.artists:[]){
   const raw=normalize(artist.country||artist.location||'');
   const country=raw==='kenya'?'KE':raw==='tanzania'?'TZ':null;
   const genre=normalize(artist.genre);
   if(!country||!genre||!/(r b|soul|afro|bongo)/.test(genre))continue;
   if((state.mode==='kenya'&&country!=='KE')||(state.mode==='tanzania'&&country!=='TZ'))continue;
   if(!known.has(normalize(artist.name))&&artist.name){
     rows.push({name:artist.name,country});known.add(normalize(artist.name));
   }
 }
 return rows;
}
async function apple(endpoint,params){
 const url=new URL('https://itunes.apple.com/'+endpoint);
 for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),14000);
 try {
   const response=await fetch(url.href,{signal:controller.signal,cache:'no-store'});
   if(!response.ok)throw Error('Apple API returned HTTP '+response.status);
   const data=await response.json();
   return Array.isArray(data.results)?data.results:[];
 } finally {clearTimeout(timeout)}
}
function matchArtist(name,results){
 const matches=new Map();
 for(const item of results){
   if(!item.artistId||normalize(item.artistName)!==normalize(name))continue;
   matches.set(String(item.artistId),{
     id:String(item.artistId),
     name:String(item.artistName||''),
     url:allowedUrl(item.artistViewUrl||item.artistLinkUrl||'')
   });
 }
 if(matches.size!==1)return {artist:null,reason:matches.size?'Multiple Apple profiles share the artist name. Confirm the right ID in Release Radar.':'No exact Apple artist-name match returned.'};
 return {artist:[...matches.values()][0],reason:''};
}
function localTrackEvidence(db,artist,track){
 const a=(Array.isArray(db?.artists)?db.artists:[]).find(x=>normalize(x.name)===normalize(artist));
 if(!a)return false;
 const releases=(Array.isArray(db?.releases)?db.releases:[]).filter(r=>r.artistId===a.id);
 const ids=new Set(releases.map(r=>r.id));
 return releases.some(r=>normalize(r.title)===normalize(track)) ||
   (Array.isArray(db?.songs)?db.songs:[]).some(s=>ids.has(s.releaseId)&&normalize(s.title)===normalize(track));
}
function scoreTrack(track,db,now=new Date()){
 const genre=normalize(track.genre||'');
 const genrePoints=/(r b|rhythm and blues|soul|neo soul)/.test(genre)?45:
   /(afro|bongo|pop|world)/.test(genre)?25:10;
 const t=Date.parse(track.date||'');
 const age=Number.isFinite(t)?(now.getTime()-t)/86400000:NaN;
 const recency=Number.isFinite(age)&&age>=0&&age<=365?30:
   Number.isFinite(age)&&age>=0&&age<=1095?20:
   Number.isFinite(age)&&age>=0?10:0;
 const evidence=localTrackEvidence(db,track.artist,track.title)?15:0;
 const metadata=(track.id&&track.date&&track.url?10:0);
 const score=Math.min(100,genrePoints+recency+evidence+metadata);
 return {...track,score,scoreParts:{genre:genrePoints,recency,evidence,metadata}};
}
function verifiedSongs(rows,appleArtist,seed,db){
 const tracks=[];
 for(const item of rows){
   const id=String(item.trackId||'');
   if(!/^\d+$/.test(id)||String(item.artistId)!==appleArtist.id||
      !item.trackName||item.wrapperType!=='track')continue;
   const url=allowedUrl(item.trackViewUrl);
   const date=String(item.releaseDate||'').slice(0,10);
   tracks.push(scoreTrack({
     id,artist:appleArtist.name,artistId:appleArtist.id,source:'Apple iTunes API',
     country:seed.country,title:String(item.trackName),date,
     genre:String(item.primaryGenreName||''),album:String(item.collectionName||''),
     url,artwork:artworkUrl(item.artworkUrl100),
     artistMatch:'Exact spelling; review official profile',seedName:seed.name
   },db));
 }
 return tracks;
}
async function findArtist(seed,db){
 // Use a previously saved Apple artist ID when available, otherwise demand a
 // unique exact-name match. A different/similar name cannot silently win.
 const radar=(typeof radarCache==='object'&&radarCache)?radarCache:{watchlist:[]};
 const existing=(Array.isArray(radar.watchlist)?radar.watchlist:[]).find(x=>normalize(x.name)===normalize(seed.name)&&/^\d{4,}$/.test(String(x.apple||'')));
 let artist,source;
 if(existing){
   artist={id:String(existing.apple),name:String(existing.name),url:allowedUrl(existing.apple_url)};
   source='Saved Apple Music ID in Release Radar';
 }else{
   let result=[];
   for(const country of ['KE','US']){
     const query=await apple('search',{term:seed.name,entity:'musicArtist',country,limit:25});
     result.push(...query);
     const match=matchArtist(seed.name,result);
     if(match.artist){artist=match.artist;source='Exact-name Apple search; verify profile';break}
   }
   if(!artist){
     const found=matchArtist(seed.name,result);
     return {artist:{name:seed.name,country:seed.country,unverified:true,reason:found.reason},songs:[]};
   }
 }
 let songs=[];
 const errors=[];
 for(const country of ['KE','US']){
   try{
     const results=await apple('lookup',{id:artist.id,entity:'song',limit:100,country});
     songs.push(...verifiedSongs(results,artist,seed,db));
     if(songs.length>=12)break;
   }catch(error){errors.push(country+': '+error.message)}
 }
 const uniques=new Map();
 for(const song of songs)if(!uniques.has(song.id))uniques.set(song.id,song);
 songs=[...uniques.values()].sort((a,b)=>b.score-a.score||b.date.localeCompare(a.date)||a.title.localeCompare(b.title));
 const avg=songs.length?Math.round(songs.slice(0,3).reduce((v,x)=>v+x.score,0)/Math.min(3,songs.length)):0;
 return {artist:{
   name:artist.name,country:seed.country,id:artist.id,url:artist.url,source,
   score:avg,tracks:songs.length,unverified:false,
   reason:songs.length?'Based on the three highest-scoring verified Apple track records.':'No songs returned from the available Apple storefronts.'
 },songs,errors};
}
function resultsArtists(){
 return [...state.artists].sort((a,b)=>(b.score||0)-(a.score||0)||
   (b.tracks||0)-(a.tracks||0)||a.name.localeCompare(b.name));
}
function resultsSongs(){
 const tracks=new Map();
 for(const s of state.songs)if(!tracks.has(s.id)||tracks.get(s.id).score<s.score)tracks.set(s.id,s);
 return [...tracks.values()].sort((a,b)=>b.score-a.score||
   b.date.localeCompare(a.date)||a.artist.localeCompare(b.artist)||a.title.localeCompare(b.title));
}
function summary(db){
 const a=resultsArtists(),songs=resultsSongs();
 return '<p class="muted">Curated Kenya/Tanzania starting roster. Track titles, dates, genres and official IDs are retrieved live from Apple; country labels refer to the starting roster, not a verified streaming-platform nationality field. Scores estimate <strong>playlist fit, not streams or chart popularity</strong>.</p>'+
   '<div class="cards"><div class="metric"><small>Officially matched artists</small><strong>'+
     a.filter(x=>!x.unverified).length+'</strong></div><div class="metric"><small>Official track records ranked</small><strong>'+
     songs.length+'</strong></div></div>'+
   '<div class="tools"><label>Playlist focus<select data-rec-mode>'+
   '<option value="city"'+(state.mode==='city'?' selected':'')+'>RnB City · Kenya + Tanzania</option>'+
   '<option value="kenya"'+(state.mode==='kenya'?' selected':'')+'>RnB Kenya · Kenya only</option>'+
   '<option value="tanzania"'+(state.mode==='tanzania'?' selected':'')+'>RnB Tanzania · Tanzania only</option>'+
   '</select></label><button class="primary" id="playlistRecSearch"'+(state.working?' disabled':'')+'>'+
   (state.working?'Checking artist metadata…':'Find verified recommendations')+'</button>'+
   '<button type="button" id="playlistRecReset"'+(state.working?' disabled':'')+'>Reset results</button></div>'+
   '<p role="status" id="playlistRecStatus">'+escapeHtml(state.status||'Search a batch of four unprocessed artists. Use the search button again for more suggestions.')+'</p>'+
   '<p class="muted">Ranking: genre fit (up to 45), release recency (up to 30), matches to your registered catalogue (15), complete official metadata (10). The artist score is the average of their three highest-scoring returned songs.</p>'+
   '<h3>Artists ranked by song metadata</h3>'+
   (a.length?'<div class="livy-rec-list">'+a.map((artist,i)=>
     '<div class="livy-rec-item"><span class="livy-rec-rank">'+(i+1)+'</span>'+
     '<div class="livy-rec-details"><strong>'+escapeHtml(artist.name)+'</strong><small>'+
     escapeHtml(countryName[artist.country]||'')+' · '+
     (artist.unverified?escapeHtml(artist.reason):artist.tracks+' returned tracks · '+escapeHtml(artist.source))+
     '</small>'+(artist.url?'<a href="'+escapeHtml(artist.url)+'" rel="noopener noreferrer" target="_blank">Apple artist profile</a>':'')+
     '</div><strong>'+(artist.unverified?'Review':artist.score+'/100')+'</strong></div>'
   ).join('')+'</div>':'<p class="muted">No artist rankings yet. Select Find verified recommendations.</p>')+
   '<h3>Songs ranked by verified release data</h3>'+
   (songs.length?'<div class="livy-rec-list">'+songs.slice(0,80).map((song,i)=>
     '<div class="livy-rec-item"><span class="livy-rec-rank">'+(i+1)+'</span>'+
     (song.artwork?'<img src="'+escapeHtml(song.artwork)+'" width="50" height="50" alt="" loading="lazy">':'')+
     '<div class="livy-rec-details"><strong>'+escapeHtml(song.title)+'</strong>'+
     '<small>'+escapeHtml(song.artist)+' · '+escapeHtml(countryName[song.country])+' · '+
       escapeHtml(song.date||'Date unavailable')+' · '+escapeHtml(song.genre||'Genre unspecified')+'</small>'+
     '<small>Score: '+song.score+'/100 (genre '+song.scoreParts.genre+
     ', recency '+song.scoreParts.recency+', catalogue '+song.scoreParts.evidence+
     ', metadata '+song.scoreParts.metadata+')</small>'+
     (song.url?'<a href="'+escapeHtml(song.url)+'" rel="noopener noreferrer" target="_blank">Official Apple track</a>':'')+'</div>'+
     '<button type="button" data-shortlist-track="'+escapeHtml(song.id)+'" aria-label="Shortlist '+escapeHtml(song.title)+'">Shortlist</button></div>'
   ).join('')+'</div>':'<p class="muted">No song rankings yet. Recommendations only appear after Apple returns a matching artist ID and track records.</p>')+
   (state.errors.length?'<details><summary>Skipped artists and API errors ('+state.errors.length+')</summary>'+
     '<ul>'+state.errors.slice(0,35).map(e=>'<li>'+escapeHtml(e)+'</li>').join('')+'</ul></details>':'')+
   '<h3>Saved shortlist · '+((Array.isArray(db?.playlistShortlist)?db.playlistShortlist:[]).length)+'</h3>'+
   ((Array.isArray(db?.playlistShortlist)?db.playlistShortlist:[]).length?
     '<div class="livy-rec-list">'+db.playlistShortlist.map(x=>
       '<div class="livy-rec-item"><div class="livy-rec-details"><strong>'+escapeHtml(x.title)+'</strong>'+
       '<small>'+escapeHtml(x.artist)+' · '+escapeHtml(x.country)+' · Apple ID '+escapeHtml(x.appleTrackId)+'</small></div>'+
       '<button data-remove-shortlist="'+escapeHtml(x.id)+'">Remove</button></div>').join('')+'</div>':
     '<p class="muted">Shortlist items stay private in your LIVY workspace. They are not published or uploaded to any platform.</p>');
}
async function searchBatch(db,redraw){
 if(state.working)return;
 const pending=artistSeed(db).filter(x=>!state.visited.has(x.country+':'+normalize(x.name))).slice(0,4);
 if(!pending.length){state.status='All starter artists have been searched. Use Reset results to start again.';redraw();return;}
 state.working=true;
 state.status='Checking '+pending.length+' artist profiles against Apple metadata…';
 redraw();
 try {
  for(const seed of pending){
   state.visited.add(seed.country+':'+normalize(seed.name));
   try {
    const result=await findArtist(seed,db);
    state.artists.push(result.artist);
    state.songs.push(...result.songs);
    if(result.artist.unverified)state.errors.push(seed.name+': '+result.artist.reason);
    if(result.errors?.length)state.errors.push(seed.name+': '+result.errors.join(' · '));
   }catch(error){state.errors.push(seed.name+': '+error.message)}
   state.status='Searched '+state.visited.size+' artists; '+resultsSongs().length+' verified track records returned.';
   redraw();
  }
 } finally {state.working=false;redraw()}
}
function reset(mode){
 state.mode=mode||state.mode;state.artists=[];state.songs=[];state.errors=[];
 state.visited=new Set();state.working=false;state.status='Ready to search artist metadata.';
}
function render(db){
 return '<section class="panel" id="playlistRecommendations"><h3>Playlist Recommendations · Kenya &amp; Tanzania</h3>'+summary(db)+'</section>';
}
function bind(root,db,getDb,saveShortlist,removeShortlist){
 const container=root.querySelector('#playlistRecommendations');
 if(!container)return;
 const redraw=()=>{
   if(!container.isConnected)return;
   container.innerHTML='<h3>Playlist Recommendations · Kenya &amp; Tanzania</h3>'+summary(getDb());
   wire();
 };
 function wire(){
   const selector=container.querySelector('[data-rec-mode]');
   if(selector)selector.onchange=()=>{
     if(state.working)return;
     reset(selector.value);redraw();
   };
   const button=container.querySelector('#playlistRecSearch');
   if(button)button.onclick=()=>searchBatch(getDb(),redraw);
   const resetButton=container.querySelector('#playlistRecReset');
   if(resetButton)resetButton.onclick=()=>{reset();redraw()};
   container.querySelectorAll('[data-shortlist-track]').forEach(btn=>{
     btn.onclick=()=>{
       const song=resultsSongs().find(x=>x.id===btn.dataset.shortlistTrack);
       if(song)saveShortlist(song);
     };
   });
   container.querySelectorAll('[data-remove-shortlist]').forEach(btn=>{
     btn.onclick=()=>removeShortlist(btn.dataset.removeShortlist);
   });
 }
 wire();
}
window.LivyPlaylistRecommendations={render,bind,reset,artistSeed,matchArtist,scoreTrack,verifiedSongs,resultsArtists,resultsSongs};
})();
