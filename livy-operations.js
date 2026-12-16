/* LIVY 5.1 operations workspace. Uses existing signed-in Supabase workspace and commit(). */
(() => {
'use strict';
const clean = value => String(value == null ? '' : value).trim();
const html = value => esc(value);
const items = key => Array.isArray(db[key]) ? db[key] : [];
const openItems = () => items('pipeline').filter(x => !['onboarded','declined'].includes(x.stage));
const stages = ['discovered','contacted','discussing','permission pending','onboarded','declined'];
const progress = (label, value) => '<div class="metric"><small>'+html(label)+'</small><strong>'+value+'</strong></div>';
const empty = text => '<p class="muted">'+html(text)+'</p>';
const byDate = (a,b) => String(a.date||'').localeCompare(String(b.date||''));
const readableDate = v => v || 'Not scheduled';
const phase = (stage) => '<span class="livy-pill">'+html(stage)+'</span>';
let selectedSection='overview';
function persistChange(mutator, action, record) {
  if(!session){alert('Sign in to save changes.');return false;}
  const d=clone();
  mutator(d);
  log(d,action,'operations',record);
  if (!commit(d)) return false;
  renderOperations();
  return true;
}
function options(values, selected) {return values.map(x=>'<option value="'+html(x)+'"'+(x===selected?' selected':'')+'>'+html(x)+'</option>').join('');}
function renderOverview(){
  const pending = db.tasks.filter(x=>x.status==='pending').length;
  const uploaded = db.releases.filter(r=>r.uploadStatus==='uploaded').reduce((n,r)=>n+trackCount(r),0);
  const dates = db.releases.filter(r=>r.releaseDate&&r.releaseDate>=today()).sort((a,b)=>String(a.releaseDate).localeCompare(String(b.releaseDate)));
  return '<div class="cards">'+progress('Main artists',db.artists.filter(a=>a.role!=='collaborator').length)+progress('Registered tracks',catalogueTotal())+progress('Recorded uploads',uploaded)+progress('Pending tasks',pending)+progress('Recruitment follow-ups',openItems().length)+progress('Upcoming releases',dates.length)+'</div>'+
    '<section class="panel"><h3>Next scheduled releases</h3>'+ (dates.length?dates.slice(0,6).map(r=>'<div class="livy-item"><strong>'+html(r.title)+'</strong><small>'+html(artistName(r.artistId))+' · '+html(r.releaseDate)+'</small></div>').join(''):empty('No upcoming release dates have been entered.'))+'</section>'+
    '<section class="panel"><h3>Release Radar</h3><p>Scheduled scanning already reads your signed-in catalogue, including older artists. Platform matches may need confirmation.</p><button id="syncRadarArtists" class="primary">Synchronise artist list now</button><p id="radarSyncFeedback" role="status"></p></section>'+
    '<section class="panel"><h3>Executive report</h3><p>Registered tracks are not proof of publication. Uploaded totals include only releases explicitly marked uploaded.</p><button id="commandReport" class="primary">Download current report (.xlsx)</button></section>';
}
function renderPipeline(){
 const records=items('pipeline').slice().sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
 return '<section class="panel"><h3>Artist recruitment pipeline</h3><form id="recruitForm" class="livy-form"><label>Artist name<input name="name" maxlength="130" required placeholder="Artist or band"></label><label>Stage<select name="stage">'+options(stages,'discovered')+'</select></label><label>Follow-up date<input name="followUp" type="date"></label><label>Contact or notes<textarea name="notes" placeholder="Private operational notes"></textarea></label><button class="primary" type="submit">Add to pipeline</button></form></section>'+
  '<section class="panel"><h3>Recruitment records · '+records.length+'</h3>'+ (records.length?records.map(x=>'<div class="livy-item"><strong>'+html(x.name)+'</strong>'+phase(x.stage)+'<small>Follow-up: '+html(readableDate(x.followUp))+'</small><p>'+html(x.notes||'')+'</p><div class="tools"><select aria-label="Change recruitment stage" data-pipeline-stage="'+html(x.id)+'">'+options(stages,x.stage)+'</select><button data-pipeline-delete="'+html(x.id)+'">Remove</button></div></div>').join(''):empty('No recruitment records yet.'))+'</section>';
}
function renderCalendar(){
 const records=[...db.releases.filter(r=>r.releaseDate).map(r=>({id:r.id,date:r.releaseDate,title:r.title,kind:'Release',detail:artistName(r.artistId)})),
 ...db.tasks.filter(t=>t.status==='pending'&&t.dueDate).map(t=>({id:t.id,date:t.dueDate,title:t.task,kind:'Task',detail:t.priority})),
 ...items('pipeline').filter(p=>p.followUp&&p.stage!=='onboarded'&&p.stage!=='declined').map(p=>({id:p.id,date:p.followUp,title:p.name,kind:'Artist follow-up',detail:p.stage}))].sort(byDate);
 return '<section class="panel"><h3>Unified operations calendar</h3><p class="muted">Release dates, incomplete tasks and artist recruitment follow-ups, generated from the records you entered.</p>'+
 (records.length?records.map(r=>'<div class="livy-calendar-row"><div class="livy-date">'+html(r.date)+'</div><div><strong>'+html(r.title)+'</strong><small>'+html(r.kind)+' · '+html(r.detail)+'</small></div></div>').join(''):empty('Add dated releases, tasks or follow-ups to populate the calendar.'))+'</section>';
}
function renderRights(){
 const records=items('rights');
 return '<section class="panel"><h3>Rights and permission register</h3><p class="muted">Internal approval tracking only. A status of approved must be confirmed by you; LIVY does not grant licensing rights.</p><form id="rightsForm" class="livy-form"><label>Artist or release<input name="title" required maxlength="180"></label><label>Permission status<select name="status">'+options(['not requested','requested','approved','declined'],'not requested')+'</select></label><label>Reference or notes<textarea name="notes" placeholder="Document reference or approval details"></textarea></label><button class="primary" type="submit">Add rights record</button></form></section><section class="panel"><h3>Rights records · '+records.length+'</h3>'+
 (records.length?records.map(r=>'<div class="livy-item"><strong>'+html(r.title)+'</strong>'+phase(r.status)+'<p>'+html(r.notes||'')+'</p><button data-rights-delete="'+html(r.id)+'">Remove</button></div>').join(''):empty('No rights records entered.'))+'</section>';
}
function renderPlaylists(){
 const records=items('playlists'),scanner=window.LivyPlaylistScanner;
 const selected=records.find(r=>r.id===scanner?.getSelected());
 return '<section class="panel"><h3>Playlist planning</h3>'+
  '<p class="muted">Describe the genre, mood and countries you want. LIVY will scan available music metadata and rank possible songs. Nothing is published automatically.</p>'+
  '<form class="livy-form" id="playlistForm">'+
   '<label>Playlist name<input name="name" required maxlength="150" placeholder="RnB City"></label>'+
   '<label>Artist or theme<input name="artist" maxlength="150" placeholder="Kenya and Tanzania"></label>'+
   '<label>Status<select name="status">'+options(['idea','in preparation','ready for review','published'],'idea')+'</select></label>'+
   '<label class="livy-scanner-description">Playlist description<textarea name="description" maxlength="1000" rows="4" placeholder="Romantic Kenyan and Tanzanian R&B, soulful vocals and relaxed late-night songs."></textarea></label>'+
   '<button type="submit" class="primary">Create playlist</button></form></section>'+
  '<section class="panel"><h3>Planned playlists · '+records.length+'</h3>'+
  (records.length?records.map(r=>'<div class="livy-item"><strong>'+html(r.name)+'</strong>'+phase(r.status)+
    '<small>'+html(r.artist||'No theme assigned')+'</small>'+
    '<label class="livy-scanner-description">Playlist description<textarea data-playlist-description="'+html(r.id)+'" rows="3" maxlength="1000" placeholder="Describe the mood, genre and countries.">'+html(r.description||'')+'</textarea></label>'+
    '<div class="tools"><button data-save-playlist-description="'+html(r.id)+'" type="button">Save description</button>'+
    '<button data-scan-playlist="'+html(r.id)+'" class="primary" type="button">Find matching songs</button>'+
    '<button data-playlist-delete="'+html(r.id)+'" type="button">Remove</button></div></div>').join(''):empty('No playlist plans yet.'))+'</section>'+
  (selected&&scanner?scanner.render(selected,db):'');
}
function renderAmbassadors(){
 const records=items('ambassadors');
 return '<section class="panel"><h3>Campus ambassador programme</h3><p class="muted">Track contacts and manually verified registrations. Unverified estimates are not counted as confirmed sign-ups.</p><form class="livy-form" id="ambassadorForm"><label>Ambassador name<input name="name" required maxlength="150"></label><label>Campus<input name="campus" maxlength="150"></label><label>Verified sign-ups<input name="signups" type="number" min="0" step="1" value="0" required></label><button class="primary">Add ambassador</button></form></section><div class="cards">'+progress('Ambassadors',records.length)+progress('Verified sign-ups',records.reduce((n,r)=>n+(Number(r.signups)||0),0))+'</div><section class="panel"><h3>Ambassadors</h3>'+
 (records.length?records.map(r=>'<div class="livy-item"><strong>'+html(r.name)+'</strong><small>'+html(r.campus||'Campus unspecified')+' · '+html(r.signups)+' sign-ups</small><button data-ambassador-delete="'+html(r.id)+'">Remove</button></div>').join(''):empty('No ambassador records entered.'))+'</section>';
}
function exportOperations(){
  const sheets=[
    ['Overview',[['LIVY operations report'],['Exported on',today()],['Registered tracks',catalogueTotal()],['Explicitly uploaded tracks',db.releases.filter(r=>r.uploadStatus==='uploaded').reduce((n,r)=>n+trackCount(r),0)],['Main artists',db.artists.filter(a=>a.role!=='collaborator').length]]],
    ['Recruitment',[['Name','Stage','Follow up','Notes'],...items('pipeline').map(x=>[x.name,x.stage,x.followUp||'',x.notes||''])]],
    ['Permissions',[['Artist or release','Status','Notes'],...items('rights').map(x=>[x.title,x.status,x.notes||''])]],
    ['Playlist planning',[['Playlist','Artist','Status','Description'],...items('playlists').map(x=>[x.name,x.artist||'',x.status,x.description||''])]],
     ['Playlist shortlist',[['Playlist','Artist','Song','Apple track ID','Fit score'],...items('playlistShortlist').map(x=>[(items('playlists').find(p=>p.id===x.playlistId)||{}).name||'',x.artist||'',x.title||'',x.appleTrackId||'',x.score||''])]],
    ['Ambassadors',[['Name','Campus','Verified registrations'],...items('ambassadors').map(x=>[x.name,x.campus||'',x.signups||0])]],
    ['Release calendar',[['Date','Release','Artist'],...db.releases.filter(r=>r.releaseDate).map(r=>[r.releaseDate,r.title,artistName(r.artistId)])]]
  ];
  download(xlsx(sheets),'LIVY-operations-'+today()+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
function renderUpdates(){
 const version=window.LivyUpdates?.version||'Unknown';
 return '<section class="panel"><h3>LIVY software updates</h3>'+
   '<p>Installed version: <strong>LIVY '+html(version)+'</strong></p>'+
   '<p class="muted">Check manually here whenever you want. Automatic update notifications appear only when a newer published version is available.</p>'+
   '<button id="livyManualUpdateCheck" type="button" class="primary">Check for updates</button>'+
   '<p id="livyManualUpdateStatus" role="status" aria-live="polite">No update check requested yet.</p>'+
   '<p class="muted">New updates are offered for installation. LIVY does not reload automatically while your catalogue has unsynced changes.</p></section>';
}
function renderRoadmap(){
 const features=[
  ['Release registrations and track counts','Available'],
  ['Automatic catalogue-to-radar watchlist','Available; external matches may need review'],
  ['Recruitment, rights and playlist planning','Available'],
  ['Release calendar and operations export','Available'],
  ['Campus ambassador records','Available'],
  ['Mobile app navigation','Available on small screens'],
  ['Background device push notifications','Not yet implemented'],
  ['Gemini AI Vision and Voice','Installed; live connection depends on Supabase AI function and Gemini key'],
  ['Secure team accounts and delegation','Not yet implemented; personal owner inbox works'],
  ['Apple Music charts and metadata song discovery','Country charts depend on available official feed; no combined streams'],
  ['Executive Operations Inbox and reporting','Available through Executive navigation'],
  ['Camera, screen share and one-to-one AI meeting','Available in LIVY Head of Operations; not multi-party video calling']
 ];
 return '<section class="panel"><h3>Feature delivery status</h3><p class="muted">Software version and feature completion are different. These statuses describe what is present in the application code.</p>'+features.map(([name,status])=>'<div class="livy-item"><strong>'+html(name)+'</strong><small>'+html(status)+'</small></div>').join('')+'</section>';
}
const sections=[['overview','Overview'],['pipeline','Recruitment'],['calendar','Calendar'],['rights','Rights'],['playlists','Playlists'],['ambassadors','Ambassadors'],['roadmap','Feature status'],['updates','Updates']];
function renderOperations(){
 const v=$('view');if(!v)return;
 const body={overview:renderOverview,pipeline:renderPipeline,calendar:renderCalendar,rights:renderRights,playlists:renderPlaylists,ambassadors:renderAmbassadors,roadmap:renderRoadmap,updates:renderUpdates}[selectedSection] || renderOverview;
 v.innerHTML='<div class="livy-section-top"><div><h2>LIVY Operations Command Centre</h2><p class="muted">Your private operational records · no automatic publication or outbound messages</p></div></div><div class="livy-tabs">'+sections.map(([key,name])=>'<button data-command-tab="'+key+'"'+(selectedSection===key?' class="active"':'')+'>'+name+'</button>').join('')+'</div>'+body();
 v.querySelectorAll('[data-command-tab]').forEach(b=>b.onclick=()=>{selectedSection=b.dataset.commandTab;renderOperations()});
 const checkButton=$('livyManualUpdateCheck');
 if(checkButton)checkButton.onclick=async()=>{
   const status=$('livyManualUpdateStatus');
   checkButton.disabled=true;
   status.textContent='Checking for LIVY updates…';
   try {
     const result=window.LivyUpdates
       ? await window.LivyUpdates.check()
       : {message:'LIVY updater is unavailable. Reload when you are online.'};
     status.textContent=result.message;
   } catch(error) {
     status.textContent='Unable to check for updates: '+error.message;
   } finally {checkButton.disabled=false;}
 };
 const forms={recruitForm:['pipeline','name'],rightsForm:['rights','title'],playlistForm:['playlists','name'],ambassadorForm:['ambassadors','name']};
 for(const [id,[collection,field]] of Object.entries(forms)){
   const form=v.querySelector('#'+id);
   if(!form)continue;
   form.onsubmit=e=>{
     e.preventDefault();
     const values=Object.fromEntries(new FormData(form));for(const k in values)values[k]=clean(values[k]);
     if(!values[field])return;
     if(collection==='ambassadors'){
       const n=Number(values.signups);
       if(!Number.isInteger(n)||n<0)return alert('Verified registrations must be a non-negative whole number.');
       values.signups=n;
     }
     persistChange(d=>{d[collection]=Array.isArray(d[collection])?d[collection]:[];d[collection].push({id:uid(),...values,updatedAt:stamp()})},'Added '+collection,values[field]);
   };
 }
 v.querySelectorAll('[data-pipeline-stage]').forEach(input=>input.onchange=()=>{
   const id=input.dataset.pipelineStage;
   persistChange(d=>{const r=(d.pipeline||[]).find(x=>x.id===id);if(r){r.stage=input.value;r.updatedAt=stamp();if(input.value==='onboarded'&&!d.artists.some(a=>norm(a.name)===norm(r.name))){d.artists.push({id:uid(),name:r.name,contact:'',genre:'',dateAdded:today(),status:'profile created',notes:'Added from recruitment pipeline',role:'main'});reconcileAutoTasks(d)}}},'Changed recruitment stage',id);
 });
 for(const collection of ['pipeline','rights','playlists','ambassadors']){
   v.querySelectorAll('[data-'+(collection==='pipeline'||collection==='rights'?collection:collection.slice(0,-1))+'-delete]').forEach(button=>{
     button.onclick=()=>{
       if(!confirm('Remove this '+collection+' record?'))return;
       const id=button.dataset[(collection==='pipeline'?'pipeline':collection.slice(0,-1))+'Delete'];
       persistChange(d=>{d[collection]=(d[collection]||[]).filter(x=>x.id!==id)},'Removed '+collection,id);
     };
   });
 }
 // Update the saved playlist brief, then scan public music metadata.
 v.querySelectorAll('[data-save-playlist-description]').forEach(button=>button.onclick=()=>{
   const id=button.dataset.savePlaylistDescription;
   const field=[...v.querySelectorAll('[data-playlist-description]')]
      .find(x=>x.dataset.playlistDescription===id);
   if(!field)return;
   const value=field.value.trim().slice(0,1000);
   persistChange(d=>{
     const p=(d.playlists||[]).find(x=>x.id===id);
     if(p){p.description=value;p.updatedAt=stamp();}
   },'Updated playlist description',id);
 });
 v.querySelectorAll('[data-scan-playlist]').forEach(button=>button.onclick=()=>{
   if(window.LivyPlaylistScanner){
     window.LivyPlaylistScanner.select(button.dataset.scanPlaylist);
     renderOperations();
   }
 });
 const scanner=window.LivyPlaylistScanner;
 if(scanner&&selectedSection==='playlists'){
   const close=v.querySelector('[data-close-playlist-scanner]');
   if(close)close.onclick=()=>{scanner.select('');renderOperations()};
   const go=v.querySelector('#livyPlaylistRun');
   if(go)go.onclick=()=>{
     const p=items('playlists').find(x=>x.id===scanner.getSelected());
     if(p)void scanner.scan(p,db,()=>{if(page==='command'&&selectedSection==='playlists')renderOperations()});
   };
   v.querySelectorAll('[data-playlist-add-track]').forEach(button=>button.onclick=()=>{
     const playlistId=scanner.getSelected(),p=items('playlists').find(x=>x.id===playlistId);
     const track=p&&scanner.results(p).find(x=>x.id===button.dataset.playlistAddTrack);
     if(!track)return;
     persistChange(d=>{
       d.playlistShortlist=Array.isArray(d.playlistShortlist)?d.playlistShortlist:[];
       if(d.playlistShortlist.some(x=>x.playlistId===playlistId&&x.appleTrackId===track.id))return;
       d.playlistShortlist.push({
         id:uid(),playlistId,appleTrackId:String(track.id),appleArtistId:String(track.artistId),
         title:String(track.title),artist:String(track.artist),date:String(track.date||''),
         genre:String(track.genre||''),country:String(track.country||''),
         url:String(track.url||''),score:String(track.score),source:'Apple iTunes catalogue',dateAdded:today()
       });
     },'Shortlisted playlist song',track.artist+' — '+track.title);
   });
   v.querySelectorAll('[data-playlist-remove-track]').forEach(button=>button.onclick=()=>{
     const id=button.dataset.playlistRemoveTrack;
     persistChange(d=>{d.playlistShortlist=(d.playlistShortlist||[]).filter(x=>x.id!==id)},
       'Removed playlist shortlist song',id);
   });
 }
 const report=$('commandReport');
 if(report)report.onclick=exportOperations;
 const radar=$('syncRadarArtists');
 if(radar)radar.onclick=syncRadarNow;
}
async function syncRadarCatalogue(){
 if(!session||typeof saveRadar!=='function')throw Error('Release Radar is not ready.');
 const artists=catalogueEvidence();
   const saved=await saveRadar(current=>{
     const previous=current.watchlist||[];
     const byId=new Map(previous.filter(x=>x.catalogue_id).map(x=>[String(x.catalogue_id),x]));
     const byName=new Map(previous.filter(x=>x.name).map(x=>[norm(x.name),x]));
     const list=artists.map(a=>{
       const prior=byId.get(String(a.catalogue_id))||byName.get(norm(a.name))||{};
       return {...prior,...a,search_spellings:prior.search_spellings||a.search_spellings||'',baseline_at:prior.baseline_at||today(),baseline_pending:prior.baseline_pending??!Object.keys(prior).length};
     });
     const ids=new Set(list.map(x=>String(x.catalogue_id)));
     list.push(...previous.filter(x=>!x.catalogue_id||!ids.has(String(x.catalogue_id))));
     return {watchlist:list};
   });
   return saved.watchlist.length;
}
async function syncRadarNow(){
 const button=$('syncRadarArtists'),feedback=$('radarSyncFeedback');
 button.disabled=true;feedback.textContent='Synchronising artist list…';
 try{
   const count=await syncRadarCatalogue();
   feedback.textContent='Synchronised '+count+' artists. Profile identification runs during scheduled scans.';
 }catch(error){feedback.textContent='Radar sync unavailable: '+error.message}
 finally{button.disabled=false}
}
let lastRadarDigest='';
const previousSync=sync;
sync=async function(...args){
 const result=await previousSync(...args);
 if(session&&!dirty&&!conflict&&typeof saveRadar==='function'){
   const digest=JSON.stringify(db.artists.map(a=>[a.id,a.name,a.genre,a.role]));
   if(digest!==lastRadarDigest){
     lastRadarDigest=digest;
     try{await syncRadarCatalogue()}catch(error){lastRadarDigest='';console.info('Catalogue-to-radar sync deferred:',error.message)}
   }
 }
 return result;
};
function navButton(dest,label,iconName){
 return '<button type="button" data-mobile-destination="'+dest+'" aria-label="'+label+'" class="'+((page===dest||(dest==='artists'&&page==='artist'))?'active':'')+'"><span aria-hidden="true">'+iconName+'</span><small>'+label+'</small></button>';
}
function setupMobileNavigation(){
 if(document.getElementById('livyMobileNav'))return;
 const workspace=$('workspace');
 const nav=document.createElement('nav');
 nav.id='livyMobileNav';
 nav.setAttribute('aria-label','Mobile application navigation');
 const more=document.createElement('div');more.id='livyMoreMenu';more.hidden=true;more.setAttribute('role','navigation');
 workspace.append(more,nav);
 nav.addEventListener('click',event=>{
   const button=event.target.closest('[data-mobile-destination]');if(!button)return;
   const dest=button.dataset.mobileDestination;
   if(dest==='more'){more.hidden=!more.hidden;return}
   more.hidden=true;page=dest;query='';render();
 });
 more.addEventListener('click',event=>{
   const button=event.target.closest('[data-mobile-destination]');if(!button)return;
   more.hidden=true;
   const dest=button.dataset.mobileDestination;
   if(dest==='updates'){selectedSection='updates';page='command';}
   else page=dest;
   query='';render();
 });
}
function redrawMobile(){
 if(!$('livyMobileNav'))return;
 $('livyMobileNav').innerHTML=navButton('dashboard','Home','⌂')+navButton('artists','Artists','♙')+navButton('releases','Releases','♫')+navButton('tasks','Tasks','✓')+navButton('livy','LIVY','◉')+navButton('more','More','☰');
 $('livyMoreMenu').innerHTML=['command','updates','artists','songs','activity','scanner','radar','analytics'].map(dest=>'<button type="button" data-mobile-destination="'+dest+'">'+(dest==='command'?'Operations':dest==='updates'?'Updates':dest[0].toUpperCase()+dest.slice(1))+'</button>').join('');
}
setupMobileNavigation();
/* Expand the free, database-grounded LIVY assistant without an external AI API. */
const previousLivyAnswer=livyAnswer;
livyAnswer=function(question){
 const q=clean(question).toLowerCase();
 const pipeline=items('pipeline');
 if(/recruit|onboard|contacted artist|artist pipeline/.test(q)){
   const unresolved=pipeline.filter(x=>!['onboarded','declined'].includes(x.stage));
   return 'Recruitment records: '+pipeline.length+'. Outstanding: '+unresolved.length+'.\n'+(unresolved.slice(0,10).map(x=>x.name+' — '+x.stage+'; follow-up '+(x.followUp||'unscheduled')).join('\n')||'No pending artist recruitment records.');
 }
 if(/permission|rights|approval/.test(q)){
   const records=items('rights');
   return 'Recorded permission entries: '+records.length+'. Approved: '+records.filter(x=>x.status==='approved').length+'.\n'+(records.filter(x=>x.status!=='approved').slice(0,10).map(x=>x.title+' — '+x.status).join('\n')||'No outstanding permission records.');
 }
 if(/playlist|soundprint/.test(q)){
   const plans=items('playlists');
   return 'Playlist plans: '+plans.length+'.\n'+(plans.map(x=>x.name+' — '+x.status).join('\n')||'No playlist plans yet.');
 }
 if(/ambassador|campus|sign.?up/.test(q)){
   const a=items('ambassadors');
   return 'Ambassadors: '+a.length+'. Manually reported verified registrations: '+a.reduce((n,x)=>n+(Number(x.signups)||0),0)+'. These numbers are entered in LIVY, not independently verified by LIVY.';
 }
 if(/calendar|upcoming release|what.*releas|schedule/.test(q)){
   const r=db.releases.filter(x=>x.releaseDate&&x.releaseDate>=today()).sort((a,b)=>xDate(a).localeCompare(xDate(b)));
   return 'Upcoming releases: '+r.length+'.\n'+(r.slice(0,10).map(x=>x.releaseDate+' — '+artistName(x.artistId)+' — '+x.title).join('\n')||'No future-dated releases recorded.');
 }
 if(/uploaded track|uploaded song|recorded upload/.test(q)){
   const n=db.releases.filter(x=>x.uploadStatus==='uploaded').reduce((sum,r)=>sum+trackCount(r),0);
   return 'Explicitly recorded WMA-uploaded tracks: '+n+'. Older releases without a confirmed upload status are not counted as verified uploads.';
 }
 if(/artist count|number of artists|how many artists/.test(q)){
   return 'Main catalogue artist records: '+db.artists.filter(x=>x.role!=='collaborator').length+'. Collaborator records: '+db.artists.filter(x=>x.role==='collaborator').length+'.';
 }
 if(/track count|how many songs|catalogue total/.test(q))return 'Registered catalogue tracks: '+catalogueTotal()+'. Explicitly marked uploaded: '+db.releases.filter(r=>r.uploadStatus==='uploaded').reduce((sum,r)=>sum+trackCount(r),0)+'.';
 return previousLivyAnswer(question);
};
function xDate(x){return String(x.releaseDate||'')}
const originalRender=render;
render=function(){
 if(page==='command'){
   const wanted=page;
   page='dashboard';originalRender();page=wanted;
   $('nav').insertAdjacentHTML('beforeend','<button data-action="nav" data-type="command" class="active">Operations</button>');
   renderOperations();
 }else{
   originalRender();
   if($('nav')&&!$('nav').querySelector('[data-type="command"]'))$('nav').insertAdjacentHTML('beforeend','<button data-action="nav" data-type="command">Operations</button>');
 }
 redrawMobile();
};
redrawMobile();
})();