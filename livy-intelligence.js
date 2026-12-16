/* LIVY Music Intelligence: chart snapshots and a persistent discovery inbox. */
(()=>{
'use strict';
const E=x=>esc(String(x??'')), norm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const sources={
 apple:{name:'Apple Music',url:'https://music.apple.com/ke/new'},
 youtube:{name:'YouTube Charts',url:'https://charts.youtube.com/'},
 tiktok:{name:'TikTok trending sounds',url:'https://ads.tiktok.com/business/creativecenter/'},
 shazam:{name:'Song recognition',url:'https://www.shazam.com/'}
};
const countries={"ke":"Kenya","tz":"Tanzania","ug":"Uganda","rw":"Rwanda","bi":"Burundi","cd":"DR Congo","cm":"Cameroon","ci":"Côte d’Ivoire","bj":"Benin","za":"South Africa","ng":"Nigeria","gh":"Ghana","sn":"Senegal","ao":"Angola","zm":"Zambia","zw":"Zimbabwe","mz":"Mozambique","bw":"Botswana","na":"Namibia","mu":"Mauritius","eg":"Egypt","ma":"Morocco","fr":"France","gb":"United Kingdom","us":"United States"};
const categories=['To add to WMA','Research artist','Playlist candidate','Trending sound','Already in catalogue','Not suitable'];
let tab='apple',country='ke',filter='all',message='',chartBusy=false,matchBusy=false,matches=[],matchingId='',owner='';
let recognitionBusy=false,recognitionResult=null,providerMessage='',lastAuto='',chartAttempts=new Map(),recorder=null;
const active=()=>page==='analytics';
const feed=async payload=>{await refresh();return request('/functions/v1/livy-intelligence-feeds',{method:'POST',body:JSON.stringify(payload)});};
async function fetchPlatform(force=false){
 if(!active()||!session||chartBusy||!['apple','youtube','tiktok'].includes(tab))return;
 const source=tab,region=country,key=session.user.id+':'+source+':'+region;
 const last=chartAttempts.get(key)||0;if(!force&&Date.now()-last<900000)return;
 chartAttempts.set(key,Date.now());
 if(source==='apple'){await fetchApple();return;}
 const user=session.user.id;chartBusy=true;message='Loading '+sources[source].name+'…';draw();
 try{
  const response=await feed({action:'chart',platform:source,country:region.toUpperCase()});
  if(session?.user.id!==user)return;
  if(!Array.isArray(response.rows)||!response.source)throw Error('Invalid provider response.');
  persistChart(response.rows,source,region,today(),response.source);
  message=response.rows.length+' results received · '+response.source;
 }catch(e){message='Live feed unavailable: '+e.message;}
 finally{chartBusy=false;if(active())draw();}
}
async function checkProviders(){
 try{const result=await feed({action:'status'});const c=result.configured||{};providerMessage=['YouTube: '+(c.youtube?'credentials configured':'API key needed'),'TikTok: '+(c.tiktok?'credentials configured; approval required':'app credentials and approval needed'),'Recognition: '+(c.recognition?'token configured':'AudD token needed')].join(' · ');}
 catch(e){providerMessage=e.message;}
 if(active())draw();
}
function recognitionHTML(){
 return '<section class="panel"><h3>Identify a song inside LIVY</h3><p>Record up to 10 seconds using your microphone. Audio is sent to AudD only when you explicitly start recognition. ShazamKit is not available for this web app; AudD requires a token and may incur charges.</p><button id="miListen" class="primary"'+(recognitionBusy?' disabled':'')+'>'+ (recognitionBusy?'Listening / matching…':'Listen and identify')+'</button>'+(recognitionResult?'<div class="mi-discovery"><div class="mi-title"><strong>'+E(recognitionResult.title)+'</strong><small>'+E(recognitionResult.artist)+' · '+E(recognitionResult.album||'')+'</small><small>'+E(recognitionResult.genre||'')+' · '+E(recognitionResult.releaseDate||'')+'</small></div><button id="miSaveMatch">Save to add to WMA</button></div>':'')+'<p class="muted">Only song metadata is stored in your workspace; the audio sample is not stored by LIVY.</p></section>';
}
async function listen(){
 if(recognitionBusy||!session)return;
 if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){message='Microphone recording is not supported on this device.';draw();return;}
 if(!confirm('Record a 10-second audio sample and send it to AudD for recognition? Provider quota or charges may apply.'))return;
 const user=session.user.id;recognitionBusy=true;recognitionResult=null;message='Checking recognition connection…';draw();
 let stream;
 try{
  const status=await feed({action:'status'});if(!status.configured?.recognition)throw Error('Add AUDD_API_TOKEN in Supabase secrets before recording.');
  if(session?.user.id!==user||!active()||tab!=='shazam')return;
  stream=await navigator.mediaDevices.getUserMedia({audio:true});
  if(session?.user.id!==user||!active()||tab!=='shazam')return;
  message='Listening for 10 seconds…';draw();
  const chunks=[];recorder=new MediaRecorder(stream);
  const blob=await new Promise((resolve,reject)=>{const rec=recorder;let timer;rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};rec.onstop=()=>{clearTimeout(timer);resolve(new Blob(chunks,{type:rec.mimeType||'audio/webm'}));};rec.onerror=()=>{clearTimeout(timer);reject(Error('Recording failed.'));};rec.start();timer=setTimeout(()=>{if(rec.state!=='inactive')rec.stop();},10000);});
  stream.getTracks().forEach(t=>t.stop());stream=null;
  if(session?.user.id!==user||!active()||tab!=='shazam')return;
  await refresh();if(session?.user.id!==user)return;
  const form=new FormData();form.append('file',blob,blob.type.includes('mp4')?'sample.m4a':'sample.webm');
  message='Identifying music…';draw();
  const res=await fetch(URLBASE+'/functions/v1/livy-intelligence-feeds',{method:'POST',headers:{apikey:API,Authorization:'Bearer '+session.access_token},body:form,signal:AbortSignal.timeout(30000)});
  const result=await res.json();if(!res.ok)throw Error(result.error||'Recognition unavailable.');
  if(session?.user.id!==user)return;
  recognitionResult=result.match||null;message=recognitionResult?'Match found. Save it to your discovery inbox.':'No match found. Try a clearer music sample.';
 }catch(e){message=e.message;}finally{stream?.getTracks().forEach(t=>t.stop());recognitionBusy=false;recorder=null;if(active())draw();}
}
const records=d=>Array.isArray(d.musicDiscoveryInbox)?d.musicDiscoveryInbox:[];
const snapshots=d=>Array.isArray(d.musicChartSnapshots)?d.musicChartSnapshots:[];
function safeUrl(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function save(d){if(!session||conflict)throw Error('Sign in and resolve any sync conflict before saving.');validate(d);if(!commit(d))throw Error('Unable to save.');}
function addDiscovery(d,item){
 const list=d.musicDiscoveryInbox||(d.musicDiscoveryInbox=[]);
 const title=String(item.title||'').trim(),artist=String(item.artist||'').trim();
 if(!title||!artist)throw Error('Enter the song and artist names.');
 const old=list.find(x=>norm(x.title)===norm(title)&&norm(x.artist)===norm(artist));
 if(old){old.sources=[...new Set([...(old.sources||[old.source]),item.source].filter(Boolean))];old.sourceUrl=old.sourceUrl||safeUrl(item.url);return old;}
 const r={id:uid(),title,artist,category:categories.includes(item.category)?item.category:'To add to WMA',status:'pending',source:item.source,sources:[item.source],sourceUrl:safeUrl(item.url),dateAdded:today(),notes:String(item.notes||'').slice(0,1000),genre:String(item.genre||''),artwork:'',appleTrackId:'',appleCollectionId:'',releaseDate:''};
 list.push(r);log(d,'Added','discovery',title+' — '+artist,'Source: '+item.source);return r;
}
function findCatalogue(item){const a=db.artists.filter(x=>norm(x.name)===norm(item.artist));const ids=new Set(a.map(x=>x.id));const releases=db.releases.filter(r=>ids.has(r.artistId));const relIds=new Set(releases.map(r=>r.id));const track=db.songs.find(s=>item.appleTrackId&&String(s.appleTrackId||'')===String(item.appleTrackId))||db.songs.find(s=>relIds.has(s.releaseId)&&norm(s.title)===norm(item.title));return track?{track,release:db.releases.find(r=>r.id===track.releaseId)}:null;}
function splitCSV(line,delimiter){if(delimiter==='\t')return line.split('\t');const cells=[];let text='',quoted=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){text+='"';i++;}else quoted=!quoted;}else if(c===delimiter&&!quoted){cells.push(text);text='';}else text+=c;}if(quoted)throw Error('Unclosed quote in CSV.');cells.push(text);return cells;}
function parseChart(text){
 const lines=String(text||'').replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(x=>x.trim());if(!lines.length)throw Error('Paste chart rows or choose a CSV file.');
 const delimiter=lines[0].includes('\t')?'\t':',',head=splitCSV(lines[0],delimiter).map(norm);
 const find=(...names)=>head.findIndex(h=>names.includes(h));
 const ti=find('title','song','track','track name','song name','track_name'),ai=find('artist','artists','artist name','artist_name'),ri=find('rank','position','chart rank'),ui=find('url','link','track url','video url');
 if(ti<0||ai<0)throw Error('CSV header needs title and artist columns. Optional: rank and url.');
 const rows=[];for(const line of lines.slice(1,501)){const cells=splitCSV(line,delimiter),title=String(cells[ti]||'').trim(),artist=String(cells[ai]||'').trim(),rank=Number(cells[ri]);if(!title||!artist)continue;rows.push({title,artist,rank:Number.isInteger(rank)&&rank>0?rank:null,url:safeUrl(cells[ui])});}
 if(!rows.length)throw Error('No valid song rows found.');return rows;
}
function chartSnapshot(){return snapshots(db).filter(x=>x.source===tab&&x.country===country).sort((a,b)=>String(b.checkedAt).localeCompare(String(a.checkedAt)))[0];}
function persistChart(rows,source,region,date,kind){
 const d=clone(),list=d.musicChartSnapshots||(d.musicChartSnapshots=[]);
 const item={id:uid(),source,country:region,date,checkedAt:new Date().toISOString(),kind,rows};
 d.musicChartSnapshots=list.filter(x=>!(x.source===source&&x.country===region&&x.date===date));d.musicChartSnapshots.push(item);save(d);
 return item;
}
async function fetchApple(){
 if(chartBusy)return;chartBusy=true;message='Loading Apple Music chart…';draw();
 const user=session?.user.id,region=country;
 try{await refresh();const response=await request('/functions/v1/livy-ai',{method:'POST',body:JSON.stringify({mode:'charts',country:region})});
 if(session?.user.id!==user)return;
 if(!Array.isArray(response.results)||response.source!=='Apple Marketing Tools RSS'||response.country!==region)throw Error('No verified chart returned for '+countries[region]+'.');
 const rows=response.results.map((x,i)=>({title:String(x.name||''),artist:String(x.artistName||''),rank:Number(x.rank)||i+1,url:safeUrl(x.url),artwork:safeUrl(x.artworkUrl100||x.artworkUrl)})).filter(x=>x.title&&x.artist);
 if(!rows.length)throw Error('No chart songs returned.');
 persistChart(rows,'apple',region,today(),'Apple Marketing Tools RSS');if(tab==='apple'&&country===region)message=rows.length+' Apple Music chart tracks · '+countries[region]+(response.chartUpdatedAt?' · Source updated '+response.chartUpdatedAt:'');
 }catch(e){if(tab==='apple'&&country===region)message='Apple Music '+countries[region]+' unavailable: '+e.message;}finally{chartBusy=false;if(page==='analytics')draw();}
}
function inboxHTML(){const rows=records(db).filter(r=>filter==='all'||r.category===filter);return '<section class="panel"><div class="tools"><h3>Discovery inbox · '+records(db).length+'</h3><select id="miFilter" aria-label="Filter discovery category"><option value="all">All categories</option>'+categories.map(c=>'<option'+(filter===c?' selected':'')+'>'+E(c)+'</option>').join('')+'</select></div>'+
 (rows.length?rows.map(r=>{const found=findCatalogue(r);return '<article class="mi-discovery"><div class="mi-title"><strong>'+E(r.title)+'</strong><small>'+E(r.artist)+' · '+E((r.sources||[r.source]).join(', '))+'</small><small>'+E(r.genre||'Genre unknown')+' · '+E(r.releaseDate||'Release date unknown')+'</small><small>'+E(found?(found.track.uploadStatus==='uploaded'||found.release?.uploadStatus==='uploaded'?'Already uploaded to WMA':'Registered in catalogue'):r.status==='done'?'Reviewed':'Pending review')+'</small></div><div class="tools"><select data-mi-category="'+E(r.id)+'" aria-label="Song category">'+categories.map(c=>'<option'+(r.category===c?' selected':'')+'>'+E(c)+'</option>').join('')+'</select><button data-mi-match="'+E(r.id)+'">Find metadata</button><button data-mi-research="'+E(r.id)+'">Research / add later</button><button data-mi-done="'+E(r.id)+'">'+(r.status==='done'?'Reopen':'Mark reviewed')+'</button>'+(safeUrl(r.sourceUrl)?'<a href="'+E(safeUrl(r.sourceUrl))+'" target="_blank" rel="noopener noreferrer">Source</a>':'')+'</div></article>';}).join(''):'<p class="muted">No saved discoveries in this category.</p>')+'</section>';}
function matchHTML(){if(!matchingId)return '';return '<section class="panel"><h3>Confirm Apple Music match</h3><p>Choose the correct recording. This saves discovery metadata, not an upload confirmation.</p>'+
 (matchBusy?'<p>Searching…</p>':matches.length?matches.map((m,i)=>'<div class="mi-discovery"><div class="mi-title"><strong>'+E(m.trackName)+'</strong><small>'+E(m.artistName)+' · '+E(m.collectionName)+'</small><small>'+E(m.primaryGenreName)+' · '+E(String(m.releaseDate||'').slice(0,10))+'</small></div><button data-mi-choose="'+i+'">Use this match</button></div>').join(''):'<p>No matches returned. Try Research.</p>')+'<button id="miCloseMatch">Close</button></section>';}
function draw(){
 if(page!=='analytics'||!session)return;const user=session.user.id;if(owner!==user){owner=user;matches=[];matchingId='';message='';recognitionResult=null;providerMessage='';chartAttempts.clear();}
 const view=$('view'),snapshot=chartSnapshot(),rows=snapshot?.rows||[];
 view.innerHTML='<div class="mi-hero"><h2>Music Intelligence</h2><p>Discover music, organise trends and prepare your WMA catalogue.</p></div><div class="cards"><div class="metric"><small>Registered tracks</small><strong>'+catalogueTotal()+'</strong></div><div class="metric"><small>Confirmed WMA uploads</small><strong>'+uploadedTotal()+'</strong></div><div class="metric"><small>Saved discoveries</small><strong>'+records(db).length+'</strong></div><div class="metric"><small>To add to WMA</small><strong>'+records(db).filter(r=>r.category==='To add to WMA'&&r.status!=='done').length+'</strong></div></div>'+
 '<div class="tools mi-tabs">'+Object.entries(sources).map(([id,s])=>'<button data-mi-tab="'+id+'" class="'+(tab===id?'primary':'')+'">'+E(s.name)+'</button>').join('')+'</div><div class="tools"><button id="miConnections">Check provider connections</button><small>'+E(providerMessage)+'</small></div><p id="miStatus" role="status" aria-live="polite">'+E(message)+'</p>'+
 (tab==='shazam'?recognitionHTML():
 '<section class="panel"><h3>'+E(sources[tab].name)+'</h3><div class="tools"><label>Territory<select id="miCountry">'+Object.entries(countries).map(([id,name])=>'<option value="'+id+'"'+(country===id?' selected':'')+'>'+E(name)+'</option>').join('')+'</select></label><a href="'+E(sources[tab].url)+'" target="_blank" rel="noopener noreferrer">Open source ↗</a>'+'<button id="miFetchApple" class="primary"'+(chartBusy?' disabled':'')+'>Refresh live feed</button>'+'</div>'+
 (tab==='apple'?'<p class="muted">Most-played songs in the selected country, up to 100 where Apple supplies them. This is not a list restricted to artists of that nationality. Some country feeds may be unavailable.</p>':'<p class="muted">Live results appear here when credentials are configured. YouTube shows popular music videos, not official Top Songs rankings. TikTok covers commercial music only.</p><details><summary>Optional chart import</summary><form id="miImport"><label>Chart date<input name="date" type="date" value="'+today()+'" required></label><label>CSV or TSV file<input id="miFile" type="file" accept=".csv,.tsv,.txt,text/csv"></label><label>Paste chart data<textarea id="miRows" rows="4" placeholder="rank,title,artist,url&#10;1,Song,Artist,https://…"></textarea></label><button class="primary">Import chart snapshot</button></form></details>')+
 (snapshot?'<p>'+E(snapshot.kind)+' · '+E(snapshot.date)+' · '+rows.length+' songs</p><div class="mi-chart">'+rows.map((r,i)=>'<article class="mi-discovery"><span class="mi-rank">'+E(r.rank??'—')+'</span><div class="mi-title"><strong>'+E(r.title)+'</strong><small>'+E(r.artist)+(r.artistIsChannel?' (channel, verify artist)':'')+'</small>'+(r.views?'<small>'+E(r.views)+' video views</small>':'')+'</div><button data-mi-save-chart="'+i+'">Save for later</button>'+(safeUrl(r.url)?'<a href="'+E(safeUrl(r.url))+'" target="_blank" rel="noopener noreferrer">Open</a>':'')+'</article>').join('')+'</div>':'<p>No chart snapshot loaded.</p>')+'</section>')+
 '<section class="panel"><h3>Save a song for later</h3><form id="miSave"><div class="fields"><label>Song title<input name="title" required maxlength="250"></label><label>Artist<input name="artist" required maxlength="250"></label><label>Category<select name="category">'+categories.map(c=>'<option>'+E(c)+'</option>').join('')+'</select></label><label>Source link (optional)<input name="url" type="url"></label><label>Genre (optional)<input name="genre" maxlength="100"></label></div><button class="primary">Save discovery</button></form></section>'+matchHTML()+inboxHTML()+
 '<p class="muted">Streaming figures are not available from these public discovery sources. No estimated totals are displayed.</p>';
 const safeAction=fn=>{try{fn();}catch(e){message=e.message;draw();}};
 view.querySelectorAll('[data-mi-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.miTab;message='';draw();});
 const c=$('miCountry');if(c)c.onchange=()=>{country=c.value;message='';draw();};
 if($('miFetchApple'))$('miFetchApple').onclick=()=>void fetchPlatform(true);
 $('miConnections').onclick=checkProviders;
 if($('miListen'))$('miListen').onclick=listen;
 if($('miSaveMatch'))$('miSaveMatch').onclick=()=>safeAction(()=>{if(!recognitionResult)return;const d=clone(),m=recognitionResult,r=addDiscovery(d,{...m,source:'AudD',category:'To add to WMA'});r.releaseDate=r.releaseDate||m.releaseDate||'';r.artwork=r.artwork||safeUrl(m.artwork);r.appleUrl=r.appleUrl||safeUrl(m.appleUrl);r.genre=r.genre||m.genre||'';save(d);recognitionResult=null;message='Identified song saved to discovery inbox.';draw();});
 if($('miFile'))$('miFile').onchange=async e=>{const file=e.target.files[0];if(file&&file.size<=2000000)$('miRows').value=await file.text();else if(file){message='Maximum import size is 2 MB.';draw();}};
 if($('miImport'))$('miImport').onsubmit=e=>{e.preventDefault();safeAction(()=>{const date=new FormData(e.target).get('date');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today())throw Error('Enter a valid chart date.');const rows=parseChart($('miRows').value);persistChart(rows,tab,country,date,'User-imported chart snapshot');message=rows.length+' chart rows saved.';draw();});};
 $('miSave').onsubmit=e=>{e.preventDefault();safeAction(()=>{const item=Object.fromEntries(new FormData(e.target));const d=clone();addDiscovery(d,{...item,source:sources[tab].name});save(d);message='Discovery saved.';draw();});};
 view.querySelectorAll('[data-mi-save-chart]').forEach(b=>b.onclick=()=>safeAction(()=>{const row=rows[Number(b.dataset.miSaveChart)];if(!row)return;const d=clone();addDiscovery(d,{...row,source:sources[tab].name});save(d);message='Saved '+row.title+' to discovery inbox.';draw();}));
 $('miFilter').onchange=e=>{filter=e.target.value;draw();};
 view.querySelectorAll('[data-mi-category]').forEach(b=>b.onchange=()=>safeAction(()=>{const d=clone(),r=records(d).find(x=>x.id===b.dataset.miCategory);if(r)r.category=b.value;save(d);draw();}));
 view.querySelectorAll('[data-mi-done]').forEach(b=>b.onclick=()=>safeAction(()=>{const d=clone(),r=records(d).find(x=>x.id===b.dataset.miDone);if(r)r.status=r.status==='done'?'pending':'done';save(d);draw();}));
 view.querySelectorAll('[data-mi-research]').forEach(b=>b.onclick=()=>{const r=records(db).find(x=>x.id===b.dataset.miResearch);if(r)window.LivyResearch.openRelease(r.artist,r.title,null);});
 view.querySelectorAll('[data-mi-match]').forEach(b=>b.onclick=()=>void lookup(b.dataset.miMatch));
 if($('miCloseMatch'))$('miCloseMatch').onclick=()=>{matchingId='';matches=[];draw();};
 view.querySelectorAll('[data-mi-choose]').forEach(b=>b.onclick=()=>safeAction(()=>{const m=matches[Number(b.dataset.miChoose)],d=clone(),r=records(d).find(x=>x.id===matchingId);if(!r||!m)return;r.appleTrackId=String(m.trackId||'');r.appleCollectionId=String(m.collectionId||'');r.title=m.trackName;r.artist=m.artistName;r.genre=m.primaryGenreName||r.genre;r.releaseDate=String(m.releaseDate||'').slice(0,10);r.artwork=safeUrl(m.artworkUrl100);r.appleUrl=safeUrl(m.trackViewUrl);r.category=r.category||'To add to WMA';save(d);matchingId='';matches=[];message='Apple Music metadata saved.';draw();}));
}
async function lookup(id){
 if(matchBusy)return;const r=records(db).find(x=>x.id===id);if(!r)return;const user=session?.user.id;matchingId=id;matches=[];matchBusy=true;draw();
 try{const params=new URLSearchParams({term:r.artist+' '+r.title,entity:'song',country:country.toUpperCase(),limit:'15'});const response=await fetch('https://itunes.apple.com/search?'+params,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Apple search returned '+response.status);const data=await response.json();if(session?.user.id!==user)return;matches=(data.results||[]).filter(x=>x.wrapperType==='track'&&x.trackName&&x.artistName).sort((a,b)=>Number(norm(b.trackName)===norm(r.title)&&norm(b.artistName)===norm(r.artist))-Number(norm(a.trackName)===norm(r.title)&&norm(a.artistName)===norm(r.artist)));}catch(e){message='Metadata lookup unavailable: '+e.message;}finally{matchBusy=false;if(page==='analytics')draw();}
}
const originalDraw=draw;draw=function(){originalDraw();if(active()&&session&&!chartBusy&&tab!=='shazam'){const k=session.user.id+':'+tab+':'+country;if(Date.now()-(chartAttempts.get(k)||0)>=900000)void fetchPlatform();}};
window.LivyIntelligence={draw,parseChart,addDiscovery};
})();