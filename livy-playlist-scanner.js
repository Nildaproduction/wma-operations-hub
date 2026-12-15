/* LIVY 5.6 — Playlist description scanner.
   Ranks catalogue metadata, NOT audio features/streams/chart positions.
   Official Apple iTunes artist/track metadata; no Spotify credentials required. */
(()=>{
'use strict';
const SEEDS={
 KE:["Njerae","Xenia Manasseh","Nikita Kering'","Karun","Maya Amolo","Bridget Blue","Bensoul","Charisma","Mutoriah","Otile Brown"],
 TZ:["Jux","Ben Pol","Abigail Chams","Maua Sama","Mimi Mars","Aslay","Tommy Flavour","Nandy","Jay Melody","Kusah"]
};
const countryLabels={KE:"Kenya",TZ:"Tanzania"};
const searches=new Map(); // per playlist; session only
let active='';
const norm=x=>String(x||'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const html=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeLink=x=>{
 try {const u=new URL(String(x||''));return u.protocol==='https:'&&['music.apple.com','itunes.apple.com'].includes(u.hostname)?u.href:'';}
 catch{return ''}
};
const safeCover=x=>{
 try{const u=new URL(String(x||''));return u.protocol==='https:'&&(u.hostname==='mzstatic.com'||u.hostname.endsWith('.mzstatic.com'))?u.href:'';}
 catch{return ''}
};
const contains=(text,patterns)=>patterns.some(word=>new RegExp('(?:^|\\s)'+word+'(?:\\s|$)').test(text));
function interpret(description,name=''){
 const text=norm(description+' '+name);
 const nations=[];
 if(contains(text,['kenya','kenyan','nairobi','mombasa']))nations.push('KE');
 if(contains(text,['tanzania','tanzanian','bongo','dar es salaam']))nations.push('TZ');
 const genres={
  rnb:contains(text,['r b','rnb','rhythm and blues','r and b']),
  soul:contains(text,['soul','neo soul','neosoul']),
  afro:contains(text,['afro','afrobeats','afropop','afrosoul','bongo','swahili']),
  hiphop:contains(text,['rap','hip hop','hiphop','trap']),
  pop:contains(text,['pop','pop music'])
 };
 const moods={
  romantic:contains(text,['love','romance','romantic','heart','heartbreak','relationship','intimate']),
  calm:contains(text,['chill','relax','relaxed','slow','night','late night','mellow','soft','calm','acoustic']),
  energetic:contains(text,['dance','party','upbeat','energetic','club','hype','happy']),
  sad:contains(text,['sad','melancholic','pain','lonely','breakup','emotional'])
 };
 return {nations:nations.length?nations:['KE','TZ'],genres,moods,
  hasGenre:Object.values(genres).some(Boolean),
  moodTerms:Object.entries(moods).filter(([,v])=>v).map(([k])=>k),
  original:String(description||'').trim()};
}
function seedArtists(intent,db){
 const rows=[];
 const added=new Set();
 function add(name,country){
  const key=norm(name)+':'+country;
  if(!name||added.has(key))return;
  added.add(key);rows.push({name:String(name),country});
 }
 for(const c of intent.nations)for(const name of SEEDS[c]||[])add(name,c);
 for(const a of Array.isArray(db?.artists)?db.artists:[]){
  const c=norm(a.country);
  const code=c==='kenya'||c==='ke'?'KE':c==='tanzania'||c==='tz'?'TZ':'';
  if(code&&intent.nations.includes(code))add(a.name,code);
 }
 return rows;
}
function titleMoodMatch(track,intent){
 const t=norm(track.title+' '+(track.album||''));
 const cues={
  romantic:['love','lover','heart','sweet','baby','darling','moyo','nakupenda','penzi','upendo','mapenzi'],
  calm:['night','slow','chill','quiet','peace','dream','sleep','moon','usiku','pole'],
  energetic:['dance','party','club','move','fire','vibe','turn up','sherehe'],
  sad:['sad','cry','lonely','hurt','pain','goodbye','tears','heartbreak','miss','pole']
 };
 return intent.moodTerms.some(m=>(cues[m]||[]).some(word=>t.split(' ').includes(word)||t.includes(' '+word+' ')));
}
function genreScore(track,intent){
 const g=norm(track.genre);
 if(!intent.hasGenre)return g?24:0;
 const keys=Object.entries(intent.genres).filter(([,flag])=>flag).map(([k])=>k);
 const direct={
  rnb:/(r b|rhythm and blues|soul)/,soul:/(soul|r b)/,
  afro:/(afro|bongo|world|afrobeats)/,hiphop:/(hip hop|rap)/,pop:/(pop)/
 };
 return keys.some(key=>direct[key]?.test(g))?50:(g?8:0);
}
function scoreTrack(track,intent,db,now=new Date()){
 const genre=genreScore(track,intent);
 const mood=intent.moodTerms.length?(titleMoodMatch(track,intent)?20:0):10;
 // A description cannot prove that the audio actually has this mood.
 const t=Date.parse(track.date||'');
 const age=(now.getTime()-t)/86400000;
 const recency=Number.isFinite(age)&&age>=0&&age<=365?20:
   Number.isFinite(age)&&age>=0&&age<=1095?12:
   Number.isFinite(age)&&age>=0?6:0;
 const artist=(Array.isArray(db?.artists)?db.artists:[]).find(a=>norm(a.name)===norm(track.artist));
 const local=(Array.isArray(db?.releases)?db.releases:[]).some(r=>r.artistId===artist?.id&&norm(r.title)===norm(track.title));
 const catalogue=local?10:0;
 const score=genre+mood+recency+catalogue;
 const reason=[
  genre>=50?'Matching genre metadata':genre===8?'Genre not clearly matched':'General genre fit',
  mood===20?'Title/album keyword matches requested mood':'Mood cannot be verified from audio',
  recency>=12?'More recent release':'Release age or date',
  catalogue?'Also registered in your WMA catalogue':'Not independently confirmed in WMA catalogue'
 ];
 return {...track,score,parts:{genre,mood,recency,catalogue},reason};
}
async function apple(endpoint,query){
 const url=new URL('https://itunes.apple.com/'+endpoint);
 for(const [key,value] of Object.entries(query))url.searchParams.set(key,String(value));
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),14000);
 try{
  const response=await fetch(url.href,{signal:controller.signal,cache:'no-store'});
  if(!response.ok)throw Error('Apple API HTTP '+response.status);
  const data=await response.json();
  return Array.isArray(data.results)?data.results:[];
 }finally{clearTimeout(timeout);}
}
async function findAppleID(seed){
 const collected=new Map();
 for(const country of ['KE','US']){
  const candidates=await apple('search',{term:seed.name,entity:'musicArtist',country,limit:25});
  for(const a of candidates){
   if(!a.artistId||norm(a.artistName)!==norm(seed.name))continue;
   collected.set(String(a.artistId),{id:String(a.artistId),name:String(a.artistName),url:safeLink(a.artistViewUrl)});
  }
 }
 if(collected.size!==1){
  return {id:'',name:seed.name,reason:collected.size>1?'Multiple official profiles have this name; confirm an artist ID in Release Radar.':'No unique exact-name Apple artist profile returned.'};
 }
 return [...collected.values()][0];
}
function resultsForArtist(rows,artist,seed,intent,db){
 const out=[];
 for(const item of rows){
  if(item.wrapperType!=='track'||!item.trackId||String(item.artistId)!==String(artist.id)||!item.trackName)continue;
  const track={
   id:String(item.trackId),artistId:String(artist.id),artist:String(item.artistName||artist.name),
   title:String(item.trackName),album:String(item.collectionName||''),
   date:String(item.releaseDate||'').slice(0,10),country:seed.country,
   genre:String(item.primaryGenreName||''),url:safeLink(item.trackViewUrl),
   artwork:safeCover(item.artworkUrl100),source:'Apple iTunes catalogue'
  };
  out.push(scoreTrack(track,intent,db));
 }
 return out;
}
function getState(playlist){
 const key=String(playlist?.id||'');
 if(!searches.has(key))searches.set(key,{signature:'',visited:new Set(),rows:[],issues:[],busy:false,status:''});
 const state=searches.get(key);
 const signature=String(playlist?.description||'')+'::'+String(playlist?.name||'');
 if(state.signature!==signature){
  state.signature=signature;state.visited=new Set();state.rows=[];state.issues=[];state.busy=false;
  state.status='Description changed. Scan to refresh matching songs.';
 }
 return state;
}
function select(id){active=String(id||'');}
function results(playlist){
 const state=getState(playlist);
 const unique=new Map();
 for(const row of state.rows){
  const key=row.id?row.source+':'+row.id:norm(row.artist)+'::'+norm(row.title);
  if(!unique.has(key)||unique.get(key).score<row.score)unique.set(key,row);
 }
 return [...unique.values()].sort((a,b)=>b.score-a.score||b.date.localeCompare(a.date)||a.artist.localeCompare(b.artist));
}
async function scan(playlist,db,redraw){
 const state=getState(playlist);
 if(state.busy)return;
 const description=String(playlist.description||'').trim();
 if(!description){state.status='Save a playlist description first, then scan.';redraw();return;}
 const intent=interpret(description,playlist.name);
 const seeds=seedArtists(intent,db);
 const pending=seeds.filter(x=>!state.visited.has(x.country+':'+norm(x.name))).slice(0,4);
 if(!pending.length){state.status='All '+state.visited.size+' selected artists have been checked. Change the description to reset this scan.';redraw();return;}
 state.busy=true;
 state.status='Searching available Apple artist and song metadata…';
 redraw();
 try{
  for(const seed of pending){
   const key=seed.country+':'+norm(seed.name);
   state.visited.add(key);
   try{
    let artist=null;
    const watch=(typeof radarCache!=='undefined'&&radarCache?.watchlist||[])
      .find(x=>norm(x.name)===norm(seed.name)&&/^\d{4,}$/.test(String(x.apple||'')));
    if(watch)artist={id:String(watch.apple),name:String(watch.name),url:safeLink(watch.apple_url)};
    else artist=await findAppleID(seed);
    if(!artist.id){state.issues.push(seed.name+': '+artist.reason);continue;}
    let added=0;
    for(const country of ['KE','US']){
     const rows=await apple('lookup',{id:artist.id,entity:'song',limit:100,country});
     const found=resultsForArtist(rows,artist,seed,intent,db);
     state.rows.push(...found);
     added+=found.length;
     if(added>=15)break;
    }
    if(!added)state.issues.push(seed.name+': No tracks returned from checked Apple storefronts.');
   }catch(error){state.issues.push(seed.name+': '+error.message);}
   state.status='Checked '+state.visited.size+'/'+seeds.length+' artist profiles · '+results(playlist).length+' matching song records.';
   redraw();
  }
 }finally{state.busy=false;redraw();}
}
function render(playlist,db){
 if(!playlist)return '';
 const state=getState(playlist);
 const intent=interpret(playlist.description,playlist.name);
 const rows=results(playlist);
 const shortlisted=(Array.isArray(db?.playlistShortlist)?db.playlistShortlist:[]).filter(x=>x.playlistId===playlist.id);
 return '<section class="panel" id="livyPlaylistScanner">'+
  '<div class="livy-scanner-heading"><div><h3>Smart Song Scanner</h3>'+
  '<p class="muted">Playlist: <strong>'+html(playlist.name)+'</strong></p></div>'+
  '<button data-close-playlist-scanner type="button">Close</button></div>'+
  '<p class="livy-scanner-brief">'+html(playlist.description||'No description saved yet.')+'</p>'+
  '<p class="muted">Focus: '+intent.nations.map(c=>countryLabels[c]).join(' + ')+
  ' · Genre signals: '+(Object.keys(intent.genres).filter(k=>intent.genres[k]).join(', ')||'unspecified')+
  ' · Mood keywords: '+(intent.moodTerms.join(', ')||'unspecified')+'</p>'+
  '<div class="tools"><button id="livyPlaylistRun" type="button" class="primary"'+(state.busy?' disabled':'')+'>'+
  (state.busy?'Scanning music metadata…':state.visited.size?'Scan more artists':'Scan for matching songs')+
  '</button><small>Four artists per scan · Apple Music · Kenya/US storefronts</small></div>'+
  '<p role="status" id="livyPlaylistScanStatus">'+html(state.status||'Select Scan for matching songs to begin.')+'</p>'+
  '<p class="muted">Scores are <strong>metadata-based editorial fit</strong>, not stream counts or verified audio mood. A matching title keyword does not prove how a song sounds; review before adding.</p>'+
  '<div class="cards">'+
   '<div class="metric"><small>Song records found</small><strong>'+rows.length+'</strong></div>'+
   '<div class="metric"><small>Shortlisted for this playlist</small><strong>'+shortlisted.length+'</strong></div>'+
  '</div>'+
  '<h3>Ranked song suggestions</h3>'+
  (rows.length?'<div class="livy-scanner-list">'+rows.slice(0,70).map((s,i)=>{
    const inList=shortlisted.some(x=>x.appleTrackId===s.id);
    return '<div class="livy-scanner-song">'+
      '<span class="livy-scanner-rank">'+(i+1)+'</span>'+
      (s.artwork?'<img src="'+html(s.artwork)+'" alt="" loading="lazy" width="54" height="54">':'')+
      '<div class="livy-scanner-copy"><strong>'+html(s.title)+'</strong>'+
      '<small>'+html(s.artist)+' · '+html(countryLabels[s.country]||'')+' · '+html(s.genre)+' · '+html(s.date||'Date unknown')+'</small>'+
      '<small>'+html(s.reason.slice(0,2).join(' · '))+'</small>'+
      (s.url?'<a href="'+html(s.url)+'" rel="noopener noreferrer" target="_blank">View official song</a>':'')+
      '</div><div class="livy-scanner-right"><strong>'+s.score+'/100</strong>'+
       '<button data-playlist-add-track="'+html(s.id)+'" type="button"'+(inList?' disabled':'')+'>'+(inList?'Added':'+ Shortlist')+'</button></div>'+
    '</div>';
   }).join('')+'</div>':'<p class="muted">No results yet. Scan to discover song records; only official artist-ID matches are displayed.</p>')+
  '<h3>Saved playlist shortlist</h3>'+
  (shortlisted.length?'<div class="livy-scanner-list">'+shortlisted.map(x=>
    '<div class="livy-scanner-song"><div class="livy-scanner-copy"><strong>'+html(x.title)+'</strong>'+
    '<small>'+html(x.artist)+' · Apple track ID '+html(x.appleTrackId)+'</small></div>'+
    '<button data-playlist-remove-track="'+html(x.id)+'" type="button">Remove</button></div>').join('')+'</div>':
    '<p class="muted">No tracks added to this playlist yet.</p>')+
  (state.issues.length?'<details><summary>Artist matches and scan errors ('+state.issues.length+')</summary><ul>'+
   state.issues.slice(-40).map(e=>'<li>'+html(e)+'</li>').join('')+'</ul></details>':'')+
  '</section>';
}
window.LivyPlaylistScanner={select,getSelected:()=>active,render,scan,results,getState,interpret,seedArtists,scoreTrack,findAppleID,resultsForArtist};
})();