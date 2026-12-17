/* LIVY Music Intelligence: chart snapshots and a persistent discovery inbox. */
(()=>{
'use strict';
const E=x=>esc(String(x??'')), norm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const sources={
 apple:{name:'Apple Music',url:'https://music.apple.com/ke/new'},
 youtube:{name:'YouTube Charts',url:'https://charts.youtube.com/'},
 tiktok:{name:'TikTok trending sounds',url:'https://ads.tiktok.com/business/creativecenter/'},
 shazam:{name:'LIVY Listen',url:'https://www.shazam.com/'}
};
const countries={"ke":"Kenya","tz":"Tanzania","ug":"Uganda","rw":"Rwanda","bi":"Burundi","cd":"DR Congo","cm":"Cameroon","ci":"Côte d’Ivoire","bj":"Benin","za":"South Africa","ng":"Nigeria","gh":"Ghana","sn":"Senegal","ao":"Angola","zm":"Zambia","zw":"Zimbabwe","mz":"Mozambique","bw":"Botswana","na":"Namibia","mu":"Mauritius","eg":"Egypt","ma":"Morocco","fr":"France","gb":"United Kingdom","us":"United States"};
const categories=['To be reviewed','To add to WMA','Research artist','Playlist candidate','Trending sound','Already in catalogue','Not suitable'];
let tab=window.LIVY_LISTEN_ONLY?'shazam':'apple',country='ke',filter='all',message='',chartBusy=false,matchBusy=false,matches=[],matchingId='',owner='';
let recognitionBusy=false,recognitionResult=null,providerMessage='',lastAuto='',chartAttempts=new Map(),recorder=null;
const active=()=>page==='analytics';
const feed=async payload=>{await refresh();return request('/functions/v1/livy-intelligence-feeds',{method:'POST',body:JSON.stringify(payload)});};
async function fetchPlatform(force=false){
 if(!active()||!session||chartBusy||!['apple','youtube','tiktok'].includes(tab))return;
 if(navigator.onLine===false){message='Offline · showing saved charts. Live retrieval resumes online.';originalDraw();return;}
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
let captureJob=null, latestSample='', recognitionState=null;
function chosenMode(){return window.LivyNativeCapture?.available?'native':'mic';}
function recognitionUpdate(event){if(!session||event.user!==session.user.id||event.id!==latestSample)return;recognitionState=event;message=event.text||'';if(active()&&tab==='shazam'){if(captureJob){const el=$('miRecognitionMessage');if(el)el.textContent=message;const title=$('miRecognitionTitle');if(title&&event.status==='matching')title.textContent='Listening and matching…';}else originalDraw();}}
function livyRecognitionLogo(){
 return '<svg viewBox="0 0 120 120" width="104" height="104" aria-hidden="true" focusable="false"><circle cx="60" cy="60" r="53" fill="none" stroke="currentColor" opacity=".18" stroke-width="1.5"/><circle cx="60" cy="60" r="43" fill="none" stroke="currentColor" opacity=".38" stroke-width="1.5"/><circle cx="60" cy="60" r="33" fill="none" stroke="currentColor" opacity=".75" stroke-width="1.5"/><path d="M46 40 V79 H73" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M77 45v14 M87 40v24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><circle cx="60" cy="7" r="3" fill="currentColor"/><circle cx="103" cy="60" r="3" fill="currentColor"/></svg>';
}
function recognitionHTML(){
 const mode=chosenMode(),job=captureJob,listening=recognitionBusy&&job;
 const stage=listening?(job.stage||'permission'):'idle';
 const matching=!listening&&recognitionState?.status==='matching';
 const title=listening?(stage==='recording'?(job.section>1?'Listening and matching…':'Listening to music around you…'):stage==='matching'?'Comparing your recordings…':'Starting audio input…'):matching?'Finding your song…':recognitionState?.status==='identified'?'Song identified':recognitionState?.status==='unidentified'?'No match found':'Tap to identify music';
 const pct=Math.min(100,Math.round((job?.seconds||0)/30*100));
 const currentMatch=(db.livyTracked||[]).find(r=>r.id===(recognitionState?.id||recognitionState?.match?.id)&&r.status==='identified')||recognitionState?.match;
 return '<section class="panel mi-recognition mi-recognition-v2"><div class="mi-recognition-head"><small class="mi-recognition-brand">LIVY LISTEN</small><h3 id="miRecognitionTitle">'+E(title)+'</h3></div><div class="mi-orbit '+(listening||matching?'mi-orbit-active':'')+'"><button type="button" id="miIdentify" class="mi-identify" aria-label="'+(listening?'Stop recognition':'Identify music with LIVY')+'">'+livyRecognitionLogo()+'</button></div>'+
 '<p class="mi-recognition-caption">'+(listening?'Tap again to cancel':matching?'Matching your audio':navigator.onLine===false?'Offline · record now, identify later':'Listen to music around you')+'</p>'+
 (listening?'<div class="mi-live-meter"><small id="miInputLabel">'+E('Listening…')+'</small><small id="miCaptureTime">'+E(stage==='recording'?Math.floor(job.seconds||0)+' sec · section '+(job.section||1)+' of 3':stage==='matching'?'Comparing recorded sections':'Waiting for permission')+'</small><progress id="miCaptureProgress" max="100" value="'+pct+'"></progress></div>':'')+
 '<p id="miRecognitionMessage" role="status" aria-live="polite">'+E(message||'')+'</p>'+
 (recognitionState?.status==='identified'&&currentMatch?'<div class="mi-track-card mi-current-match"><div class="mi-track-main">'+window.LivyTrackMetadata.coverHTML(currentMatch)+'<div class="mi-title"><strong>'+E(currentMatch.title)+'</strong><small>'+E(currentMatch.artist)+'</small><small>'+E(recognitionState.evidence>=2?'Matched across two sections · Tracked':'Saved to Tracked · review available')+'</small></div></div>'+window.LivyTrackMetadata.linksHTML(currentMatch)+'<button data-mi-review-tracked="'+E(recognitionState.discoveryId||'')+'">Review</button></div>':'')+
 (!listening&&!window.LIVY_LISTEN_ONLY?'<a class="mi-mobile-link" href="./index.html?listen=1">Open standalone LIVY Listen</a>':'')+
 '<small class="muted">Starts checking after 10 seconds and listens for up to 30 seconds. Up to three recognition requests per tap. Offline samples are checked when you reconnect. Powered by AudD.</small></section>'+(window.LivyAudioQueue?.html()||'');
}
// LIVY Listen classic: the original browser-native MediaRecorder path.
function stopCapture(job){
 if(!job)return;job.cancelled=true;job.stop?.();job.stream?.getTracks().forEach(t=>t.stop());void job.adaptive?.cancel().catch(e=>console.warn('Cancel recognition:',e.message));
}
function captureNative(stream,job){
 return new Promise((resolve,reject)=>{
  let rec,timer,tick,finished=false;const chunks=[];const offset=(job.section-1)*10;
  const tracks=stream.getAudioTracks();const started=Date.now();
  const finish=(error,blob)=>{if(finished)return;finished=true;clearTimeout(timer);clearInterval(tick);job.stop=null;job.stopEarly=null;tracks.forEach(t=>t.removeEventListener('ended',ended));if(error)reject(error);else resolve(blob);};
  const ended=()=>{if(rec?.state!=='inactive'){try{rec.stop();}catch{}}finish(Error('Audio input ended before recording completed.'));};
  try{
   rec=new MediaRecorder(stream);recorder=rec;
   rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   rec.onstop=()=>{if(job.cancelled)return finish(Error('Recognition cancelled.'));if(job.confirmed)return finish(null,null);const blob=new Blob(chunks,{type:rec.mimeType||chunks[0]?.type||'audio/webm'});if(!blob.size)return finish(Error('No audio was recorded.'));finish(null,blob);};
   rec.onerror=()=>finish(Error('Recording failed.'));
   job.stop=()=>{try{if(rec.state!=='inactive')rec.stop();}catch{}finish(Error('Recognition cancelled.'));};
   job.stopEarly=()=>{try{if(rec.state!=='inactive')rec.stop();else finish(null,null);}catch{finish(null,null);}};
   tracks.forEach(t=>t.addEventListener('ended',ended));rec.start();
   tick=setInterval(()=>{job.seconds=offset+Math.min(10,(Date.now()-started)/1000);const time=$('miCaptureTime'),progress=$('miCaptureProgress');if(time)time.textContent=Math.floor(job.seconds)+' sec · section '+job.section+' of 3';if(progress)progress.value=Math.round(job.seconds/30*100);},200);
   timer=setTimeout(()=>{try{if(rec.state!=='inactive')rec.stop();else finish(Error('Recording stopped unexpectedly.'));}catch(e){finish(e);}},10000);
  }catch(e){finish(e);}
 });
}
async function listen(mode='mic'){
 if(recognitionBusy||!session)return;
 if(window.LivyNativeCapture?.available)return listenMobile();
 const devices=navigator.mediaDevices;
 if(typeof MediaRecorder==='undefined'||(mode==='computer'?!devices?.getDisplayMedia:!devices?.getUserMedia)){message='Audio recording is unavailable in this browser.';draw();return;}
 const user=session.user.id,job={cancelled:false,stream:null,stop:null,stage:'permission',seconds:0,section:1,confirmed:false,adaptive:null};
 captureJob=job;recognitionBusy=true;recognitionResult=null;recognitionState=null;latestSample='';message=mode==='computer'?'Choose a tab or screen and enable audio sharing.':'Starting microphone…';
 let stream;
 const valid=()=>!job.cancelled&&session?.user.id===user&&active()&&tab==='shazam';
 try{
  stopVoice();window.LivySuite?.stopAmbience();
  // Original microphone settings. No custom audio session, resampling or amplification.
  const pending=mode==='computer'?devices.getDisplayMedia({video:true,audio:true}):devices.getUserMedia({audio:true});
  draw();stream=await pending;job.stream=stream;if(!valid())return;
  const tracks=stream.getAudioTracks();if(!tracks.length)throw Error('No audio input received. Check the microphone or shared audio.');
  job.inputLabel='Listening…';
  job.stage='recording';message='Keep the music playing.';draw();
  latestSample=uid();recognitionState={id:latestSample,status:'matching'};
  job.adaptive=await window.LivyAudioQueue.startAdaptive(user,latestSample,()=>{job.confirmed=true;job.stopEarly?.();});
  if(!valid()){await job.adaptive.cancel();return;}
  const audioStream=new MediaStream(tracks);
  for(let section=1;section<=3;section++){
   if(!valid()||job.confirmed)break;
   job.section=section;job.stage='recording';draw();
   const blob=await captureNative(audioStream,job);
   if(!valid()||job.confirmed||!blob)break;
   if(blob.size>2000000)throw Error('Recording exceeds the recognition service size limit.');
   await job.adaptive.append(blob);
   if(!valid()||job.confirmed)break;
  }
  stream.getTracks().forEach(t=>t.stop());job.stream=null;stream=null;
  if(!valid())return;
  job.stage='matching';message=navigator.onLine===false?'Recordings saved offline.':'Comparing recorded sections…';draw();
  await job.adaptive.finish();
 }catch(e){if(!job.cancelled){message=e.name==='NotAllowedError'?'Microphone permission denied or cancelled. Allow access and try again.':e.message;if(job.adaptive)await job.adaptive.finish().catch(()=>{});}}
 finally{stream?.getTracks().forEach(t=>t.stop());recorder=null;if(captureJob===job){captureJob=null;recognitionBusy=false;if(active())draw();}}
}
// Native companion uses the same adaptive queue and authenticated provider path.
async function listenMobile(){
 if(recognitionBusy||!session)return;
 const user=session.user.id,job={cancelled:false,stage:'permission',seconds:0,section:1,confirmed:false,adaptive:null,stop:null};
 captureJob=job;recognitionBusy=true;recognitionState=null;latestSample=uid();message='Starting audio input…';draw();
 let clock=null;
 const valid=()=>!job.cancelled&&session?.user.id===user&&captureJob===job;
 try{
  stopVoice();window.LivySuite?.stopAmbience();
  let task=null;
  job.adaptive=await window.LivyAudioQueue.startAdaptive(user,latestSample,()=>{job.confirmed=true;task?.cancel();});
  if(!valid()){await job.adaptive.cancel();return;}
  recognitionState={id:latestSample,status:'matching'};
  task=window.LivyNativeCapture.start({
   onReady:()=>{if(!valid())return;job.stage='recording';message='Keep the music playing.';const start=Date.now();draw();clock=setInterval(()=>{job.seconds=Math.min(30,(Date.now()-start)/1000);const p=$('miCaptureProgress'),t=$('miCaptureTime');if(p)p.value=job.seconds/30*100;if(t)t.textContent=Math.floor(job.seconds)+' sec';},250);},
   onClip:async blob=>{if(!valid()||job.confirmed)return;await job.adaptive.append(blob);job.section=Math.min(3,job.section+1);}
  });
  job.stop=()=>task.cancel();
  await task.done;
  if(valid()){job.stage='matching';message='Comparing recorded sections…';draw();await job.adaptive.finish();}
 }catch(e){if(!job.cancelled){message=e.message||'Audio input unavailable.';await job.adaptive?.finish().catch(()=>{});}}
 finally{clearInterval(clock);if(captureJob===job){captureJob=null;recognitionBusy=false;if(active())draw();}}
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
 (rows.length?rows.map(r=>{const found=findCatalogue(r);return '<article class="mi-discovery" data-mi-discovery-id="'+E(r.id)+'"><div class="mi-title"><strong>'+E(r.title)+'</strong><small>'+E(r.artist)+' · '+E((r.sources||[r.source]).join(', '))+'</small><small>'+E(r.genre||'Genre unknown')+' · '+E(r.releaseDate||'Release date unknown')+'</small><small>'+E(found?(found.track.uploadStatus==='uploaded'||found.release?.uploadStatus==='uploaded'?'Already uploaded to WMA':'Registered in catalogue'):r.status==='done'?'Reviewed':'Pending review')+'</small></div><div class="tools"><select data-mi-category="'+E(r.id)+'" aria-label="Song category">'+categories.map(c=>'<option'+(r.category===c?' selected':'')+'>'+E(c)+'</option>').join('')+'</select><button data-mi-match="'+E(r.id)+'">Find metadata</button><button data-mi-research="'+E(r.id)+'">Research / add later</button><button data-mi-done="'+E(r.id)+'">'+(r.status==='done'?'Reopen':'Mark reviewed')+'</button>'+(safeUrl(r.sourceUrl)?'<a href="'+E(safeUrl(r.sourceUrl))+'" target="_blank" rel="noopener noreferrer">Source</a>':'')+'</div></article>';}).join(''):'<p class="muted">No saved discoveries in this category.</p>')+'</section>';}
function matchHTML(){if(!matchingId)return '';return '<section class="panel"><h3>Confirm Apple Music match</h3><p>Choose the correct recording. This saves discovery metadata, not an upload confirmation.</p>'+
 (matchBusy?'<p>Searching…</p>':matches.length?matches.map((m,i)=>'<div class="mi-discovery"><div class="mi-title"><strong>'+E(m.trackName)+'</strong><small>'+E(m.artistName)+' · '+E(m.collectionName)+'</small><small>'+E(m.primaryGenreName)+' · '+E(String(m.releaseDate||'').slice(0,10))+'</small></div><button data-mi-choose="'+i+'">Use this match</button></div>').join(''):'<p>No matches returned. Try Research.</p>')+'<button id="miCloseMatch">Close</button></section>';}
function draw(){
 if(page!=='analytics'||!session)return;const user=session.user.id;if(owner!==user){owner=user;matches=[];matchingId='';message='';recognitionResult=null;recognitionState=null;latestSample='';providerMessage='';chartAttempts.clear();}
 const view=$('view'),snapshot=chartSnapshot(),rows=snapshot?.rows||[];
 view.innerHTML='<div class="mi-hero"><h2>Music Intelligence</h2><p>Discover music, organise trends and prepare your WMA catalogue.</p></div><div class="cards"><div class="metric"><small>Registered tracks</small><strong>'+catalogueTotal()+'</strong></div><div class="metric"><small>Confirmed WMA uploads</small><strong>'+uploadedTotal()+'</strong></div><div class="metric"><small>Saved discoveries</small><strong>'+records(db).length+'</strong></div><div class="metric"><small>To add to WMA</small><strong>'+records(db).filter(r=>r.category==='To add to WMA'&&r.status!=='done').length+'</strong></div></div>'+
 '<div class="tools mi-tabs">'+Object.entries(sources).map(([id,s])=>'<button data-mi-tab="'+id+'" class="'+(tab===id?'primary':'')+'">'+E(s.name)+'</button>').join('')+'</div><div class="tools"><button id="miConnections">Check provider connections</button><small>'+E(providerMessage)+'</small></div><p id="miStatus" role="status" aria-live="polite">'+E(tab==='shazam'?'':message)+'</p>'+
 (tab==='shazam'?recognitionHTML():
 '<section class="panel"><h3>'+E(sources[tab].name)+'</h3><div class="tools"><label>Territory<select id="miCountry">'+Object.entries(countries).map(([id,name])=>'<option value="'+id+'"'+(country===id?' selected':'')+'>'+E(name)+'</option>').join('')+'</select></label><a href="'+E(sources[tab].url)+'" target="_blank" rel="noopener noreferrer">Open source ↗</a>'+'<button id="miFetchApple" class="primary"'+(chartBusy?' disabled':'')+'>Refresh live feed</button>'+'</div>'+
 (tab==='apple'?'<p class="muted">Most-played songs in the selected country, up to 100 where Apple supplies them. This is not a list restricted to artists of that nationality. Some country feeds may be unavailable.</p>':'<p class="muted">Live results appear here when credentials are configured. YouTube shows popular music videos, not official Top Songs rankings. TikTok covers commercial music only.</p><details><summary>Optional chart import</summary><form id="miImport"><label>Chart date<input name="date" type="date" value="'+today()+'" required></label><label>CSV or TSV file<input id="miFile" type="file" accept=".csv,.tsv,.txt,text/csv"></label><label>Paste chart data<textarea id="miRows" rows="4" placeholder="rank,title,artist,url&#10;1,Song,Artist,https://…"></textarea></label><button class="primary">Import chart snapshot</button></form></details>')+
 (snapshot?'<p>'+E(snapshot.kind)+' · '+E(snapshot.date)+' · '+rows.length+' songs</p><div class="mi-chart">'+rows.map((r,i)=>'<article class="mi-discovery"><span class="mi-rank">'+E(r.rank??'—')+'</span><div class="mi-title"><strong>'+E(r.title)+'</strong><small>'+E(r.artist)+(r.artistIsChannel?' (channel, verify artist)':'')+'</small>'+(r.views?'<small>'+E(r.views)+' video views</small>':'')+'</div><button data-mi-save-chart="'+i+'">Save for later</button>'+(safeUrl(r.url)?'<a href="'+E(safeUrl(r.url))+'" target="_blank" rel="noopener noreferrer">Open</a>':'')+'</article>').join('')+'</div>':'<p>No chart snapshot loaded.</p>')+'</section>')+
 '<section class="panel"><h3>Save a song for later</h3><form id="miSave"><div class="fields"><label>Song title<input name="title" required maxlength="250"></label><label>Artist<input name="artist" required maxlength="250"></label><label>Category<select name="category">'+categories.map(c=>'<option>'+E(c)+'</option>').join('')+'</select></label><label>Source link (optional)<input name="url" type="url"></label><label>Genre (optional)<input name="genre" maxlength="100"></label></div><button class="primary">Save discovery</button></form></section>'+matchHTML()+inboxHTML()+
 '<p class="muted">Streaming figures are not available from these public discovery sources. No estimated totals are displayed.</p>';
 const safeAction=fn=>{try{fn();}catch(e){message=e.message;draw();}};
 view.querySelectorAll('[data-mi-tab]').forEach(b=>b.onclick=()=>{if(b.dataset.miTab!==tab&&captureJob)stopCapture(captureJob);tab=b.dataset.miTab;message='';draw();if(tab==='shazam')void window.LivyAudioQueue?.update();});
 const c=$('miCountry');if(c)c.onchange=()=>{country=c.value;message='';draw();};
 if($('miFetchApple'))$('miFetchApple').onclick=()=>void fetchPlatform(true);
 $('miConnections').onclick=checkProviders;
 if($('miIdentify'))$('miIdentify').onclick=()=>{if(captureJob){stopCapture(captureJob);message='Recognition cancelled.';draw();}else void listen(chosenMode());};


 if($('miProcessQueue'))$('miProcessQueue').onclick=()=>void window.LivyAudioQueue.process(true);
 view.querySelectorAll('[data-mi-delete-audio]').forEach(b=>b.onclick=()=>void window.LivyAudioQueue.remove(b.dataset.miDeleteAudio));
 view.querySelectorAll('[data-mi-review-tracked]').forEach(b=>b.onclick=()=>openDiscovery(b.dataset.miReviewTracked));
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
 window.LivyTrackMetadata?.bind(view);
 view.querySelectorAll('[data-mi-choose]').forEach(b=>b.onclick=()=>safeAction(()=>{const m=matches[Number(b.dataset.miChoose)],d=clone(),r=records(d).find(x=>x.id===matchingId);if(!r||!m)return;r.appleTrackId=String(m.trackId||'');r.appleCollectionId=String(m.collectionId||'');r.title=m.trackName;r.artist=m.artistName;r.genre=m.primaryGenreName||r.genre;r.releaseDate=String(m.releaseDate||'').slice(0,10);r.artwork=safeUrl(m.artworkUrl100);r.appleUrl=safeUrl(m.trackViewUrl);r.category=r.category||'To add to WMA';save(d);matchingId='';matches=[];message='Apple Music metadata saved.';draw();}));
}
async function lookup(id){
 if(matchBusy)return;const r=records(db).find(x=>x.id===id);if(!r)return;const user=session?.user.id;matchingId=id;matches=[];matchBusy=true;draw();
 try{const params=new URLSearchParams({term:r.artist+' '+r.title,entity:'song',country:country.toUpperCase(),limit:'15'});const response=await fetch('https://itunes.apple.com/search?'+params,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Apple search returned '+response.status);const data=await response.json();if(session?.user.id!==user)return;matches=(data.results||[]).filter(x=>x.wrapperType==='track'&&x.trackName&&x.artistName).sort((a,b)=>Number(norm(b.trackName)===norm(r.title)&&norm(b.artistName)===norm(r.artist))-Number(norm(a.trackName)===norm(r.title)&&norm(a.artistName)===norm(r.artist)));}catch(e){message='Metadata lookup unavailable: '+e.message;}finally{matchBusy=false;if(page==='analytics')draw();}
}
const originalDraw=draw;draw=function(){originalDraw();if(active()&&session&&navigator.onLine!==false&&!chartBusy&&tab!=='shazam'){const k=session.user.id+':'+tab+':'+country;if(Date.now()-(chartAttempts.get(k)||0)>=900000)void fetchPlatform();}};
function focusRecord(selector,key,id){const el=[...$('view').querySelectorAll(selector)].find(x=>x.dataset[key]===id);if(el){el.classList.add('livy-target-highlight');el.scrollIntoView({block:'center',behavior:'smooth'});return true;}return false;}
function openDiscovery(id){page='analytics';tab='shazam';filter='all';query='';render();requestAnimationFrame(()=>focusRecord('[data-mi-discovery-id]','miDiscoveryId',id));}
function openTracked(id=''){page='analytics';tab='shazam';query='';render();if(id){const row=(db.livyTracked||[]).find(x=>x.id===id&&x.status==='identified'&&x.title&&x.artist);if(row){recognitionState={status:row.status,match:row,discoveryId:row.discoveryId};message=row.status==='identified'?'Saved to Tracked.':'No match found.';originalDraw();requestAnimationFrame(()=>focusRecord('[data-mi-tracked-id]','miTrackedId',id));}else requestAnimationFrame(()=>$('miTrackedSection')?.scrollIntoView({block:'start'}));}else requestAnimationFrame(()=>$('miTrackedSection')?.scrollIntoView({block:'start'}));}
window.LivyIntelligence={draw,parseChart,addDiscovery,recognitionUpdate,openDiscovery,refreshTracked:()=>{if(active()&&tab==='shazam'&&!captureJob)originalDraw();},openTracked};
window.addEventListener('online',()=>{if(active()){chartAttempts.clear();draw();}});
$('logout')?.addEventListener('click',()=>{if(captureJob)stopCapture(captureJob);},{capture:true});
window.addEventListener('pagehide',()=>{if(captureJob)stopCapture(captureJob);});
window.addEventListener('offline',()=>{if(active()){message='Offline · saved charts and discoveries remain available.';draw();}});
setInterval(()=>{if(captureJob&&(!active()||!session||session.user.id!==owner||tab!=='shazam'))stopCapture(captureJob);},500);
window.addEventListener('pagehide',()=>stopCapture(captureJob));
})();