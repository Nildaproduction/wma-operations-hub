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
 const records=items('playlists');
 return '<section class="panel"><h3>Playlist planning</h3><p class="muted">Track proposed playlists and curatorial status. This does not publish to streaming services.</p><form class="livy-form" id="playlistForm"><label>Playlist name<input name="name" required maxlength="150" placeholder="SoundPrint: Artist"></label><label>Artist or theme<input name="artist" maxlength="150"></label><label>Status<select name="status">'+options(['idea','in preparation','ready for review','published'],'idea')+'</select></label><button class="primary">Add playlist plan</button></form></section><section class="panel"><h3>Planned playlists · '+records.length+'</h3>'+
 (records.length?records.map(r=>'<div class="livy-item"><strong>'+html(r.name)+'</strong>'+phase(r.status)+'<small>'+html(r.artist||'No artist assigned')+'</small><button data-playlist-delete="'+html(r.id)+'">Remove</button></div>').join(''):empty('No playlist plans yet.'))+'</section>';
}
function renderPlaylistRecommendations(){
 const engine=window.LivyPlaylistRecommendations;
 return engine ? engine.render(db) :
   '<section class="panel"><h3>Playlist Recommendations</h3><p class="muted">Recommendation module unavailable. Check the application asset loading.</p></section>';
}
function savePlaylistShortlist(track){
 const id='apple:'+String(track.id);
 if(items('playlistShortlist').some(x=>x.id===id)){
   alert('This track is already in the shortlist.');return;
 }
 persistChange(d=>{
   d.playlistShortlist=Array.isArray(d.playlistShortlist)?d.playlistShortlist:[];
   if(d.playlistShortlist.some(x=>x.id===id))return;
   d.playlistShortlist.push({
     id,appleTrackId:String(track.id),appleArtistId:String(track.artistId),
     artist:String(track.artist),title:String(track.title),
     country:String(track.country),date:String(track.date||''),
     genre:String(track.genre||''),url:String(track.url||''),
     score:Number(track.score)||0,source:'Apple iTunes Search API',
     savedAt:stamp()
   });
 },'Added playlist shortlist song',String(track.artist)+' — '+String(track.title));
}
function removePlaylistShortlist(id){
 persistChange(d=>{
   d.playlistShortlist=(d.playlistShortlist||[]).filter(x=>x.id!==id);
 },'Removed playlist shortlist song',id);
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
    ['Playlist planning',[['Playlist','Artist','Status'],...items('playlists').map(x=>[x.name,x.artist||'',x.status])]],
    ['Ambassadors',[['Name','Campus','Verified registrations'],...items('ambassadors').map(x=>[x.name,x.campus||'',x.signups||0])]],
    ['Release calendar',[['Date','Release','Artist'],...db.releases.filter(r=>r.releaseDate).map(r=>[r.releaseDate,r.title,artistName(r.artistId)])]]
  ];
  download(xlsx(sheets),'LIVY-operations-'+today()+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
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
  ['Full generative AI assistant','Not connected'],
  ['Team-specific secure permissions','Not yet implemented'],
  ['Cross-platform verified stream counts','Requires authorised source data']
 ];
 return '<section class="panel"><h3>Feature delivery status</h3><p class="muted">Software version and feature completion are different. These statuses describe what is present in the application code.</p>'+features.map(([name,status])=>'<div class="livy-item"><strong>'+html(name)+'</strong><small>'+html(status)+'</small></div>').join('')+'</section>';
}
const sections=[['overview','Overview'],['pipeline','Recruitment'],['calendar','Calendar'],['rights','Rights'],['playlists','Playlists'],['recommendations','Recommendations'],['ambassadors','Ambassadors'],['roadmap','Feature status']];
function renderOperations(){
 const v=$('view');if(!v)return;
 const body={overview:renderOverview,pipeline:renderPipeline,calendar:renderCalendar,rights:renderRights,playlists:renderPlaylists,recommendations:renderPlaylistRecommendations,ambassadors:renderAmbassadors,roadmap:renderRoadmap}[selectedSection] || renderOverview;
 v.innerHTML='<div class="livy-section-top"><div><h2>LIVY Operations Command Centre</h2><p class="muted">Your private operational records · no automatic publication or outbound messages</p></div></div><div class="livy-tabs">'+sections.map(([key,name])=>'<button data-command-tab="'+key+'"'+(selectedSection===key?' class="active"':'')+'>'+name+'</button>').join('')+'</div>'+body();
 v.querySelectorAll('[data-command-tab]').forEach(b=>b.onclick=()=>{selectedSection=b.dataset.commandTab;renderOperations()});
 if(selectedSection==='recommendations'&&window.LivyPlaylistRecommendations){
   window.LivyPlaylistRecommendations.bind(v,db,()=>db,savePlaylistShortlist,removePlaylistShortlist);
 }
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
 return '<button type="button" data-mobile-destination="'+dest+'" aria-label="'+label+'" class="'+(page===dest?'active':'')+'"><span aria-hidden="true">'+iconName+'</span><small>'+label+'</small></button>';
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
   more.hidden=true;page=button.dataset.mobileDestination;query='';render();
 });
}
function redrawMobile(){
 if(!$('livyMobileNav'))return;
 $('livyMobileNav').innerHTML=navButton('dashboard','Home','⌂')+navButton('releases','Music','♫')+navButton('livy','LIVY','◉')+navButton('tasks','Tasks','✓')+navButton('more','More','☰');
 $('livyMoreMenu').innerHTML=['command','artists','songs','activity','scanner','radar','analytics'].map(dest=>'<button type="button" data-mobile-destination="'+dest+'">'+(dest==='command'?'Operations':dest[0].toUpperCase()+dest.slice(1))+'</button>').join('');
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
 if(/playlist recommendation|recommend.*r.?n.?b|top playlist songs|ranked tracks/.test(q)){
   const e=window.LivyPlaylistRecommendations;
   const a=e?e.resultsArtists():[],songs=e?e.resultsSongs():[];
   return 'Playlist data-ranked suggestions: '+a.length+' artist profiles searched; '+songs.length+
     ' official Apple track records returned. Top suggestions: '+(songs.slice(0,5).map(x=>x.artist+' — '+x.title+' ('+x.score+'/100 fit score)').join('; ')||'Open Operations → Recommendations and select Find verified recommendations.')+
     '. Scores indicate genre, recency, Apple metadata and WMA catalogue evidence—not plays or popularity.';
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