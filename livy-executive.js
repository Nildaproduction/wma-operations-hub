/* LIVY 6.0 — Executive Operations. Standalone extension of existing owner-scoped workspace.
   All financial and performance data here comes exclusively from user-entered records. */
(() => {
'use strict';
const html=x=>esc(x);
const datasets={
 inbox:{label:'Operations Inbox',key:'operationsInbox',idField:'subject',fields:[
  ['subject','Request / subject','text',true],
  ['category','Category',['Artist submission','Release request','Catalogue correction','Partnership enquiry','Staff update','Support','Other'],true],
  ['source','Received via',['Manual','Email (manual entry)','Artist form (manual entry)','Phone','Meeting','Other'],true],
  ['priority','Priority',['Critical','High','Normal','Low'],true],
  ['status','Status',['Pending','In progress','Waiting','Completed','Rejected'],true],
  ['owner','Assigned to','text',true],
  ['due','Follow-up / deadline','date'],
  ['notes','Description and notes','textarea']]},
 partnerships:{label:'Partnership Pipeline',key:'operationsPartnerships',idField:'organization',fields:[
  ['organization','Partner / organisation','text',true],
  ['category','Type',['Telecom','University','Music label','Media','Promoter','Platform','Other'],true],
  ['stage','Stage',['Research','Contacted','In discussion','Proposal sent','Agreement','Declined'],true],
  ['nextAction','Next action','text'],
  ['due','Follow-up date','date'],
  ['notes','Notes','textarea']]},
 campaigns:{label:'Campaign Manager',key:'operationsCampaigns',idField:'name',fields:[
  ['name','Campaign name','text',true],
  ['territory','Country / territory','text'],
  ['channel','Channel',['WhatsApp','Instagram','TikTok','YouTube','Campus','Multi-channel','Other'],true],
  ['status','Stage',['Planned','Active','Paused','Completed'],true],
  ['start','Start date','date'],['due','End date','date'],
  ['goal','Target / objective','text'],['notes','Notes','textarea']]},
 finance:{label:'Finance Register',key:'operationsFinance',idField:'description',fields:[
  ['description','Transaction description','text',true],
  ['kind','Record type',['Expense','Income','Budget request'],true],
  ['amount','Amount','number',true],['currency','Currency',['KES','EUR','USD'],true],
  ['status','Approval / payment status',['Draft','Pending approval','Approved','Paid','Rejected'],true],
  ['date','Entry date','date',true],['notes','Supporting reference (no secrets)','textarea']]},
 incidents:{label:'Issue & Incident Centre',key:'operationsIncidents',idField:'title',fields:[
  ['title','Issue title','text',true],
  ['severity','Severity',['Critical','High','Normal','Low'],true],
  ['status','Status',['Open','Investigating','Waiting','Resolved'],true],
  ['due','Review deadline','date'],['owner','Responsible person','text'],
  ['notes','Impact, evidence and resolution notes','textarea']]},
 decisions:{label:'Executive Decision Log',key:'operationsDecisions',idField:'title',fields:[
  ['title','Decision / approval subject','text',true],
  ['status','Decision status',['Pending','Approved','Rejected','Deferred'],true],
  ['date','Decision date','date'],['owner','Decision maker','text',true],
  ['rationale','Reason and expected outcome','textarea']]},
 contracts:{label:'Contracts Register',key:'operationsContracts',idField:'title',fields:[
  ['title','Agreement / contract','text',true],
  ['counterparty','Artist / organisation','text'],
  ['status','Status',['Draft','Pending signature','Active','Expiring','Ended'],true],
  ['due','Renewal / expiry date','date'],
  ['reference','Private document reference (do not upload)','text'],
  ['notes','Obligations / notes','textarea']]},
 targets:{label:'Targets & OKRs',key:'operationsTargets',idField:'name',fields:[
  ['name','Target / key result','text',true],
  ['metric','Measurement',['Artists onboarded','Registered tracks','Recorded uploads','Ambassador sign-ups','Completed tasks','Manual progress'],true],
  ['goal','Goal','number',true],['progress','Manual progress (only for Manual progress)','number'],
  ['due','Target date','date'],['notes','Notes','textarea']]}
};
const nav=[
 ['overview','Overview','layout-dashboard'],['inbox','Inbox','inbox'],
 ['targets','Targets','target'],['partnerships','Partnerships','handshake'],
 ['campaigns','Campaigns','megaphone'],['finance','Finance','wallet'],
 ['incidents','Incidents','alert-triangle'],['decisions','Decisions','clipboard-check'],
 ['contracts','Contracts','file-check'],['releases','Release Quality','shield-check'],
 ['intelligence','Music Intelligence','chart-line'],['recommendations','Song Discovery','music'],
 ['reports','Reports','file-bar-chart'],['readiness','System Health','activity']
];
let section='overview', filter='All',edit=null, chartCountry='ke',chartStatus='Not checked',charts=[],chartChecked='',chartError='',reportFrom='',reportTo='';
const arr=key=>Array.isArray(db[key])?db[key]:[];
const text=x=>String(x||'').trim();
const humanOwner='Head of Operations (You)';
const todayISO=()=>today();
const isLate=(r)=>r.due&&r.due<todayISO()&&!['Completed','Resolved','Approved','Paid','Rejected','Declined','Ended'].includes(r.status);
const daysFuture=(n)=>{const d=new Date();d.setDate(d.getDate()+n);return date(d);};
function saveData(collection,mutator,action,record) {
 if(!session){alert('Sign in first.');return false;}
 const d=clone();
 d[collection]=Array.isArray(d[collection])?d[collection]:[];
 mutator(d[collection],d);
 log(d,action,collection,record);
 if(!commit(d))return false;
 renderExecutive();return true;
}
function safeNum(x) {const n=Number(x);return Number.isFinite(n)&&n>=0?n:0;}
function progressFor(record){
 switch(record.metric){
 case 'Artists onboarded':return arr('artists').filter(x=>x.role!=='collaborator'&&x.status==='live').length;
 case 'Registered tracks':return catalogueTotal();
 case 'Recorded uploads':return uploadedTotal();
 case 'Ambassador sign-ups':return arr('ambassadors').reduce((sum,x)=>sum+safeNum(x.signups),0);
 case 'Completed tasks':return arr('tasks').filter(x=>x.status==='done').length;
 default:return safeNum(record.progress);
 }
}
function pill(status) {return '<span class="ex-pill">'+html(status||'Unspecified')+'</span>';}
function stat(label,count,caption=''){
 return '<div class="ex-stat"><span>'+html(label)+'</span><strong>'+html(count)+'</strong><small>'+html(caption)+'</small></div>';
}
function topbar(){
 return '<div class="ex-heading"><div><small>WMA UNITED AFRICA · KENYA</small>'+
  '<h2>LIVY Head of Operations</h2><p>Executive command centre · Your private, synchronised workspace</p></div>'+
  '<button id="exMeet" type="button">📹 AI Meeting</button></div>';
}
function overview(){
 const openInbox=arr('operationsInbox').filter(x=>!['Completed','Rejected'].includes(x.status));
 const openIssues=arr('operationsIncidents').filter(x=>x.status!=='Resolved');
 const overdue=arr('tasks').filter(x=>x.status==='pending'&&x.dueDate&&x.dueDate<todayISO());
 const pending=arr('operationsDecisions').filter(x=>x.status==='Pending');
 const due=[...openInbox,...openIssues,...arr('operationsPartnerships')].filter(isLate);
 const next=arr('releases').filter(x=>x.releaseDate&&x.releaseDate>=todayISO()).sort((a,b)=>a.releaseDate.localeCompare(b.releaseDate));
 const targets=arr('operationsTargets').slice(0,6);
 return '<div class="ex-stats">'+stat('Open inbox',openInbox.length,'Unresolved requests')+
 stat('Pending decisions',pending.length,'Awaiting review')+
 stat('Operational issues',openIssues.length,'Unresolved incidents')+
 stat('Overdue',overdue.length+due.length,'Tasks and recorded cases')+'</div>'+
 '<div class="ex-columns"><section class="ex-surface"><div class="ex-card-head"><h3>Priorities requiring you</h3><button data-ex-tab="inbox">Open inbox</button></div>'+
 (openInbox.length?openInbox.slice(0,6).map(x=>'<div class="ex-list-row"><div><strong>'+html(x.subject)+'</strong><small>'+html(x.category)+' · '+html(x.priority)+' · '+html(x.due||'No due date')+'</small></div>'+pill(x.status)+'</div>').join(''):'<p class="muted">No pending inbox cases. Add requests as they arrive.</p>')+
 '</section><section class="ex-surface"><div class="ex-card-head"><h3>Operations snapshot</h3><button data-ex-tab="releases">Review releases</button></div>'+
 '<div class="ex-mini-stats">'+stat('Artists',arr('artists').filter(x=>x.role!=='collaborator').length)+stat('Tracks',catalogueTotal())+
 stat('Marked uploaded',uploadedTotal())+stat('Recruitment',arr('pipeline').filter(x=>!['onboarded','declined'].includes(x.stage)).length)+'</div>'+
 '<h4>Upcoming releases</h4>'+(next.length?next.slice(0,4).map(x=>'<div class="ex-list-row"><span>'+html(x.title)+' — '+html(artistName(x.artistId))+'</span><small>'+html(x.releaseDate)+'</small></div>').join(''):'<p class="muted">No dated future releases recorded.</p>')+
 '</section></div>'+
 '<div class="ex-columns"><section class="ex-surface"><div class="ex-card-head"><h3>Targets</h3><button data-ex-tab="targets">Manage goals</button></div>'+
 (targets.length?targets.map(t=>{const total=safeNum(t.goal),v=progressFor(t);return '<div class="ex-target"><div><strong>'+html(t.name)+'</strong><small>'+html(v)+' / '+html(total)+' · '+html(t.due||'No deadline')+'</small></div><progress max="'+Math.max(1,total)+'" value="'+Math.min(v,Math.max(1,total))+'"></progress></div>'}).join(''):'<p class="muted">No targets added yet. Create measurable monthly goals.</p>')+
 '</section><section class="ex-surface"><h3>Connected modules</h3><div class="ex-chips"><span>Catalogue & Releases</span><span>Recruitment</span><span>Playlist Scanner</span><span>Gemini Vision & Voice</span><span>Release Radar</span><span>AI Meeting Room</span></div>'+
 '<p class="muted">Only the existing workspace and authorised source results are counted. Streaming totals are not inferred.</p></section></div>';
}
function fieldInput(k,label,kind,required,value){
 const attr='name="'+html(k)+'" '+(required?'required':'');
 if(Array.isArray(kind))return '<label>'+html(label)+'<select '+attr+'>'+kind.map(opt=>'<option value="'+html(opt)+'"'+(opt===value?' selected':'')+'>'+html(opt)+'</option>').join('')+'</select></label>';
 if(kind==='textarea')return '<label class="ex-wide">'+html(label)+'<textarea '+attr+' maxlength="2500" rows="3">'+html(value||'')+'</textarea></label>';
 return '<label>'+html(label)+'<input '+attr+' type="'+(kind==='number'?'number':kind==='date'?'date':'text')+'" '+
 (kind==='number'?'min="0" step="any" ':'maxlength="240" ')+'value="'+html(value||'')+'"></label>';
}
function labelFor(r,d){
 const primary=r[d.idField]||'Untitled';
 const secondary=d.fields.filter(x=>!['notes','rationale','reference'].includes(x[0])&&x[0]!==d.idField).slice(0,3).map(x=>r[x[0]]).filter(Boolean).join(' · ');
 return {primary,secondary};
}
function recordCard(r,d){
 const x=labelFor(r,d);
 const status=r.status||r.stage||r.priority||'Recorded';
 return '<div class="ex-entry"><div class="ex-entry-main"><strong>'+html(x.primary)+'</strong>'+
 '<small>'+html(x.secondary)+'</small><p>'+html(r.notes||r.rationale||'')+'</p></div><div class="ex-entry-actions">'+pill(status)+
 '<button type="button" data-ex-edit="'+html(r.id)+'">Edit</button><button type="button" data-ex-delete="'+html(r.id)+'">Delete</button></div></div>';
}
function board(which){
 const d=datasets[which], records=arr(d.key);
 const open=which==='inbox';
 const filtered=filter==='All'?records:records.filter(x=>x.status===filter||x.stage===filter||x.priority===filter);
 const statuses=open?['All','Pending','In progress','Waiting','Completed','Critical','High']:['All'];
 const owner=which==='inbox'?'<p class="ex-owner-note">Solo mode: you are the default case owner. Staff accounts and secure team delegation are not yet enabled. Your own assignments remain available when team support is added.</p>':'';
 return '<div class="ex-section-head"><div><h3>'+html(d.label)+'</h3><p>'+records.length+' records · Private owner-scoped workspace</p></div>'+
 '<button class="primary" id="exNew" type="button">+ Add record</button></div>'+owner+
 (open?'<div class="ex-filter"><label>View<select id="exFilter">'+statuses.map(s=>'<option'+(s===filter?' selected':'')+'>'+html(s)+'</option>').join('')+'</select></label></div>':'')+
 '<section class="ex-surface">'+(filtered.length?filtered.slice().sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))).map(x=>recordCard(x,d)).join(''):'<p class="muted">No entries in this view.</p>')+'</section>'+
 '<dialog id="exEditor" class="ex-editor"><form id="exForm"><h3>'+html(edit?'Edit ':'Add ')+html(d.label)+'</h3>'+
 '<div class="ex-form">'+d.fields.map(([k,label,kind,required])=>fieldInput(k,label,kind,required,edit?.[k]??(k==='owner'?'Head of Operations (You)':k==='date'?todayISO():k==='status'?'Pending':''))).join('')+'</div>'+
 '<div class="tools"><button type="submit" class="primary">Save record</button><button id="exCancel" type="button">Cancel</button></div>'+
 '<small>Records are saved to your private LIVY workspace after confirmation. No external messages or payments are sent.</small></form></dialog>';
}
function bindBoard(which){
 const def=datasets[which];if(!def)return;
 const open=$('exEditor'),newBtn=$('exNew'),form=$('exForm');
 if(newBtn)newBtn.onclick=()=>{edit=null;renderExecutive();$('exEditor')?.showModal()};
 $('exCancel')?.addEventListener('click',()=>open?.close());
 $('exFilter')?.addEventListener('change',e=>{filter=e.target.value;renderExecutive()});
 document.querySelectorAll('[data-ex-edit]').forEach(btn=>btn.onclick=()=>{
  edit=arr(def.key).find(x=>x.id===btn.dataset.exEdit)||null;
  renderExecutive();$('exEditor')?.showModal();
 });
 document.querySelectorAll('[data-ex-delete]').forEach(btn=>btn.onclick=()=>{
  const current=arr(def.key).find(x=>x.id===btn.dataset.exDelete);
  if(!current||!confirm('Remove '+(current[def.idField]||'this record')+'?'))return;
  saveData(def.key,list=>{const i=list.findIndex(x=>x.id===current.id);if(i!==-1)list.splice(i,1)},'Removed',current[def.idField]);
 });
 if(form)form.onsubmit=e=>{
  e.preventDefault();
  const values=Object.fromEntries(new FormData(form).entries());
  for(const k of Object.keys(values))values[k]=text(values[k]).slice(0,2500);
  if(!values[def.idField])return;
  if(which==='inbox')values.owner=humanOwner;
  if(which==='decisions')values.owner=humanOwner;
  if(which==='finance'&&!Number.isFinite(Number(values.amount)))return alert('Enter a valid amount.');
  if(which==='targets'&&!Number.isFinite(Number(values.goal)))return alert('Enter a valid goal.');
  const id=edit?.id||uid(),label=values[def.idField];
  const stampNow=stamp();
  if(saveData(def.key,list=>{
    const old=list.findIndex(x=>x.id===id);
    const record={...(old===-1?{}:list[old]),...values,id,updatedAt:stampNow,createdAt:edit?.createdAt||stampNow};
    if(old<0)list.push(record);else list[old]=record;
  },edit?'Updated':'Added',label)){edit=null;open?.close()}
 };
}
function releaseQuality(){
 const issues=[];
 for(const release of arr('releases')){
  const artist=arr('artists').find(x=>x.id===release.artistId);
  const songs=arr('songs').filter(x=>x.releaseId===release.id);
  const missing=[];
  if(!release.releaseDate)missing.push('Release date not recorded');
  if(release.uploadStatus==='uploaded'&&!release.uploadDate)missing.push('Upload date missing');
  if(!songs.length)missing.push('Detailed tracklist not entered (aggregate count may still exist)');
  if(!artist)missing.push('Artist link unavailable');
  if(missing.length)issues.push({release,artist:artist?.name||'',missing});
 }
 return '<section class="ex-surface"><h3>Release Quality Inspector</h3>'+
 '<p>These checks review locally recorded metadata only. They cannot verify rights ownership, actual distribution delivery, technical audio quality, ISRC validity or streaming-platform acceptance.</p>'+
 '<div class="ex-mini-stats">'+stat('Releases',arr('releases').length)+stat('Needs review',issues.length)+
 stat('Detailed songs',arr('songs').length)+'</div>'+
 (issues.length?issues.slice(0,100).map(x=>'<div class="ex-entry"><div><strong>'+html(x.release.title)+'</strong><small>'+html(x.artist)+'</small><ul>'+x.missing.map(y=>'<li>'+html(y)+'</li>').join('')+'</ul></div></div>').join(''):'<p class="muted">No issues found by these limited checks.</p>')+
 '<p class="muted">Go to Music → Releases or Songs to correct the source records.</p></section>';
}
const countryNames={"ke":"Kenya","tz":"Tanzania","ug":"Uganda","rw":"Rwanda","bi":"Burundi","cd":"DR Congo","cm":"Cameroon","ci":"Côte d’Ivoire","bj":"Benin","za":"South Africa","ng":"Nigeria","gh":"Ghana","sn":"Senegal","ao":"Angola","zm":"Zambia","zw":"Zimbabwe","mz":"Mozambique","bw":"Botswana","na":"Namibia","mu":"Mauritius","eg":"Egypt","ma":"Morocco","fr":"France","gb":"United Kingdom","us":"United States"};
function intelligence(){
 return '<section class="ex-surface"><div class="ex-card-head"><h3>Apple Music Country Charts</h3><small>Official source · Timestamp required</small></div>'+
 '<p class="muted">This module requests public Apple Music most-played chart data for the selected territory. These are Apple rankings, not combined Spotify, TikTok or YouTube statistics.</p>'+
 '<div class="tools"><label>Country<select id="exCountry">'+Object.entries(countryNames).map(([code,name])=>'<option value="'+code+'"'+(code===chartCountry?' selected':'')+'>'+html(name)+'</option>').join('')+'</select></label>'+
 '<button class="primary" type="button" id="exCharts">Fetch chart</button></div>'+
 '<p class="ex-status" role="status">'+html(chartStatus)+(chartChecked?' · Checked '+html(chartChecked):'')+'</p>'+
 (chartError?'<p class="ex-error">'+html(chartError)+'</p>':'')+
 (charts.length?'<ol class="ex-chart-list">'+charts.map(x=>'<li><strong>'+html(x.name)+'</strong><small>'+html(x.artistName)+'</small>'+(x.url?'<a href="'+html(x.url)+'" target="_blank" rel="noopener noreferrer">Apple Music</a>':'')+'</li>').join('')+'</ol>':'<p class="muted">No live chart results loaded. Rankings are not invented.</p>')+
 '</section><section class="ex-surface"><h3>Other platform connections</h3>'+
 '<p>Provider-specific integration or licensing is required before displaying verified, country-specific TikTok, Instagram, YouTube and Spotify analytics. No fabricated trends or stream counts.</p>'+
 '<div class="ex-connections">'+
 '<div><strong>TikTok</strong>'+pill('Not connected')+'</div>'+
 '<div><strong>Instagram</strong>'+pill('Not connected')+'</div>'+
 '<div><strong>YouTube</strong>'+pill('Not connected')+'</div>'+
 '<div><strong>Spotify</strong>'+pill('Not connected')+'</div></div></section>';
}
async function fetchCharts(){
 const btn=$('exCharts');if(btn)btn.disabled=true;
 chartError='';chartStatus='Fetching official Apple music chart…';
 renderExecutive();
 try{
  await refresh();
  const response=await request('/functions/v1/livy-ai',{method:'POST',body:JSON.stringify({mode:'charts',country:chartCountry})});
  if(!Array.isArray(response.results))throw Error('Invalid chart response');
  charts=response.results;
  chartChecked=String(response.checkedAt||new Date().toISOString());
  chartStatus=response.source==='Apple Marketing Tools RSS'?'Apple chart data received':'Source not verified';
 }catch(e){charts=[];chartError=String(e.message||e);chartStatus='Not available';}
 renderExecutive();
}
function recommendations(){
 const engine=window.LivyPlaylistRecommendations;
 return engine?engine.render(db):'<section class="ex-surface"><h3>Music Recommendations</h3><p>The playlist recommendation module did not load. Retry after reinstalling the latest app update.</p></section>';
}
function report(){
 const due=arr('operationsInbox').filter(isLate),ops=arr('operationsIncidents').filter(x=>x.status!=='Resolved');
 const tasks=arr('tasks').filter(x=>x.status==='pending');
 const financial=arr('operationsFinance').filter(x=>['Paid','Approved'].includes(x.status));
 const chunks=[
  ['Open inbox cases',arr('operationsInbox').filter(x=>!['Completed','Rejected'].includes(x.status)).length],
  ['Overdue inbox cases',due.length],
  ['Unresolved incidents',ops.length],
  ['Pending decisions',arr('operationsDecisions').filter(x=>x.status==='Pending').length],
  ['Pending tasks',tasks.length],
  ['Main catalogue artists',arr('artists').filter(x=>x.role!=='collaborator').length],
  ['Registered tracks',catalogueTotal()],
  ['Tracks marked uploaded',uploadedTotal()],
  ['Recruitment records',arr('pipeline').length],
  ['Campus ambassadors',arr('ambassadors').length],
  ['Manually recorded sign-ups',arr('ambassadors').reduce((n,x)=>n+safeNum(x.signups),0)],
  ['Financial entries marked approved or paid',financial.length]
 ];
 return '<section class="ex-surface"><h3>Executive Reports</h3>'+
 '<p>All figures are taken from the currently signed-in LIVY workspace. They are not independent confirmation of streams, payments or release delivery.</p>'+
 '<div class="ex-mini-stats">'+chunks.map(x=>stat(x[0],x[1])).join('')+'</div>'+
 '<div class="tools"><button id="exReportTxt" class="primary" type="button">Download report (.txt)</button>'+
 '<button id="exReportCsv" type="button">Export snapshot (.csv)</button>'+
 '<button id="exReportJson" type="button">Download records (.json)</button></div>'+
 '<h4>Open action items</h4>'+
 (tasks.length?'<ul>'+tasks.slice(0,12).map(x=>'<li>'+html(x.task)+' · '+html(x.dueDate||'Unscheduled')+'</li>').join('')+'</ul>':'<p class="muted">No pending tasks recorded.</p>')+
 '</section>';
}
function makeReport(kind){
 const inbox=arr('operationsInbox'),issues=arr('operationsIncidents'),tasks=arr('tasks');
 const metrics={
  date:todayISO(),generatedFrom:'LIVY owner-scoped records (not externally verified)',
  artists:arr('artists').filter(x=>x.role!=='collaborator').length,
  registeredTracks:catalogueTotal(),markedUploadedTracks:uploadedTotal(),
  inboxOpen:inbox.filter(x=>!['Completed','Rejected'].includes(x.status)).length,
  issuesOpen:issues.filter(x=>x.status!=='Resolved').length,
  tasksPending:tasks.filter(x=>x.status==='pending').length,
  recruitment:arr('pipeline').length,
  ambassadors:arr('ambassadors').length,
  recordedSignups:arr('ambassadors').reduce((n,x)=>n+safeNum(x.signups),0)
 };
 if(kind==='json')return download(JSON.stringify({metrics,inbox,issues,targets:arr('operationsTargets'),partnerships:arr('operationsPartnerships'),campaigns:arr('operationsCampaigns'),decisions:arr('operationsDecisions')},null,2),
  'LIVY-executive-'+todayISO()+'.json','application/json');
 if(kind==='csv'){
  const csv=Object.entries(metrics).map(([a,b])=>[a,String(b)].map(v=>'"'+v.replace(/"/g,'""')+'"').join(',')).join('\r\n');
  return download('Metric,Value\r\n'+csv,'LIVY-executive-'+todayISO()+'.csv','text/csv');
 }
 const lines=['WMA UNITED AFRICA — EXECUTIVE OPERATIONS REPORT','Date: '+todayISO(),
   'Generated from manually maintained LIVY records; no external verification.',
   '',...Object.entries(metrics).map(([k,v])=>k+': '+v),
   '', 'Pending tasks:',...tasks.filter(x=>x.status==='pending').slice(0,30).map(x=>'- '+x.task+' · '+(x.dueDate||'No deadline')),
   '','Unresolved incidents:',...issues.filter(x=>x.status!=='Resolved').slice(0,30).map(x=>'- '+x.title+' · '+x.severity+' · '+x.status)];
 return download(lines.join('\n'),'LIVY-executive-'+todayISO()+'.txt','text/plain');
}
function health(){
 const checks=[
  ['Workspace login',session?'Authenticated':'Not authenticated'],
  ['Supabase sync',dirty?'Unsynchronised changes':conflict?'Sync conflict':busy?'Syncing':'Check Sync Now for latest status'],
  ['LIVY version',window.LivyUpdates?.version||'Unknown'],
  ['Gemini AI','Configured backend · authenticated live response not guaranteed'],
  ['One-to-one AI meeting','Camera and screen preview; explicit still frames'],
  ['Smart playlist scanner',window.LivyPlaylistScanner?'Installed':'Module unavailable'],
  ['Song recommendation engine',window.LivyPlaylistRecommendations?'Installed':'Module unavailable'],
  ['Apple country charts',chartStatus],
  ['Team accounts','Not implemented; use solo mode'],
  ['TikTok/Instagram/YouTube analytics','Not connected'],
  ['WhatsApp Business','Not connected; charges may apply'],
  ['Financial system integrations','Not connected; manual records only'],
  ['Scheduled device push alerts','Not implemented']
 ];
 return '<section class="ex-surface"><h3>System Health & Delivery Status</h3>'+
 '<p>This screen reports actual installed modules and integration limitations, rather than marking every proposed feature complete.</p>'+
 checks.map(x=>'<div class="ex-list-row"><strong>'+html(x[0])+'</strong><small>'+html(x[1])+'</small></div>').join('')+
 '<div class="tools"><button id="exSync" class="primary" type="button">Sync Now</button>'+
 '<button id="exCheckVersion" type="button">Check for updates</button></div>'+
 '<p id="exHealthStatus" role="status" class="muted"></p></section>';
}
function renderExecutive(){
 if(page!=='executive')return;
 if(section==='intelligence'&&window.LivyIntelligence){section='overview';page='analytics';query='';render();return;}
 const v=$('view');if(!v)return;
 const sections={
  overview:overview,inbox:()=>board('inbox'),targets:()=>board('targets'),partnerships:()=>board('partnerships'),
  campaigns:()=>board('campaigns'),finance:()=>board('finance'),incidents:()=>board('incidents'),
  decisions:()=>board('decisions'),contracts:()=>board('contracts'),releases:releaseQuality,
  intelligence,recommendations,reports:report,readiness:health
 };
 v.innerHTML='<div class="ex-root">'+topbar()+'<div class="ex-nav" role="navigation" aria-label="Executive modules">'+
 nav.map(([id,label])=>'<button type="button" data-ex-tab="'+id+'" class="'+(section===id?'active':'')+'">'+html(label)+'</button>').join('')+
 '</div>'+(sections[section]||overview)()+'</div>';
 v.querySelectorAll('[data-ex-tab]').forEach(b=>b.onclick=()=>{
  section=b.dataset.exTab;filter='All';edit=null;if(section==='intelligence'&&window.LivyIntelligence){section='overview';page='analytics';query='';render();return;}renderExecutive()
 });
 const meet=$('exMeet');if(meet)meet.onclick=()=>{if(window.LivyMeetingRoom)window.LivyMeetingRoom.open();else alert('Meeting Room unavailable.');};
 if(datasets[section])bindBoard(section);
 if(section==='intelligence'){
  const country=$('exCountry');if(country)country.onchange=e=>{chartCountry=e.target.value;charts=[];chartChecked='';chartStatus='Not checked';chartError='';renderExecutive()};
  const run=$('exCharts');if(run)run.onclick=fetchCharts;
 }
 if(section==='recommendations'&&window.LivyPlaylistRecommendations){
  window.LivyPlaylistRecommendations.bind(v,db,()=>db,
   track=>{
    const id='apple:'+String(track.id);
    if(arr('playlistShortlist').some(x=>x.id===id))return alert('This song already appears in your shortlist.');
    saveData('playlistShortlist',list=>list.push({
     id,appleTrackId:String(track.id),appleArtistId:String(track.artistId),artist:String(track.artist),
     title:String(track.title),country:String(track.country),date:String(track.date||''),
     genre:String(track.genre||''),url:String(track.url||''),score:Number(track.score)||0,
     source:'Apple iTunes metadata',savedAt:stamp()
    }),'Shortlisted track',String(track.title));
   },
   id=>saveData('playlistShortlist',list=>{const i=list.findIndex(x=>x.id===id);if(i>=0)list.splice(i,1)},'Removed shortlist song',id));
 }
 if(section==='reports'){
  $('exReportTxt').onclick=()=>makeReport('text');
  $('exReportCsv').onclick=()=>makeReport('csv');
  $('exReportJson').onclick=()=>makeReport('json');
 }
 if(section==='readiness'){
  $('exSync').onclick=async()=>{const s=$('exHealthStatus');s.textContent='Synchronising…';await sync();s.textContent=$('syncStatus')?.textContent||'Sync check completed.';};
  $('exCheckVersion').onclick=async()=>{const s=$('exHealthStatus');s.textContent='Checking published version…';try{s.textContent=(await window.LivyUpdates.check()).message}catch(e){s.textContent=e.message}};
 }
}
const oldRender=render;
render=function(){
 const executive=page==='executive';
 if(executive){page='dashboard';oldRender();page='executive';}
 else oldRender();
 const menu=$('nav');
 if(menu&&!menu.querySelector('[data-type="executive"]')){
  menu.insertAdjacentHTML('afterbegin','<button data-action="nav" data-type="executive" class="'+(executive?'active':'')+'">Executive</button>');
 }
 const mobile=$('livyMobileNav');
 if(mobile){
  const home=mobile.querySelector('[data-mobile-destination="dashboard"]');
  if(home){home.dataset.mobileDestination='executive';home.classList.toggle('active',executive||page==='dashboard');home.querySelector('small').textContent='Executive';}
 }
 const more=$('livyMoreMenu');
 if(more&&!more.querySelector('[data-mobile-destination="executive"]')){
  more.insertAdjacentHTML('afterbegin','<button data-mobile-destination="executive" type="button">Executive</button>');
 }
 if(executive)renderExecutive();
 if(page==='dashboard'&&!document.getElementById('exDashboardShortcut')){
  const target=$('view');
  if(target)target.insertAdjacentHTML('afterbegin','<div class="ex-home-shortcut"><strong>Head of Operations</strong><span>Inbox · Team-ready operations · Partnerships · Finance · Music intelligence</span><button data-action="nav" data-type="executive" class="primary">Open Executive Command Centre</button></div>');
 }
};
// The Executive workspace is the default signed-in landing view; legacy Dashboard remains accessible.
if(page==='dashboard')page='executive';
window.LivyExecutive={getModules:()=>nav.map(x=>x[0]),progressFor,render:()=>renderExecutive()};
})();
