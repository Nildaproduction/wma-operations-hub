/* LIVY 6.8 — executive office, notification centre and release intelligence. */
(()=>{
'use strict';
const E=esc, start='2026-12-16', cats={release:'New releases',tracked:'Newly identified songs',upload:'Pending WMA uploads',brief:'Daily executive briefing',report:'Weekly report reminders',sync:'Offline synchronisation completed',update:'Application updates'};
let room='office',quiet=false,ambient=null,scanBusy=false,lastScan=0,lastOwner='',lastNetworkOffline=false;
const arr=(d,k)=>Array.isArray(d[k])?d[k]:[];
const localKey=k=>KEY+'-suite-'+(session?.user.id||'')+'-'+k;
function pref(){try{return JSON.parse(localStorage.getItem(localKey('preferences'))||'{}')}catch{return {}}}
function setPref(key,value){localStorage.setItem(localKey('preferences'),JSON.stringify({...pref(),[key]:value}));}
function notifications(d=db){return arr(d,'livyNotifications');}
function note(d,id,category,title,detail,destination='',artistId=''){
 const list=d.livyNotifications||(d.livyNotifications=[]);
 if(list.some(n=>n.id===id))return false;
 list.unshift({id,category,title,detail,destination,artistId,createdAt:stamp(),read:false});
 return true;
}
function sendBrowser(n){
 if(pref()[n.category]===false||!('Notification' in window)||Notification.permission!=='granted')return;
 const options={body:n.detail,icon:'./icon-192.png',tag:n.id,data:{destination:n.destination,artistId:n.artistId,notificationId:n.id,userId:session?.user.id}};
 navigator.serviceWorker?.getRegistration().then(reg=>reg?.showNotification(n.title,options)).catch(()=>{});
}
function saveChanges(d){if(!session||conflict)return false;const known=new Set(notifications().map(n=>n.id));validate(d);if(!commit(d))return false;for(const n of notifications())if(!known.has(n.id))sendBrowser(n);refreshUI();return true;}
function publish(category,id,title,detail,dest='',artistId=''){
 if(!session||conflict)return false;const d=clone();if(!note(d,id,category,title,detail,dest,artistId))return false;return saveChanges(d);
}
const normal=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s*[-–]\s*(single|ep)$/i,'').replace(/\s+/g,' ').trim();
function dateOK(s){return /^\d{4}-\d{2}-\d{2}$/.test(String(s||''))&&s>=start&&s<=nairobiToday();}
function nairobiToday(){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');}
function releaseRows(d=db){return arr(d,'livyNewReleases').slice().sort((a,b)=>b.date.localeCompare(a.date)||a.artist.localeCompare(b.artist));}
function mergeRelease(d,r){
 if(!dateOK(r.date)||!r.artistId||!r.title)return false;
 const artist=d.artists.find(a=>String(a.id)===String(r.artistId));if(!artist)return false;
 const list=d.livyNewReleases||(d.livyNewReleases=[]);
 const id='release:'+r.artistId+':'+normal(r.title)+':'+r.date;
 let old=list.find(x=>x.id===id||x.artistId===r.artistId&&r.appleId&&x.appleId===r.appleId);
 const next={id,artistId:r.artistId,artist:artist.name,title:r.title,date:r.date,kind:r.kind||'Release',appleId:r.appleId||'',source:r.source||'',url:r.url||'',artwork:r.artwork||'',songs:r.songs||[],count:r.count||0};
 if(old){for(const k of ['appleId','source','url','artwork','kind','count'])if(next[k])old[k]=next[k];if(next.songs.length)old.songs=next.songs;return false;}
 list.push({...next,detectedAt:stamp()});
 const uploaded=d.releases.some(x=>x.artistId===r.artistId&&x.uploadStatus==='uploaded'&&((r.appleId&&String(x.appleCollectionId||'')===r.appleId)||(normal(x.title)===normal(r.title)&&x.releaseDate===r.date)));
 if(uploaded)return true;
 note(d,id,'release',artist.name+' · New release',r.title+' · '+r.date,'releases',artist.id);
 const inbox=d.operationsInbox||(d.operationsInbox=[]);
 if(!inbox.some(x=>x.id===id))inbox.push({id,subject:artist.name+' — '+r.title,category:'Release request',source:'Other',priority:'Normal',status:'Pending',owner:'Livingstone',due:'',notes:'Automatically detected by LIVY · '+r.date+' · '+(r.source||'Monitored artist'),createdAt:stamp()});
 return true;
}
function ingest(radar){
 if(!session||conflict)return;
 const d=clone(),before=JSON.stringify(d),watch=radar?.watchlist||[];
 for(const r of radar?.releases||[]){
  const w=watch.find(x=>String(x.catalogue_id)===String(r.catalogue_id));if(!w)continue;
  if(r.status==='Baseline')continue;
  const apple=(r.sources||[r.source]).some(s=>/apple/i.test(s))&&/^\d+$/.test(String(r.platform_id||''))?String(r.platform_id):'';
  mergeRelease(d,{artistId:String(w.catalogue_id),title:r.title,date:r.date,kind:r.kind,appleId:apple,source:(r.sources||[r.source]).filter(Boolean).join(', '),url:r.url,artwork:r.artwork,songs:Array.isArray(r.songs)?r.songs:[]});
 }
 for(const r of arr(d,'appleMusicQueue')){
  if(!watch.some(w=>String(w.catalogue_id)===String(r.artistId)&&String(w.apple)===String(r.appleArtistId)))continue;
  mergeRelease(d,{artistId:r.artistId,title:r.title,date:r.date,kind:r.kind,appleId:r.id,source:'Apple Music',url:r.url,artwork:r.artwork,count:r.count,songs:(r.tracks||[]).map(t=>t.title)});
 }
 if(JSON.stringify(d)!==before)saveChanges(d);
}
async function scan(force=false){
 if(!session||conflict||navigator.onLine===false||scanBusy||typeof loadRadar!=='function')return;
 if(lastOwner!==session.user.id){lastOwner=session.user.id;lastScan=0;}
 if(!force&&Date.now()-lastScan<60000)return;
 scanBusy=true;lastScan=Date.now();const user=session.user.id;
 try{const radar=await loadRadar();if(session?.user.id===user&&!conflict){ingest(radar);void window.LivyUploadQueue?.refresh();}}catch(e){console.info('LIVY release monitoring:',e.message);}finally{scanBusy=false;}
}
function safeLink(s){try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function newReleaseHTML(){
 const rows=releaseRows(),groups=new Map();
 for(const r of rows){if(!groups.has(r.artistId))groups.set(r.artistId,[]);groups.get(r.artistId).push(r);}
 return '<section class="panel suite-release-panel"><div class="suite-heading"><h3>Newly Released <span class="suite-count">'+rows.length+'</span></h3><button data-suite-scan>Check monitoring</button></div><p class="muted">Automatically detected since 16 Dec 2026 · monitored artists only.</p>'+(rows.length?[...groups].map(([id,rs])=>'<details><summary><strong>'+E(rs[0].artist)+'</strong> · '+rs.length+' release(s)</summary>'+rs.map(r=>{
 const q=arr(db,'appleMusicQueue').find(x=>x.artistId===id&&x.id===r.appleId);
 const tracks=q?.tracks?.length?q.tracks.map(t=>t.title):r.songs||[];
 return '<div class="suite-release" data-suite-release-id="'+E(r.id)+'"><div>'+ (safeLink(r.artwork)?'<img loading="lazy" alt="" src="'+E(safeLink(r.artwork))+'">':'')+'<strong>'+E(r.title)+'</strong><small>'+E(r.kind)+' · '+E(r.date)+' · '+E(r.source)+'</small>'+(tracks.length?'<ol>'+tracks.map(t=>'<li>'+E(t)+'</li>').join('')+'</ol>':'<p class="muted">Tracklist not loaded. Open the release to review.</p>')+'</div><div class="tools">'+(r.appleId&&q?'<button data-suite-artist="'+E(id)+'" data-suite-album="'+E(r.appleId)+'">Review tracks / WMA</button>':'<button data-suite-artist="'+E(id)+'">Open monitored artist</button>')+(safeLink(r.url)?'<a href="'+E(safeLink(r.url))+'" target="_blank" rel="noopener noreferrer">Listen ↗</a>':'')+'</div></div>';
 }).join('')+'</details>').join(''):'<p>No new monitored releases detected yet.</p>')+'</section>';
}
function highlight(el){if(!el)return false;el.closest('details')?.setAttribute('open','');el.classList.add('livy-target-highlight');el.scrollIntoView({block:'center',behavior:'smooth'});return true;}
function openDest(dest,artistId='',albumId='',notificationId=''){
 if($('briefing').open)$('briefing').close();
 if(dest==='tracked'){const id=notificationId.startsWith('tracked:')?notificationId.slice(8):'';window.LivyIntelligence?.openTracked(id);return;}
 if(dest==='releases'){
  const rel=releaseRows().find(r=>r.id===notificationId);
  if(rel){artistId=rel.artistId;albumId=rel.appleId;}
  if(artistId&&albumId&&arr(db,'appleMusicQueue').some(r=>r.artistId===artistId&&r.id===albumId)&&window.LivyUploadQueue?.openRelease){window.LivyUploadQueue.openRelease(artistId,albumId);return;}
  page='dashboard';query='';render();
  requestAnimationFrame(()=>{const rows=[...document.querySelectorAll('[data-suite-release-id]')];const match=rows.find(x=>x.dataset.suiteReleaseId===notificationId)||rows.find(x=>releaseRows().some(r=>r.id===x.dataset.suiteReleaseId&&r.artistId===artistId&&(!albumId||r.appleId===albumId)));highlight(match||$('suiteDashboard'));});return;
 }
 if(dest==='update'){
  page='dashboard';query='';render();
  void window.LivyUpdates?.check().then(result=>{if(!$('livyUpdateBanner')?.hidden){highlight($('livyUpdateBanner'));return;}notify(result?.message||'Update information unavailable.');highlight($('livyInstalledVersion'));});return;
 }
 if(notificationId.startsWith('brief:')){open(false);return;}
 if(notificationId.startsWith('sync:')){highlight($('syncStatus'));return;}
 page=dest==='tasks'?'tasks':'dashboard';query='';render();
 requestAnimationFrame(()=>{if(dest==='report')highlight(document.querySelector('[data-action="weekly"]')?.closest('.panel'));else if(dest==='tasks')highlight($('uploadQueuePanel')||$('view'));});
}
function openNotification(id,dest='',artistId=''){
 const n=notifications().find(x=>x.id===id);
 if(n){if(!n.read&&!conflict){const d=clone(),row=notifications(d).find(x=>x.id===id);row.read=true;saveChanges(d);}openDest(n.destination,n.artistId,'',n.id);}
 else if(dest)openDest(dest,artistId,'',id);
}
function timeInfo(now=new Date()){
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
 const mapped={'Africa/Nairobi':'Kenya','Africa/Kampala':'Uganda','Africa/Johannesburg':'South Africa','Europe/Paris':'France','Europe/London':'United Kingdom','Africa/Dar_es_Salaam':'Tanzania','Africa/Kigali':'Rwanda','Africa/Lagos':'Nigeria','Africa/Accra':'Ghana'};
 const h=now.getHours(),g=h<12?'Good morning':h<18?'Good afternoon':'Good evening';
 let label=new Intl.DateTimeFormat('en-GB',{timeZone:zone,timeZoneName:'long'}).formatToParts(now).find(x=>x.type==='timeZoneName')?.value||zone;
 if(['Africa/Nairobi','Africa/Kampala','Africa/Dar_es_Salaam'].includes(zone))label='East Africa Time';
 if(zone==='Africa/Johannesburg')label='South Africa Standard Time';
 return {zone,country:mapped[zone]||zone.replace(/_/g,' ').split('/').pop(),label,g,light:h<6||h>=18?'night':h<12?'morning':'day',time:new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now),date:new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now)};
}
function clock(){if(!$('suiteClock'))return;const t=timeInfo();$('suiteClock').textContent=t.time;$('suiteDate').textContent=t.date;$('suiteZone').textContent=t.country+' · '+t.label;$('suiteGreeting').textContent=t.g+', Livingstone.';$('suiteHero').dataset.light=t.light;}
function inboxHTML(){const ns=notifications();return '<div class="suite-heading"><h3>Executive correspondence</h3><button data-suite-read-all>Mark all read</button></div>'+ (ns.length?ns.slice(0,100).map(n=>'<article class="suite-inbox '+(n.read?'':'unread')+'"><div><strong>'+E(n.title)+'</strong><small>'+E(n.detail)+'</small><small>'+E(new Date(n.createdAt).toLocaleString())+'</small></div><button data-suite-note="'+E(n.id)+'">Open</button></article>').join(''):'<p>No notifications yet.</p>')+'<h3>Notification preferences</h3>'+Object.entries(cats).map(([id,title])=>'<label class="suite-setting"><input type="checkbox" data-suite-pref="'+id+'"'+(pref()[id]!==false?' checked':'')+'>'+E(title)+'</label>').join('')+'<button data-suite-permission>Enable device notifications</button><p class="muted">Preferences control device alerts; the correspondence inbox retains its history. Device alerts work while LIVY is running. Closed-app push needs a separate configured backend.</p>';}
function taskHTML(){const tasks=db.tasks.filter(t=>t.status!=='done').sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));return '<h3>On your desk · '+tasks.length+' pending</h3>'+(tasks.length?tasks.map(t=>'<div class="suite-inbox"><div><strong>'+E(t.task)+'</strong><small>'+E(t.dueDate||'No due date')+'</small></div><button data-suite-task="'+E(t.id)+'">'+(String(t.autoKey||'').startsWith('apple-upload:')?'Open songs':'Done')+'</button></div>').join(''):'<p>All priorities completed.</p>');}
function agendaHTML(){const entries=db.tasks.filter(t=>t.status!=='done'&&t.dueDate).map(t=>({date:t.dueDate,title:t.task})).concat(db.releases.filter(r=>r.releaseDate&&r.releaseDate>=today()).map(r=>({date:r.releaseDate,title:r.title}))).sort((a,b)=>a.date.localeCompare(b.date));return '<h3>Executive agenda</h3><p>07:00 EAT · daily briefing</p><p>Saturday, before 18:00 EAT · weekly report</p>'+entries.slice(0,30).map(r=>'<div class="suite-inbox"><small>'+E(r.date)+'</small><strong>'+E(r.title)+'</strong></div>').join('');}
function eveningHTML(){const day=today(),done=db.tasks.filter(t=>t.status==='done'&&t.dateCompleted===day),uploads=db.songs.filter(t=>t.uploadStatus==='uploaded'&&t.uploadDate===day),pending=db.tasks.filter(t=>t.status!=='done').sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));return '<div class="suite-assistant"><strong>End-of-day review</strong><p>'+done.length+' tasks completed · '+uploads.length+' individual track uploads recorded today.</p><p>'+pending.length+' outstanding tasks for follow-up.</p>'+pending.slice(0,5).map(t=>'<p>• '+E(t.task)+'</p>').join('')+'</div>';}
function bodyHTML(){if(room==='inbox')return inboxHTML();if(room==='desk')return taskHTML();if(room==='agenda')return agendaHTML();return (new Date().getHours()>=18?eveningHTML():'')+'<div class="suite-assistant"><strong>LIVY Assistant</strong><p>Here are your current music discoveries, catalogue priorities and executive correspondence.</p><button data-suite-room="desk">Review priorities</button><button data-suite-speak>Read briefing</button></div><div class="suite-metrics">'+[['Newly Released',releaseRows().length,'releases'],['Pending upload tasks',db.tasks.filter(t=>t.status!=='done'&&String(t.autoKey||'').startsWith('apple-upload:')).length,'tasks'],['Tracked',arr(db,'livyTracked').filter(r=>r.status==='identified'&&r.title&&r.artist).length,'tracked'],['Unread messages',notifications().filter(n=>!n.read).length,'inbox']].map(([t,n,d])=>'<button data-suite-dest="'+d+'"><strong>'+n+'</strong><small>'+E(t)+'</small></button>').join('')+'</div>'+newReleaseHTML();}
function drawOffice(){const dialog=$('briefing');if(!dialog)return;dialog.classList.add('suite-dialog');dialog.setAttribute('aria-label','LIVY Executive Suite');dialog.removeAttribute('aria-labelledby');const logo=document.querySelector('.livy-brand svg')?.outerHTML||'<strong>LIVY</strong>';dialog.innerHTML='<div class="suite-shell'+(quiet?' suite-quiet':'')+'"><header class="suite-top"><div class="suite-logo">'+logo+'</div><div><strong>LIVY</strong><small>Executive Suite</small></div><button data-suite-room="inbox" aria-label="Notifications">Inbox ('+notifications().filter(n=>!n.read).length+')</button><button data-suite-close aria-label="Close office">×</button></header><section id="suiteHero" class="suite-hero"><div class="suite-office-overlay"><small>WMA UNITED AFRICA · PRIVATE OFFICE</small><h2 id="suiteGreeting"></h2><p>Head of Operations · Kenya</p><strong id="suiteClock"></strong><small id="suiteDate"></small><small id="suiteZone"></small></div></section><nav class="suite-nav">'+['office','desk','inbox','agenda'].map(x=>'<button data-suite-room="'+x+'" class="'+(room===x?'active':'')+'">'+({office:'Office',desk:'My desk',inbox:'Inbox',agenda:'Agenda'}[x])+'</button>').join('')+'</nav><main class="suite-body">'+bodyHTML()+'</main><footer class="suite-footer"><small>'+E($('syncStatus')?.textContent||'Local workspace')+'</small><button data-suite-ambient>'+ (ambient?'Mute ambience':'Office ambience')+'</button><button data-suite-quiet>'+ (quiet?'Show controls':'Focus mode')+'</button><button data-suite-close class="primary">Start working →</button><label class="suite-setting"><input id="briefAuto" type="checkbox"'+(localStorage.getItem('livy-voice-auto')==='yes'?' checked':'')+'> Voice greeting</label><small id="voiceStatus" role="status"></small></footer></div>';clock();}
function speak(){if(!('speechSynthesis' in window))return;stopVoice();const t=timeInfo();const u=new SpeechSynthesisUtterance(t.g+', Livingstone. You have '+db.tasks.filter(t=>t.status!=='done').length+' pending tasks, '+releaseRows().length+' newly detected releases, and '+notifications().filter(n=>!n.read).length+' unread notifications.');u.lang='en-GB';window.speechSynthesis.speak(u);}
function ambientToggle(){if(ambient){ambient.close().catch(()=>{});ambient=null;drawOffice();return;}const C=window.AudioContext||window.webkitAudioContext;if(!C)return;ambient=new C();const n=ambient.createBuffer(1,ambient.sampleRate*3,ambient.sampleRate),data=n.getChannelData(0);let last=0;for(let i=0;i<data.length;i++){last=(last+.02*(Math.random()*2-1))/.99;last=Math.max(-1,Math.min(1,last));data[i]=last*.15;}const src=ambient.createBufferSource(),gain=ambient.createGain();src.buffer=n;src.loop=true;gain.gain.value=.08;src.connect(gain);gain.connect(ambient.destination);src.start();drawOffice();}
function open(auto=false){if(!session)return;const t=timeInfo(),key=localKey('last-office');const visit=today()+(new Date().getHours()>=18?':evening':':day');if(auto&&localStorage.getItem(key)===visit)return;room='office';drawOffice();if(!$('briefing').open)$('briefing').showModal();localStorage.setItem(key,visit);if(auto&&localStorage.getItem('livy-voice-auto')==='yes')speak();}
function refreshUI(){if($('briefing')?.open)drawOffice();if(page==='dashboard'&&$('suiteDashboard'))$('suiteDashboard').innerHTML=newReleaseHTML();const b=$('suiteInboxButton');if(b)b.textContent='Inbox ('+notifications().filter(n=>!n.read).length+')';}
const previousRender=render;render=function(){previousRender();if(!session)return;let b=$('suiteInboxButton');if(!b){b=document.createElement('button');b.id='suiteInboxButton';b.onclick=()=>{open(false);room='inbox';drawOffice();};$('briefOpen')?.parentElement?.append(b);}if(page==='dashboard'){const view=$('view');if(view&&!$('suiteDashboard')){const panel=document.createElement('div');panel.id='suiteDashboard';panel.innerHTML=newReleaseHTML();view.prepend(panel);}}refreshUI();void scan();};
openBrief=open;$('briefOpen').onclick=()=>open(false);
$('briefing').addEventListener('close',()=>{if(ambient){ambient.close().catch(()=>{});ambient=null;}});
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-suite-room],[data-suite-close],[data-suite-dest],[data-suite-read-all],[data-suite-note],[data-suite-scan],[data-suite-artist],[data-suite-task],[data-suite-permission],[data-suite-speak],[data-suite-ambient],[data-suite-quiet]');
 if(!b||!session)return;
 if(b.hasAttribute('data-suite-close')){$('briefing').close();return;}
 if(b.dataset.suiteRoom){room=b.dataset.suiteRoom;drawOffice();return;}
 if(b.dataset.suiteDest==='inbox'){room='inbox';drawOffice();return;}
 if(b.dataset.suiteDest){openDest(b.dataset.suiteDest);return;}
 if(b.hasAttribute('data-suite-scan')){void scan(true);return;}
 if(b.dataset.suiteArtist){openDest('releases',b.dataset.suiteArtist,b.dataset.suiteAlbum);return;}
 if(b.hasAttribute('data-suite-read-all')){const d=clone();notifications(d).forEach(n=>n.read=true);saveChanges(d);return;}
 if(b.dataset.suiteNote){openNotification(b.dataset.suiteNote);return;}
 if(b.dataset.suiteTask){const d=clone(),t=d.tasks.find(x=>x.id===b.dataset.suiteTask);if(!t)return;if(String(t.autoKey||'').startsWith('apple-upload:')){if($('briefing').open)$('briefing').close();window.LivyUploadQueue?.openGroup(t.autoKey.slice('apple-upload:'.length));return;}t.status='done';t.dateCompleted=today();log(d,'Completed','tasks',t.task,'Executive office');saveChanges(d);return;}
 if(b.hasAttribute('data-suite-permission')){if(!('Notification' in window)){alert('Device notifications are unavailable. On iPhone install LIVY to the Home Screen first.');return;}void Notification.requestPermission().then(x=>{if(x==='granted')alert('Device notifications enabled while LIVY runs.');else alert('Notification permission: '+x);});return;}
 if(b.hasAttribute('data-suite-speak'))speak();if(b.hasAttribute('data-suite-ambient'))ambientToggle();if(b.hasAttribute('data-suite-quiet')){quiet=!quiet;drawOffice();}
});
document.addEventListener('change',e=>{const x=e.target;if(x.dataset.suitePref)setPref(x.dataset.suitePref,x.checked);if(x.id==='briefAuto')localStorage.setItem('livy-voice-auto',x.checked?'yes':'no');});
function reminders(){if(!session||conflict)return;const day=nairobiToday(),parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',hour:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(new Date()),hour=Number(parts.find(x=>x.type==='hour')?.value),weekday=parts.find(x=>x.type==='weekday')?.value;
 if(hour>=7)publish('brief','brief:'+day,'Daily executive briefing','Your office briefing is ready.','dashboard');
 if(weekday==='Sat'&&hour>=15&&hour<18)publish('report','report:'+day,'Weekly report reminder','Report due before 18:00 EAT.','report');
 const count=db.tasks.filter(t=>t.status!=='done'&&String(t.autoKey||'').startsWith('apple-upload:')).length;if(count&&hour>=9)publish('upload','upload:'+day,'Pending WMA uploads',count+' artist upload task(s) awaiting attention.','tasks');
}
window.addEventListener('offline',()=>{lastNetworkOffline=true;refreshUI();});
window.addEventListener('online',()=>{void scan(true);});
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='LIVY_NOTIFICATION_OPEN'&&session&&(!e.data.userId||e.data.userId===session.user.id))openNotification(e.data.notificationId||'',e.data.destination,e.data.artistId);});
function pendingNotification(){if(!session)return;const p=new URLSearchParams(location.search),id=p.get('livyNotice');if(!id)return;const n=notifications().find(x=>x.id===id);if(!n)return;history.replaceState(null,'',location.pathname);openNotification(id);}
setInterval(pendingNotification,1500);
setInterval(()=>{if(session){clock();void scan();reminders();}},60000);
setInterval(()=>{clock();if(session&&lastNetworkOffline&&!dirty&&!busy&&navigator.onLine!==false&&$('syncStatus')?.textContent.startsWith('Synced')){lastNetworkOffline=false;publish('sync','sync:'+stamp(),'Workspace synchronised','Offline changes saved to the cloud.','dashboard');}},5000);
window.LivySuite={open,ingest,scan,publish,refreshUI,openNotification,stopAmbience:()=>{if(ambient){ambient.close().catch(()=>{});ambient=null;}},notifyMatch:(id,title,artist)=>publish('tracked','tracked:'+id,'Song added to Tracked',title+' — '+artist,'tracked'),timeInfo};
})();
