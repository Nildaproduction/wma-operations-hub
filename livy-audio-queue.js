/* Device-local recognition queue, automatic retry and cloud metadata. */
(()=>{
'use strict';
let working=false,last=0,cache=[],owner='';
const E=esc, history=()=>Array.isArray(db.livyTracked)?db.livyTracked.filter(r=>r.status==='identified'&&r.title&&r.artist):[];
function sampleName(blob){const type=String(blob?.type||'').toLowerCase();return type.includes('mp4')||type.includes('m4a')?'sample.m4a':type.includes('wav')?'sample.wav':type.includes('ogg')?'sample.ogg':type.includes('mpeg')?'sample.mp3':'sample.webm';}
function open(){return new Promise((resolve,reject)=>{const r=indexedDB.open('livy-offline-listen',1);r.onupgradeneeded=()=>r.result.createObjectStore('samples',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function op(mode,fn){const d=await open();try{return await new Promise((resolve,reject)=>{const tx=d.transaction('samples',mode),r=fn(tx.objectStore('samples'));tx.oncomplete=()=>resolve(r.result);tx.onabort=tx.onerror=()=>reject(tx.error||r.error||Error('Audio storage error'));});}finally{d.close();}}
async function rows(user){return (await op('readonly',s=>s.getAll())).filter(r=>r.user===user);}
async function update(){const user=session?.user.id;if(!user)return;try{const list=await rows(user);if(session?.user.id===user){owner=user;cache=list;window.LivyIntelligence?.refreshTracked();}}catch(e){console.warn('Audio storage:',e.message);}}
async function enqueue(blob,user,id=uid()){if(session?.user.id!==user)throw Error('Account changed.');if((await rows(user)).length>=50)throw Error('Queue full. Process or delete pending recordings.');await op('readwrite',s=>s.put({id,user,createdAt:stamp(),blob,resolved:false,retryAt:0,error:''}));await update();return id;}

// Select a match only from actual provider results; no fabricated scores.
function compareMatches(clips){
 const hits=clips.filter(c=>c.resolved&&c.match?.title&&c.match?.artist);
 const groups=new Map();
 for(const hit of hits){
  const m=hit.match,key=JSON.stringify([norm(m.artist),norm(m.title)]);
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(m);
 }
 const ranked=[...groups.values()].sort((a,b)=>b.length-a.length);
 if(ranked[0]?.length>=2&&ranked[0].length>(ranked[1]?.length||0))return {match:ranked[0][0],evidence:ranked[0].length,ambiguous:false};
 if(ranked.length===1)return {match:ranked[0][0],evidence:1,ambiguous:false};
 return {match:null,evidence:0,ambiguous:ranked.length>1};
}
async function identifyBlob(blob,user,signal){
 await refresh();if(session?.user.id!==user)throw Error('Account changed.');
 if(signal?.aborted)throw Error('Recognition cancelled.');
 const form=new FormData();form.append('file',blob,sampleName(blob));
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),35000);
 const abort=()=>controller.abort();
 signal?.addEventListener('abort',abort,{once:true});
 try{
  if(signal?.aborted)controller.abort();
  const res=await fetch(URLBASE+'/functions/v1/livy-intelligence-feeds',{method:'POST',headers:{apikey:API,Authorization:'Bearer '+session.access_token},body:form,signal:controller.signal});
  const data=await res.json();if(!res.ok)throw Error(data.error||'Recognition unavailable.');
  return data.match?.title&&data.match?.artist?data.match:null;
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
// Live capture owns the row for a short lease, preventing background processing
// from racing with microphone capture. Each completed clip is saved before upload.
function mutateRow(id,fn){
 return new Promise(async(resolve,reject)=>{
  let d;try{d=await open();}catch(e){reject(e);return;}
  const tx=d.transaction('samples','readwrite'),store=tx.objectStore('samples'),get=store.get(id);let result;
  get.onsuccess=()=>{try{result=fn(get.result);if(result===null)store.delete(id);else if(result!==undefined)store.put(result);}catch(e){tx.abort();reject(e);}};
  tx.oncomplete=()=>{d.close();resolve(result);};tx.onabort=tx.onerror=()=>{d.close();reject(tx.error||Error('Audio storage error'));};
 });
}
async function startAdaptive(user,id,onConfirmed){
 if(session?.user.id!==user)throw Error('Account changed.');
 if((await rows(user)).length>=50)throw Error('Queue full. Process or delete pending recordings.');
 const controller=new AbortController(),createdAt=stamp();
 let chain=Promise.resolve(),cancelled=false,paused=false,confirmed=false,finished=false;
 const lease=()=>Date.now()+180000;
 await mutateRow(id,old=>{if(old)throw Error('Recording ID already exists.');return {id,user,createdAt,adaptive:true,clips:[],sealed:false,liveUntil:lease(),retryAt:0,error:''};});
 function probe(index){
  chain=chain.then(async()=>{
   if(cancelled||paused||confirmed||session?.user.id!==user||navigator.onLine===false||conflict)return;
   const row=await mutateRow(id,r=>r?{...r,liveUntil:lease()}:undefined);
   const clip=row?.clips[index];if(!clip||clip.resolved)return;
   state(row,'matching','Checking section '+(index+1)+' while listening continues…');
   try{
    const match=await identifyBlob(clip.blob,user,controller.signal);
    if(cancelled)return;
    const next=await mutateRow(id,r=>{if(!r)return undefined;r.clips[index]={resolved:true,match,blob:null};r.liveUntil=lease();return r;});
    if(!next||cancelled)return;
    const result=compareMatches(next.clips);
    if(result.evidence>=2){confirmed=true;state(next,'matching','Two sections agree: '+result.match.title+' — '+result.match.artist);onConfirmed?.();}
    else state(next,'matching',match?'Possible match: '+match.title+' — '+match.artist+'. Checking another section…':'No match in that section. Listening for another part…');
   }catch(e){
    if(cancelled)return;paused=true;
    const next=await mutateRow(id,r=>r?{...r,error:String(e.message||e).slice(0,250),retryAt:Date.now()+300000,liveUntil:lease()}:undefined);
    if(next)state(next,'queued','Recognition interrupted. Recordings saved for retry.');
   }
  }).catch(e=>{paused=true;console.warn('Live recognition:',e.message);});
 }
 return {
  async append(blob){
   if(cancelled||confirmed||finished)return false;
   const next=await mutateRow(id,r=>{if(!r||r.user!==user||r.clips.length>=3)return undefined;r.clips.push({blob,resolved:false,match:null});r.liveUntil=lease();return r;});
   if(!next)return false;
   probe(next.clips.length-1);return true;
  },
  async finish(){
   if(finished||cancelled)return;finished=true;
   await chain;if(cancelled)return;
   const row=await mutateRow(id,r=>{if(!r)return undefined;if(!r.clips.length)return null;return {...r,sealed:true,liveUntil:0};});
   if(row){
    if(navigator.onLine===false||conflict||paused)state(row,'queued','Recording saved. Identification resumes when available.');
    else state(row,'matching','Comparing recorded sections…');
   }
   await update();if(!cancelled)void process(false,id);
  },
  async cancel(){
   cancelled=true;controller.abort();await chain;await mutateRow(id,()=>null);await update();
  }
 };
}

function matchInCatalogue(d,m){const artists=d.artists.filter(a=>norm(a.name)===norm(m.artist)),ids=new Set(artists.map(a=>a.id)),rels=new Set(d.releases.filter(r=>ids.has(r.artistId)).map(r=>r.id));return d.songs.some(s=>rels.has(s.releaseId)&&norm(s.title)===norm(m.title));}
function state(row,status,text,extra={}){window.LivyIntelligence?.recognitionUpdate({id:row.id,user:row.user,status,text,...extra});}
let rerunId='';
async function process(force=false,priorityId=''){
 if(working){if(priorityId)rerunId=priorityId;return;}
 if(!session||conflict||navigator.onLine===false||(!force&&!priorityId&&Date.now()-last<30000))return;
 working=true;last=Date.now();const user=session.user.id;
 const run=async()=>{const pending=await rows(user);if(priorityId)pending.sort((a,b)=>Number(b.id===priorityId)-Number(a.id===priorityId));for(const row of pending){
  if(session?.user.id!==user||conflict||navigator.onLine===false)break;
  if(row.adaptive&&row.liveUntil>Date.now())continue;
  if(!force&&row.retryAt>Date.now())continue;
  try{
   state(row,'matching','Identifying your song…');
   if(row.adaptive&&!row.resolved){
    // Recover expired live sessions after a restart; no more than three clips.
    if(!row.clips?.length){await op('readwrite',s=>s.delete(row.id));continue;}
    for(let index=0;index<Math.min(3,row.clips.length);index++){
     if(compareMatches(row.clips).evidence>=2)break;
     if(session?.user.id!==user||conflict||navigator.onLine===false)throw Error('Recognition paused. Retry when connected.');
     const clip=row.clips[index];if(clip.resolved)continue;
     state(row,'matching','Checking recorded section '+(index+1)+'…');
     const match=await identifyBlob(clip.blob,user);
     row.clips[index]={resolved:true,match,blob:null};await op('readwrite',s=>s.put(row));
    }
    const decision=compareMatches(row.clips);row.resolved=true;row.match=decision.match;row.evidence=decision.evidence;row.ambiguous=decision.ambiguous;row.clips=[];row.error='';await op('readwrite',s=>s.put(row));
   }else if(!row.resolved){
    row.match=await identifyBlob(row.blob,user);row.resolved=true;row.blob=null;row.error='';await op('readwrite',s=>s.put(row));
   }
   if(session?.user.id!==user||conflict)break;
   const d=clone(),h=d.livyTracked||(d.livyTracked=[]),m=row.match;
   if(m?.title&&m?.artist&&!h.some(x=>x.id===row.id)){
    let discoveryId='';
    if(m?.title&&m?.artist){
     const item=window.LivyIntelligence.addDiscovery(d,{...m,source:'AudD',category:matchInCatalogue(d,m)?'Already in catalogue':'To be reviewed'});
     const safe=x=>{try{const u=new URL(x);return u.protocol==='https:'?u.href:''}catch{return ''}};
     item.artwork=item.artwork||safe(m.artwork);item.appleUrl=item.appleUrl||safe(m.appleUrl);item.genre=item.genre||m.genre||'';item.releaseDate=item.releaseDate||m.releaseDate||'';discoveryId=item.id;
    }
    h.push({id:row.id,status:m?.title&&m?.artist?'identified':'unidentified',title:String(m?.title||''),artist:String(m?.artist||''),album:String(m?.album||''),artwork:String(m?.artwork||''),createdAt:row.createdAt,discoveryId,...(row.adaptive?{evidence:row.evidence||1}:{})});
    validate(d);if(!commit(d))throw Error('Workspace save failed.');
   }
   if(m?.title&&m?.artist)window.LivySuite?.notifyMatch(row.id,m.title,m.artist);
   await op('readwrite',s=>s.delete(row.id));
   const recorded=h.find(x=>x.id===row.id);state(row,recorded?.status||'unidentified',recorded?.status==='identified'?(row.evidence>=2?'Matched across two sections. Saved to Tracked.':'One provider match. Saved to Tracked for review.'):row.ambiguous?'Different sections returned different songs. Try again with one song playing.':'No match found after checking recorded sections.',{match:m,discoveryId:recorded?.discoveryId||'',evidence:row.evidence||1});
  }catch(e){row.error=String(e.message||e).slice(0,250);row.retryAt=Date.now()+300000;await op('readwrite',s=>s.put(row));state(row,'error','Recording retained · '+row.error);continue;}
 }};
 try{if(navigator.locks)await navigator.locks.request('livy-audio-'+user,{ifAvailable:true},async lock=>{if(lock)await run();else if(priorityId){const row=(await rows(user)).find(x=>x.id===priorityId);if(row)state(row,'queued','Recording saved. Another LIVY window is processing audio.');}});else await run();}catch(e){console.warn('Recognition queue:',e.message);}finally{working=false;await update();window.LivySuite?.refreshUI();const next=rerunId;rerunId='';if(next)void process(false,next);}
}
function safeArtwork(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function html(){const pending=owner===session?.user.id?cache:[],h=history();return '<section class="panel"><div class="tools"><h3>Awaiting identification · '+pending.length+'</h3><button id="miProcessQueue">Process recordings</button></div>'+(pending.length?pending.map(r=>'<div class="mi-discovery"><div class="mi-title"><strong>'+E(new Date(r.createdAt).toLocaleString())+'</strong><small>'+E(r.error||(r.adaptive?(r.clips?.length||0)+' audio section(s) · '+(r.liveUntil>Date.now()?'Listening / matching':'Waiting for identification'):'Waiting for identification'))+'</small></div><button data-mi-delete-audio="'+E(r.id)+'"'+(working?' disabled':'')+'>Delete</button></div>').join(''):'<p>No pending recordings.</p>')+'</section><section class="panel" id="miTrackedSection"><h3>Tracked · '+h.filter(r=>r.status==='identified').length+'</h3>'+ (h.length?h.slice().reverse().map(r=>'<div class="mi-discovery" data-mi-tracked-id="'+E(r.id)+'">'+(safeArtwork(r.artwork)?'<img class="mi-match-art" alt="" src="'+E(safeArtwork(r.artwork))+'">':'')+'<div class="mi-title"><strong>'+E(r.title)+'</strong><small>'+E(r.artist)+' · Tracked'+'</small><small>'+E(new Date(r.createdAt).toLocaleString())+'</small></div>'+(r.discoveryId?'<button data-mi-review-tracked="'+E(r.discoveryId)+'">Review</button>':'')+'</div>').join(''):'<p>Identified music is automatically saved here.</p>')+'</section>';}
async function remove(id){if(working||!session)return;if(!confirm('Delete this pending recording?'))return;const r=(await rows(session.user.id)).find(x=>x.id===id);if(r?.adaptive&&r.liveUntil>Date.now())return;if(r)await op('readwrite',s=>s.delete(id));await update();}
window.LivyAudioQueue={enqueue,process,html,update,remove,startAdaptive};window.addEventListener('online',()=>void process(true));setInterval(()=>{if(session){if(owner!==session.user.id)void update();void process();}},15000);
})();
