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
function matchInCatalogue(d,m){const artists=d.artists.filter(a=>norm(a.name)===norm(m.artist)),ids=new Set(artists.map(a=>a.id)),rels=new Set(d.releases.filter(r=>ids.has(r.artistId)).map(r=>r.id));return d.songs.some(s=>rels.has(s.releaseId)&&norm(s.title)===norm(m.title));}
function state(row,status,text,extra={}){window.LivyIntelligence?.recognitionUpdate({id:row.id,user:row.user,status,text,...extra});}
let rerunId='';
async function process(force=false,priorityId=''){
 if(working){if(priorityId)rerunId=priorityId;return;}
 if(!session||conflict||navigator.onLine===false||(!force&&!priorityId&&Date.now()-last<30000))return;
 working=true;last=Date.now();const user=session.user.id;
 const run=async()=>{const pending=await rows(user);if(priorityId)pending.sort((a,b)=>Number(b.id===priorityId)-Number(a.id===priorityId));for(const row of pending){
  if(session?.user.id!==user||conflict||navigator.onLine===false)break;
  if(!force&&row.retryAt>Date.now())continue;
  try{
   state(row,'matching','Identifying your song…');
   if(!row.resolved){await refresh();if(session?.user.id!==user)break;
    const form=new FormData();form.append('file',row.blob,sampleName(row.blob));
    const res=await fetch(URLBASE+'/functions/v1/livy-intelligence-feeds',{method:'POST',headers:{apikey:API,Authorization:'Bearer '+session.access_token},body:form,signal:AbortSignal.timeout(35000)});
    const data=await res.json();if(!res.ok)throw Error(data.error||'Recognition unavailable.');
    row.resolved=true;row.match=data.match||null;row.blob=null;row.error='';await op('readwrite',s=>s.put(row));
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
    h.push({id:row.id,status:m?.title&&m?.artist?'identified':'unidentified',title:String(m?.title||''),artist:String(m?.artist||''),album:String(m?.album||''),artwork:String(m?.artwork||''),createdAt:row.createdAt,discoveryId});
    validate(d);if(!commit(d))throw Error('Workspace save failed.');
   }
   if(m?.title&&m?.artist)window.LivySuite?.notifyMatch(row.id,m.title,m.artist);
   await op('readwrite',s=>s.delete(row.id));
   const recorded=h.find(x=>x.id===row.id);state(row,recorded?.status||'unidentified',recorded?.status==='identified'?'Automatically saved to Tracked and your discovery inbox.':'No match found. Try another section of the song.',{match:m,discoveryId:recorded?.discoveryId||''});
  }catch(e){row.error=String(e.message||e).slice(0,250);row.retryAt=Date.now()+300000;await op('readwrite',s=>s.put(row));state(row,'error','Recording retained · '+row.error);continue;}
 }};
 try{if(navigator.locks)await navigator.locks.request('livy-audio-'+user,{ifAvailable:true},async lock=>{if(lock)await run();else if(priorityId){const row=(await rows(user)).find(x=>x.id===priorityId);if(row)state(row,'queued','Recording saved. Another LIVY window is processing audio.');}});else await run();}catch(e){console.warn('Recognition queue:',e.message);}finally{working=false;await update();window.LivySuite?.refreshUI();const next=rerunId;rerunId='';if(next)void process(false,next);}
}
function safeArtwork(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function html(){const pending=owner===session?.user.id?cache:[],h=history();return '<section class="panel"><div class="tools"><h3>Awaiting identification · '+pending.length+'</h3><button id="miProcessQueue">Process recordings</button></div>'+(pending.length?pending.map(r=>'<div class="mi-discovery"><div class="mi-title"><strong>'+E(new Date(r.createdAt).toLocaleString())+'</strong><small>'+E(r.error||'Waiting for identification')+'</small></div><button data-mi-delete-audio="'+E(r.id)+'"'+(working?' disabled':'')+'>Delete</button></div>').join(''):'<p>No pending recordings.</p>')+'</section><section class="panel" id="miTrackedSection"><h3>Tracked · '+h.filter(r=>r.status==='identified').length+'</h3>'+ (h.length?h.slice().reverse().map(r=>'<div class="mi-discovery" data-mi-tracked-id="'+E(r.id)+'">'+(safeArtwork(r.artwork)?'<img class="mi-match-art" alt="" src="'+E(safeArtwork(r.artwork))+'">':'')+'<div class="mi-title"><strong>'+E(r.title)+'</strong><small>'+E(r.artist)+' · Tracked'+'</small><small>'+E(new Date(r.createdAt).toLocaleString())+'</small></div>'+(r.discoveryId?'<button data-mi-review-tracked="'+E(r.discoveryId)+'">Review</button>':'')+'</div>').join(''):'<p>Identified music is automatically saved here.</p>')+'</section>';}
async function remove(id){if(working||!session)return;if(!confirm('Delete this pending recording?'))return;const r=(await rows(session.user.id)).find(x=>x.id===id);if(r)await op('readwrite',s=>s.delete(id));await update();}
window.LivyAudioQueue={enqueue,process,html,update,remove};window.addEventListener('online',()=>void process(true));setInterval(()=>{if(session){if(owner!==session.user.id)void update();void process();}},15000);
})();
