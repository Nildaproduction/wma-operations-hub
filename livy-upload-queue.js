/* LIVY: verified Apple Music -> artist upload tasks -> WMA catalogue. */
(() => {
'use strict';
const queueKey='appleMusicQueue', taskPrefix='apple-upload:';
const normTitle=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const cleanTitle=s=>normTitle(s).replace(/\s*[-–]\s*(single|ep)$/i,'').trim();
const items=d=>Array.isArray(d[queueKey])?d[queueKey]:[];
const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))?String(s):'';
const appleURL=s=>{try{const u=new URL(s);return u.protocol==='https:'&&['music.apple.com','itunes.apple.com'].includes(u.hostname)?u.href:''}catch{return ''}};
const artistExists=(d,id)=>d.artists.some(a=>String(a.id)===String(id));
const appleID=s=>/^\d+$/.test(String(s||''))?String(s):'';
function collectionID(r){if(r.appleCollectionId)return String(r.appleCollectionId);try{const u=new URL(r.sourceUrl);if(appleURL(r.sourceUrl)&&u.pathname.includes('/album/'))return u.pathname.split('/').pop().replace(/^id/,'');}catch{}return '';}
function matchingTrackNames(d,r,item){
 const songs=d.songs.filter(s=>s.releaseId===r.id),tracks=item.tracks||[];
 return tracks.length>0&&songs.every(s=>tracks.some(t=>normTitle(t.title)===normTitle(s.title)&&Number(t.number)===Number(s.trackNumber)));
}
function sameEdition(a,b){
 if(a.artistId!==b.artistId||cleanTitle(a.title)!==cleanTitle(b.title))return false;
 if(String(a.id)===String(b.id))return true;
 if(!a.complete||!b.complete||!a.tracks?.length||a.tracks.length!==b.tracks?.length||!a.date||a.date!==b.date)return false;
 return a.tracks.every((t,i)=>normTitle(t.title)===normTitle(b.tracks[i].title)&&Number(t.number)===Number(b.tracks[i].number));
}
function releaseMatch(d,item){
 const candidates=d.releases.filter(r=>r.artistId===item.artistId);
 const exact=candidates.filter(r=>collectionID(r)===String(item.id));
 if(exact.length===1)return exact[0];if(exact.length>1)return null;
 const equivalent=candidates.filter(r=>collectionID(r)&&items(d).some(x=>String(x.id)===collectionID(r)&&sameEdition(x,item)));
 if(equivalent.length===1)return equivalent[0];if(equivalent.length>1)return null;
 // A manually entered date is not authoritative. Only adopt an unlinked record if
 // the artist/title match uniquely and existing tracks and verified dates agree.
 const names=candidates.filter(r=>!collectionID(r)&&cleanTitle(r.title)===cleanTitle(item.title)&&(!r.appleReleaseDate||!item.date||r.appleReleaseDate===item.date));
 if(names.length!==1)return null;
 const r=names[0],songs=d.songs.filter(s=>s.releaseId===r.id);
 if(songs.length&&!matchingTrackNames(d,r,item))return null;
 if(!songs.length&&Number(r.trackCount)>0&&Number(item.count)>0&&Number(r.trackCount)!==Number(item.count))return null;
 return r;
}
function songMatch(d,r,t){
 if(!r)return null;
 const songs=d.songs.filter(s=>s.releaseId===r.id);
 const exact=songs.filter(s=>t.id&&String(s.appleTrackId||'')===String(t.id));
 if(exact.length===1)return exact[0];if(exact.length>1)return null;
 const names=songs.filter(s=>normTitle(s.title)===normTitle(t.title)&&Number(s.trackNumber)===Number(t.number));
 return names.length===1?names[0]:null;
}
function trackDone(d,item,t){const r=releaseMatch(d,item);return !!r&&(r.uploadStatus==='uploaded'||songMatch(d,r,t)?.uploadStatus==='uploaded');}
function outstanding(d,item){
 const r=releaseMatch(d,item);
 if(r?.uploadStatus==='uploaded')return false;
 if(!item.tracks?.length)return true;
 return item.tracks.some(t=>!trackDone(d,item,t))||(!item.complete&&Number(item.count)>item.tracks.length);
}
function groupItems(d,id){return items(d).filter(x=>x.artistId===id&&outstanding(d,x));}
function groupTask(d,id){return d.tasks.find(t=>t.autoKey===taskPrefix+id);}
function reconcileQueue(d){
 for(const item of items(d)){if(!item.date)continue;const r=d.releases.find(r=>r.artistId===item.artistId&&String(r.appleCollectionId||'')===item.id);if(r){r.releaseDate=item.date;r.appleReleaseDate=item.date;const tracks=d.songs.filter(s=>s.releaseId===r.id);for(const s of tracks){if(s.uploadStatus==='uploaded'&&s.uploadDate)s.dateAdded=s.uploadDate;else if(r.uploadStatus!=='uploaded'&&s.uploadStatus!=='uploaded'&&s.dateAdded){s.metadataAddedDate=s.metadataAddedDate||s.dateAdded;s.dateAdded='';}}const dates=tracks.filter(s=>s.uploadStatus==='uploaded'&&s.uploadDate).map(s=>s.uploadDate).sort();if(dates.length||r.uploadDate)r.dateAdded=dates[0]||r.uploadDate;else if(r.uploadStatus!=='uploaded'&&!tracks.some(s=>s.uploadStatus==='uploaded')&&r.dateAdded){r.metadataAddedDate=r.metadataAddedDate||r.dateAdded;r.dateAdded='';}}}
 const ids=new Set(items(d).map(x=>x.artistId));
 for(const t of d.tasks.filter(t=>String(t.autoKey||'').startsWith(taskPrefix)))ids.add(t.autoKey.slice(taskPrefix.length));
 for(const id of ids){
  const a=d.artists.find(a=>a.id===id), remaining=a?groupItems(d,id):[], existing=groupTask(d,id);
  const label=a?'Should add music — '+a.name:'Apple Music upload task';
  if(remaining.length){
   if(!existing)d.tasks.push({id:'auto:'+taskPrefix+id,task:label,autoKey:taskPrefix+id,artistId:id,dateAdded:today(),dueDate:'',priority:'medium',status:'pending',dateCompleted:''});
   else {existing.task=label;existing.status='pending';existing.dateCompleted='';}
   const generic=d.tasks.find(t=>t.autoKey==='zero-upload:'+id);
   if(generic&&generic.status!=='done'){generic.status='done';generic.dateCompleted=today();}
  }else if(existing&&existing.status!=='done'){existing.status='done';existing.dateCompleted=today();log(d,'Completed','tasks',existing.task,'No outstanding discovered Apple Music tracks');}
 }
}
const originalReconcile=reconcileAutoTasks;
reconcileAutoTasks=function(d){originalReconcile(d);reconcileQueue(d);};
function save(d){reconcileQueue(d);validate(d);if(!commit(d))throw Error('Unable to save.');}
function mergeAlbum(d,artistId,appleArtistId,album){
 if(!artistExists(d,artistId)||!appleID(album.id))return;
 const list=d[queueKey]||(d[queueKey]=[]);
 const old=list.find(x=>x.artistId===artistId&&x.id===String(album.id));
 const next={artistId,appleArtistId:String(appleArtistId),id:String(album.id),title:String(album.title||'Untitled'),date:validDate(album.date),kind:String(album.kind||''),count:Number(album.count)||0,url:appleURL(album.url),artwork:album.artwork||'',storefront:album.storefront||'KE'};
 if(old){
  const merged={...old,...next,count:next.count||old.count||0,kind:next.kind&&next.kind!=='Release'?next.kind:old.kind||next.kind,url:next.url||old.url,artwork:next.artwork||old.artwork||'',date:next.date||old.date,storefront:old.storefront||next.storefront};
  if(old.appleArtistId!==next.appleArtistId){merged.tracks=[];merged.complete=false;}
  Object.assign(old,merged);
 }else list.push({...next,tracks:[],complete:false});
}
let verifiedArtists=new Set();
let queueLoading=false,lastRadarCheck=0,queueNotice='',openedArtists=new Set(),openedAlbums=new Set(),loads=new Set();
async function refreshQueue(force=false){
 if(!session||navigator.onLine===false||conflict||queueLoading||typeof loadRadar!=='function'||(!force&&Date.now()-lastRadarCheck<60000))return;
 queueLoading=true;lastRadarCheck=Date.now();const user=session.user.id;
 try{
  const radar=await loadRadar();if(!session||session.user.id!==user||conflict)return;
  const d=clone(),before=JSON.stringify(d);
  const verified=new Map((radar.watchlist||[]).filter(w=>appleID(w.apple)).map(w=>[String(w.catalogue_id),String(w.apple)]));
  d[queueKey]=items(d).filter(x=>verified.get(String(x.artistId))===String(x.appleArtistId)&&artistExists(d,x.artistId));
  verifiedArtists=new Set(verified.keys());
  for(const w of radar.watchlist||[]){
   const a=d.artists.find(x=>String(x.id)===String(w.catalogue_id));
   if(!a||!appleID(w.apple))continue;
   for(const r of radar.releases||[]){
    if(!appleID(r.platform_id)||!((r.sources||[r.source]).some(s=>/apple/i.test(s))))continue;
    if(r.catalogue_id?String(r.catalogue_id)!==String(a.id):normTitle(r.artist)!==normTitle(w.name))continue;
    mergeAlbum(d,a.id,w.apple,{id:r.platform_id,title:r.title,date:r.date,kind:r.kind,url:r.url});
   }
  }
  reconcileQueue(d);if(JSON.stringify(d)!==before)save(d);
  window.LivySuite?.ingest(radar);
  lastRadarCheck=Date.now();
 }catch(e){queueNotice='Apple Music task refresh: '+e.message;}
 finally{queueLoading=false;if(session?.user.id===user){if(page==='tasks'||page==='artist')render();if($('briefing')?.open)drawBriefControls();}}
}
async function scanArtist(id,button){
 if(!session||conflict)throw Error('Sign in and resolve sync conflicts first.');
 const user=session.user.id, radar=await loadRadar();
 const w=(radar.watchlist||[]).find(x=>String(x.catalogue_id)===String(id)&&appleID(x.apple));
 if(!w)throw Error('Verify this artist’s Apple Music profile in Release Radar first.');
 if(button){button.disabled=true;button.textContent='Checking Apple Music…';}
 try{
  discographyCache.delete(String(w.apple));
  const result=await loadArtistDiscography(w);
  if(!session||session.user.id!==user||conflict)return;
  if(result.failures.length===2)throw Error(result.failures.join(' · '));
  const d=clone();
  for(const r of result.items)mergeAlbum(d,id,w.apple,{...r,count:r.tracks,kind:r.tracks===1?'Single':r.kind});
  save(d);openedArtists.add(id);
  queueNotice=result.items.length+' available Apple Music releases checked. '+(result.failures.length?result.failures.join(' · '):'')+(result.limited?' Results may be incomplete.':'');
  render();
 }finally{if(button?.isConnected){button.disabled=false;button.textContent='Refresh Apple Music catalogue';}}
}
async function fetchTracks(item){
 const key=item.artistId+':'+item.id;if(loads.has(key))return;
 loads.add(key);const user=session?.user.id;openedAlbums.add(key);
 try{
  if(!user||conflict)throw Error('Sign in and resolve sync conflicts first.');
  let rows=[], errors=[];
  for(const country of [...new Set([item.storefront||'KE','US','KE'])]){
   try{
    const result=await appleLookup({id:item.id,entity:'song',country,limit:200});
    const album=result.find(r=>String(r.collectionId)===item.id&&r.wrapperType==='collection');
    if(!album||String(album.artistId)!==String(item.appleArtistId))throw Error('Release does not match the verified artist');
    rows=result;break;
   }catch(e){errors.push(e.message);}
  }
  if(!rows.length)throw Error(errors.join(' · ')||'No tracks returned');
  if(!session||session.user.id!==user||conflict)return;
  const album=rows.find(r=>String(r.collectionId)===item.id&&r.wrapperType==='collection');
  const raw=rows.filter(r=>r.wrapperType==='track'&&String(r.collectionId)===item.id&&r.trackName&&appleID(r.trackId));
  const tracks=[...new Map(raw.map(r=>[String(r.trackId),r])).values()].sort((a,b)=>Number(a.discNumber||1)-Number(b.discNumber||1)||Number(a.trackNumber||0)-Number(b.trackNumber||0)).map((r,i)=>({id:String(r.trackId),title:String(r.trackName),number:i+1,credits:String(r.artistName||''),url:appleURL(r.trackViewUrl)}));
  if(!tracks.length)throw Error('Apple Music did not return a track list.');
  const d=clone(),target=items(d).find(x=>x.artistId===item.artistId&&x.id===item.id);
  if(!target||target.appleArtistId!==item.appleArtistId)return;
  target.artwork=album.artworkUrl100||target.artwork||'';target.tracks=tracks;target.count=Math.max(Number(album.trackCount)||0,tracks.length);target.complete=tracks.length>=target.count;
  target.title=String(album.collectionName||target.title);target.url=appleURL(album.collectionViewUrl)||target.url;target.date=validDate(String(album.releaseDate||'').slice(0,10))||target.date;
  if(/[-–]\s*EP$/i.test(target.title))target.kind='EP';else if(/[-–]\s*Single$/i.test(target.title)||target.count===1)target.kind='Single';else if(!/^(single|ep|album)$/i.test(target.kind))target.kind='Album';
  save(d);queueNotice=target.complete?'Track list loaded.':'Partial track list; refresh before completing the release.';
 }catch(e){queueNotice='Track list unavailable: '+e.message;}
 finally{loads.delete(key);if(session?.user.id===user&&(page==='tasks'||page==='artist'))render();}
}
function markDone(artistId,albumId,trackId){
 if(!session)throw Error('Sign in before confirming an upload.');
 if(conflict)throw Error('Sync conflict: export a JSON backup and resolve the conflict before confirming uploads.');
 const d=clone(),item=items(d).find(x=>x.artistId===artistId&&x.id===albumId),t=item?.tracks?.find(x=>x.id===trackId);
 if(!item||!t||!artistExists(d,artistId))throw Error('Track is no longer available. Refresh the catalogue.');
 if(trackDone(d,item,t)){queueNotice=t.title+' is already recorded as uploaded.';render();return;}
 let r=releaseMatch(d,item);
 if(!r){
  if(d.releases.some(x=>x.artistId===artistId&&cleanTitle(x.title)===cleanTitle(item.title)))throw Error('A similar release already exists. Review its title, date and source before recording this track.');
  const type=window.LivyCatalogueBrowser?window.LivyCatalogueBrowser.releaseCategory(item.title,item.count||item.tracks.length,d.artists.find(a=>a.id===artistId)?.name,/^ep$/i.test(item.kind)?'EP':/^single$/i.test(item.kind)?'single':'album'):/^ep$/i.test(item.kind)?'EP':/^single$/i.test(item.kind)?'single':'album';
  r={id:uid(),artistId,title:item.title.replace(/\s*[-–]\s*(single|ep)$/i,''),type,releaseDate:item.date||'',status:'uploading',dateAdded:today(),trackCount:Math.max(item.count||1,item.tracks.length),uploadStatus:'not uploaded',uploadDate:'',appleCollectionId:item.id,sourceUrl:item.url||''};
  d.releases.push(r);log(d,'Added','releases',r.title,'From verified Apple Music catalogue');
 }else{r.appleCollectionId=r.appleCollectionId||item.id;r.sourceUrl=r.sourceUrl||item.url||'';r.trackCount=Math.max(trackCount(r,d),item.count||0,item.tracks.length);}
 if(window.LivyCatalogueBrowser)r.type=window.LivyCatalogueBrowser.releaseCategory(item.title,item.count||item.tracks.length,d.artists.find(a=>a.id===artistId)?.name,r.type);
 if(item.date){r.releaseDate=item.date;r.appleReleaseDate=item.date;}
 let s=songMatch(d,r,t);
 if(!s){
  if(d.songs.some(x=>x.releaseId===r.id&&Number(x.trackNumber)===t.number))throw Error('A song already occupies this track number. Review the existing release before adding another.');
  s={id:uid(),releaseId:r.id,title:t.title,trackNumber:t.number,features:'',creditedArtists:t.credits,dateAdded:today(),appleTrackId:t.id,sourceUrl:t.url||''};
  d.songs.push(s);
 }
 s.appleTrackId=s.appleTrackId||t.id;s.sourceUrl=s.sourceUrl||t.url||'';s.uploadStatus='uploaded';s.uploadDate=today();s.dateAdded=s.uploadDate;
 const dates=d.songs.filter(s=>s.releaseId===r.id&&s.uploadStatus==='uploaded'&&s.uploadDate).map(s=>s.uploadDate).sort();r.dateAdded=dates[0]||today();
 const full=item.complete&&item.tracks.length>=Number(r.trackCount)&&item.tracks.every(t=>songMatch(d,r,t)?.uploadStatus==='uploaded');
 r.uploadStatus=full?'uploaded':'not uploaded';r.uploadDate=full?today():'';if(full)r.status='live';
 const a=d.artists.find(a=>a.id===artistId);if(a.status==='contacted'||a.status==='profile created')a.status='uploading';
 log(d,'Completed','songs',s.title,'Manually confirmed added to WMA · Apple Music track '+t.id);
 reconcileAutoTasks(d);weeklyFollowups(d);save(d);queueNotice='✓ '+s.title+' saved to Songs and Releases. '+(full?'Release complete.':'Remaining tracks stay pending.')+' Syncing changes…';render();if($('briefing')?.open)drawBriefControls();
}
function albumMarkup(item){
 const key=item.artistId+':'+item.id,pending=(item.tracks||[]).filter(t=>!trackDone(db,item,t));
 return '<details class="panel" data-upload-album="'+esc(key)+'"'+(openedAlbums.has(key)?' open':'')+'><summary><strong>'+esc(item.title)+'</strong> · '+esc(item.kind||'Release')+' · '+(item.tracks?.length?pending.length+' pending tracks':'track list not loaded')+'</summary>'+
 (item.url?'<p><a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">Open Apple Music release</a></p>':'')+
 '<button type="button" data-upload-tracks="'+esc(key)+'"'+(loads.has(key)?' disabled':'')+'>'+(loads.has(key)?'Loading…':item.tracks?.length?'Refresh track list':'Load songs')+'</button>'+
 (item.tracks?.length?'<p class="muted">'+(item.complete?'':'Partial track list. ')+(item.tracks.length-pending.length)+' of '+item.tracks.length+' loaded tracks recorded as added.</p>'+pending.map(t=>'<div class="panel"><strong>'+esc(t.title)+'</strong><p class="muted">Track '+t.number+' · '+esc(t.credits)+'</p>'+(t.url?'<a href="'+esc(t.url)+'" target="_blank" rel="noopener noreferrer">Apple Music</a> ':'')+'<button type="button" class="primary" data-upload-done="'+esc(key+':'+t.id)+'">Done · Added to WMA</button><p data-upload-feedback="'+esc(key+':'+t.id)+'" role="status" aria-live="polite"></p></div>').join(''):'<p>Load the track list to confirm individual songs.</p>')+'</details>';
}
function groupMarkup(id){
 const a=db.artists.find(x=>x.id===id),remaining=groupItems(db,id);
 if(!a)return '';
 return '<details class="panel" data-upload-artist="'+esc(id)+'"'+(openedArtists.has(id)?' open':'')+'><summary><strong>'+esc(a.name)+'</strong> · '+remaining.length+' releases to review</summary><p><button type="button" data-upload-scan="'+esc(id)+'">Refresh Apple Music catalogue</button></p>'+
 (remaining.length?remaining.map(albumMarkup).join(''):'<p>No outstanding tracks from the discovered catalogue.</p>')+'</details>';
}
function drawQueue(){
 const view=$('view');if(!view||!session||!['tasks','artist'].includes(page))return;
 const section=document.createElement('section');section.id='uploadQueuePanel';section.className='panel';
 const groups=db.artists.filter(a=>groupItems(db,a.id).length).map(a=>a.id);
 const unscanned=db.artists.filter(a=>verifiedArtists.has(String(a.id))&&!items(db).some(x=>x.artistId===a.id));
 const markup=page==='artist'?groupMarkup(selected):groups.map(groupMarkup).join('');
 section.innerHTML='<h3>Should add music</h3><p class="muted">Verified Apple Music catalogue. Mark Done only after actually adding the song to WMA; metadata is saved, not audio uploaded.</p><div class="tools"><button type="button" data-upload-refresh>Refresh detected releases</button></div><p role="status" aria-live="polite">'+esc(queueNotice)+'</p>'+(markup||'<p>No outstanding discovered releases.</p>')+(page==='tasks'&&unscanned.length?'<h4>Verified artists awaiting catalogue check</h4>'+unscanned.map(a=>'<p>'+esc(a.name)+' <button data-upload-scan="'+esc(a.id)+'">Refresh Apple Music catalogue</button></p>').join(''):'');
 view.prepend(section);
 section.querySelectorAll('[data-upload-artist]').forEach(el=>el.ontoggle=()=>{if(el.open)openedArtists.add(el.dataset.uploadArtist);else openedArtists.delete(el.dataset.uploadArtist);});
 section.querySelectorAll('[data-upload-album]').forEach(el=>el.ontoggle=()=>{const key=el.dataset.uploadAlbum;if(el.open){openedAlbums.add(key);const [id,album]=key.split(':');const item=items(db).find(x=>x.artistId===id&&x.id===album);if(item&&!item.tracks?.length&&!loads.has(key))void fetchTracks(item);}else openedAlbums.delete(key);});
 section.onclick=async e=>{
  const b=e.target.closest('button');if(!b)return;
  try{
   if(b.hasAttribute('data-upload-refresh')){b.disabled=true;await refreshQueue(true);}
   if(b.dataset.uploadScan)await scanArtist(b.dataset.uploadScan,b);
   if(b.dataset.uploadTracks){const [id,album]=b.dataset.uploadTracks.split(':');const item=items(db).find(x=>x.artistId===id&&x.id===album);if(item)await fetchTracks(item);}
   if(b.dataset.uploadDone){const [id,album,track]=b.dataset.uploadDone.split(':');b.disabled=true;b.textContent='Saving…';try{markDone(id,album,track);}catch(error){queueNotice=error.message;const feedback=b.parentElement.querySelector('[data-upload-feedback]');if(feedback)feedback.textContent='Not saved: '+error.message;const notice=section.querySelector('[role=status]');if(notice)notice.textContent=queueNotice;}finally{if(b.isConnected){b.disabled=false;b.textContent='Done · Added to WMA';}}}
  }catch(error){queueNotice=error.message;render();}
 };
 if(page==='tasks'){
  view.querySelectorAll('button[data-action="done"][data-type="tasks"]').forEach(b=>{const t=db.tasks.find(t=>t.id===b.dataset.id);if(t&&String(t.autoKey||'').startsWith(taskPrefix)){b.textContent='Open songs';b.dataset.action='upload-group';}});
 }
}
const oldRender=render;
render=function(){oldRender();drawQueue();if(session&&['tasks','artist'].includes(page))void refreshQueue();};
function openGroup(id){
 openedArtists.add(id);if($('briefing')?.open)$('briefing').close();page='tasks';query='';render();
 document.querySelector('[data-upload-artist="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'start'});
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-action="upload-group"],[data-action="done"][data-type="tasks"]');
 if(!b)return;const t=db.tasks.find(t=>t.id===b.dataset.id);
 if(!t||!String(t.autoKey||'').startsWith(taskPrefix))return;
 e.preventDefault();e.stopImmediatePropagation();openGroup(t.autoKey.slice(taskPrefix.length));
},true);
function drawBriefControls(){
 const c=$('briefContent');if(!c||!session)return;
 const tasks=db.tasks.filter(t=>t.status!=='done').sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
 const summary=c.querySelector('p');if(summary)summary.textContent='You have '+tasks.length+' pending tasks, '+tasks.filter(t=>t.dueDate&&t.dueDate<=today()).length+' due today or earlier. '+catalogueTotal()+' registered tracks · '+uploadedTotal()+' marked as uploaded.';
 const previous=c.querySelector('ul');if(previous)previous.remove();
 const old=c.querySelector('#briefTaskActions');if(old)old.remove();
 const panel=document.createElement('div');panel.id='briefTaskActions';
 panel.innerHTML=tasks.map(t=>'<div class="panel"><strong>'+esc(t.task)+'</strong><p class="muted">'+esc(t.dueDate||'No due date')+'</p><button class="primary" data-brief-task="'+esc(t.id)+'">'+(String(t.autoKey||'').startsWith(taskPrefix)?'Open songs':'Done')+'</button></div>').join('')||'<p>No pending tasks.</p>';
 c.append(panel);panel.onclick=e=>{const b=e.target.closest('[data-brief-task]');if(!b)return;const t=db.tasks.find(x=>x.id===b.dataset.briefTask);if(!t||t.status==='done')return;if(String(t.autoKey||'').startsWith(taskPrefix)){openGroup(t.autoKey.slice(taskPrefix.length));return;}if(conflict){alert('Resolve sync conflict first.');return;}const d=clone(),r=d.tasks.find(x=>x.id===t.id);r.status='done';r.dateCompleted=today();log(d,'Completed','tasks',r.task,'Completed from daily briefing');if(commit(d)){oldBrief(false);drawBriefControls();render();}};
 briefingText='Welcome back, Livingstone. '+(summary?.textContent||'')+' '+tasks.map(t=>t.task).join('. ');
}
const oldBrief=openBrief;
openBrief=function(auto=false){oldBrief(false);drawBriefControls();if(auto&&$('briefAuto').checked)speakBrief();void refreshQueue();};
setInterval(()=>{if(session&&!conflict)void refreshQueue();},60000);
async function addRecent(watch,albums){
 if(!session||conflict)throw Error('Resolve sync conflicts before saving discoveries.');
 const user=session.user.id,radar=await loadRadar();
 if(session?.user.id!==user||conflict)throw Error('Workspace changed; retry.');
 const verified=(radar.watchlist||[]).find(x=>String(x.catalogue_id)===String(watch.catalogue_id)&&String(x.apple)===String(watch.apple));
 if(!verified)throw Error('The verified artist profile changed. Reopen Release Radar.');
 const d=clone(),before=JSON.stringify(d);
 for(const album of albums)mergeAlbum(d,String(watch.catalogue_id),String(watch.apple),{...album,count:album.tracks,kind:album.tracks===1?'Single':album.kind});
 reconcileQueue(d);
 if(JSON.stringify(d)!==before)save(d);
 window.LivySuite?.ingest(radar);
 return albums.length;
}
window.LivyUploadQueue={refresh:()=>refreshQueue(true),addRecent,openGroup,openRelease:(id,album)=>{openedAlbums.add(id+':'+album);openGroup(id);const item=items(db).find(x=>x.artistId===id&&x.id===album);if(item&&!item.tracks?.length&&navigator.onLine!==false)void fetchTracks(item);}};
})();