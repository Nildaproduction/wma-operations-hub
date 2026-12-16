/* LIVY Head of Operations — Gemini Vision + Voice (review-before-save).
   Requires the authenticated Supabase function 'livy-ai'. No public API key. */
(() => {
'use strict';
const E = value => esc(value);
const normAi = value => String(value || '').toLocaleLowerCase().trim();
const state = {
  question:'', mode:'en-GB', includeStats:false, busy:false,
  preview:'', image:null, draft:null, answer:'', error:'', status:'',
  recording:false, autoSpeak:true, recognition:null
};
const ai = () => $('view');
const supportedSpeech = () => window.SpeechRecognition || window.webkitSpeechRecognition;
let currentPage = false;

async function api(payload) {
  if (!session) throw Error('Sign in to LIVY first.');
  await refresh();
  return request('/functions/v1/livy-ai', { method:'POST', body:JSON.stringify(payload) });
}
function publicSummary() {
  if (!state.includeStats) return '';
  return 'Approximate user-authorised dashboard aggregates (not published-stream counts):\n'+
    'Artist records: '+db.artists.length+'\nRelease records: '+db.releases.length+
    '\nDetailed song records: '+db.songs.length+
    '\nRecorded pending tasks: '+db.tasks.filter(x=>x.status==='pending').length+
    '\nExplicitly marked uploaded tracks: '+uploadedTotal()+'.';
}
function markup() {
 const preview=state.preview?'<img id="livyAiPreview" alt="Screenshot selected for analysis" src="'+E(state.preview)+'" style="max-width:100%;max-height:320px;object-fit:contain;border-radius:12px;border:1px solid #55404f;margin:10px 0">':'';
 const draft=state.draft||{};
 const rows=(draft.tracks||[]).map((x,i)=>[x.trackNumber||i+1,x.title,x.features||''].join(' | ')).join('\n');
 return '<div class="livy-ai-head"><div><small>LIVY AI · EXECUTIVE WORKSPACE</small><h2>LIVY Head of Operations</h2>'+
 '<p class="muted">Gemini Vision, voice questions and artist/release draft preparation. No automatic uploads or publication.</p></div><span class="livy-pill">Approval required</span></div>'+
 '<div class="cards">'+
 '<div class="metric"><small>AI Provider</small><strong style="font-size:19px">Gemini</strong><small>Configured via Supabase</small></div>'+
 '<div class="metric"><small>Vision</small><strong style="font-size:19px">Capture</strong><small>Review before sending</small></div>'+
 '<div class="metric"><small>Voice</small><strong style="font-size:19px">'+(supportedSpeech()?'Ready':'Limited')+'</strong><small>Browser speech services</small></div></div>'+
 '<section class="panel"><h3>Ask your Head of Operations</h3>'+
 '<p class="muted">Free-tier mode: do not send confidential WMA contracts, royalty records, financial details or private contacts. Only send public metadata and approved summaries.</p>'+
 '<form id="livyAiChat" class="livy-form">'+
 '<label style="grid-column:1/-1">Your question<textarea id="livyAiQuestion" maxlength="1800" rows="3" placeholder="Ask about artist onboarding, release quality, metadata and executive operations.">'+E(state.question)+'</textarea></label>'+
 '<label>Voice language<select id="livyAiLanguage"><option value="en-GB"'+(state.mode==='en-GB'?' selected':'')+'>English</option><option value="fr-FR"'+(state.mode==='fr-FR'?' selected':'')+'>Français</option></select></label>'+
 '<label class="livy-ai-checkbox"><input type="checkbox" id="livyAiSummary"'+(state.includeStats?' checked':'')+'> Include limited dashboard totals</label>'+
 '<div class="tools" style="grid-column:1/-1"><button class="primary" type="submit"'+(state.busy?' disabled':'')+'>Ask Gemini</button>'+
 '<button type="button" id="livyAiTalk"'+(state.busy?' disabled':'')+'>'+(state.recording?'Stop listening':'🎤 Speak to LIVY')+'</button>'+
 '<button type="button" id="livyAiStop">Stop voice</button></div></form>'+
 (state.answer?'<div class="livy-ai-reply"><h3>LIVY response</h3><p>'+E(state.answer)+'</p><button id="livyAiRead" type="button">🔊 Read aloud</button></div>':'')+
 '</section>'+
 '<section class="panel"><h3>Vision · Screen-to-catalogue</h3>'+
 '<p>Share a screen to capture <strong>one frame</strong>, or select an existing screenshot. Check the preview and explicitly approve sending that image to Gemini.</p>'+
 '<div class="tools"><button type="button" id="livyAiCapture"'+(state.busy?' disabled':'')+'>▣ Share screen & capture</button>'+
 '<button type="button" id="livyAiChoose">Choose screenshot</button>'+
 '<input type="file" id="livyAiFile" hidden accept="image/png,image/jpeg,image/webp">'+
 (state.image?'<button type="button" id="livyAiClear">Clear screenshot</button>':'')+'</div>'+
 preview+
 (state.image?'<p class="muted">This image remains in browser memory until cleared. Gemini free-tier handling may allow provider review or training use.</p>'+
 '<button class="primary" type="button" id="livyAiExtract"'+(state.busy?' disabled':'')+'>Analyse image with Gemini</button>':'')+
 '</section>'+
 (state.draft?'<section class="panel"><h3>Review extracted metadata</h3>'+
 '<p class="muted">Research missing metadata from public catalogues, then review the matching release edition before saving.</p><button type="button" id="livyAiResearch">Research full release & tracklist</button>'+
 (draft.trackCount?'<p>'+E(draft.trackCount)+' tracks reported by source · '+E((draft.tracks||[]).length)+' retrieved</p>':'')+
 (draft.sources||[]).map(s=>{let u;try{u=new URL(s.url)}catch{return ''}return u.protocol==='https:'&&['music.apple.com','itunes.apple.com','musicbrainz.org','www.deezer.com'].includes(u.hostname)?'<p><a target="_blank" rel="noopener" href="'+E(u.href)+'">'+E(s.name)+'</a></p>':''}).join('')+
 '<div class="livy-form">'+
 '<label>Artist<input id="livyAiArtist" maxlength="140" value="'+E(draft.artist||'')+'"></label>'+
 '<label>Release title<input id="livyAiRelease" maxlength="180" value="'+E(draft.releaseTitle||'')+'"></label>'+
 '<label>Release type<select id="livyAiType">'+['unknown','single','EP','album'].map(x=>'<option'+(draft.releaseType===x?' selected':'')+'>'+x+'</option>').join('')+'</select></label>'+
 '<label>Release date<input id="livyAiDate" type="date" value="'+E(draft.releaseDate||'')+'"></label>'+
 '<label style="grid-column:1/-1">Tracks · one per line: number | title | featured artists<textarea rows="6" id="livyAiTracks">'+E(rows)+'</textarea></label>'+
 '</div>'+
 (draft.uncertainty?.length?'<div class="livy-ai-warning"><strong>Needs verification</strong><ul>'+draft.uncertainty.map(x=>'<li>'+E(x)+'</li>').join('')+'</ul></div>':'')+
 '<div class="tools"><button class="primary" id="livyAiSave" type="button">Review & save to WMA catalogue</button>'+
 '<button id="livyAiDiscard" type="button">Discard draft</button></div></section>':'')+
 '<p class="livy-ai-status" role="status" aria-live="polite">'+E(state.busy?'Working…':state.error||state.status||'Awaiting your instruction.')+'</p>';
}
function redraw() {
 if(page!=='livy-ai')return;
 const view=ai();if(!view)return;
 const focus=document.activeElement?.id;
 const start=focus==='livyAiQuestion'?document.activeElement.selectionStart:null;
 view.innerHTML=markup();
 bind();
 if(focus==='livyAiQuestion'){
   const input=$('livyAiQuestion');if(input){input.focus();if(start!==null)input.setSelectionRange(start,start);}
 }
}
function syncFields() {
 const q=$('livyAiQuestion');if(q)state.question=q.value;
 const l=$('livyAiLanguage');if(l)state.mode=l.value;
 const a=$('livyAiSummary');if(a)state.includeStats=a.checked;
}
async function askQuestion() {
 syncFields();
 if(state.busy || !state.question.trim())return;
 state.error='';state.status='';state.busy=true;redraw();
 try {
   const data=await api({mode:'chat',question:state.question,publicSummary:publicSummary()});
   state.answer=String(data.answer||'');state.status='Gemini response received.';
   if(state.autoSpeak)speak(state.answer);
 }catch(err){state.error=err.message;}
 finally{state.busy=false;redraw();}
}
function stopVoice() {
 try{state.recognition?.stop();}catch{}
 state.recognition=null;state.recording=false;
 if('speechSynthesis' in window)window.speechSynthesis.cancel();
}
function speak(text) {
 if(!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window)){
   state.status='Text response ready. Speech synthesis is unavailable in this browser.';return;
 }
 window.speechSynthesis.cancel();
 const utterance=new SpeechSynthesisUtterance(String(text||'').slice(0,3400));
 utterance.lang=state.mode;utterance.rate=.97;
 window.speechSynthesis.speak(utterance);
}
function listen() {
 syncFields();
 if(state.recording){stopVoice();redraw();return;}
 const Recognition=supportedSpeech();
 if(!Recognition){state.error='Speech recognition is unsupported here. Type your question or try a compatible browser.';redraw();return;}
 stopVoice();
 state.autoSpeak=true;
 const recognition=new Recognition();
 state.recognition=recognition;state.recording=true;
 recognition.lang=state.mode;recognition.continuous=false;recognition.interimResults=false;
 recognition.onresult=event=>{
   const text=event.results?.[0]?.[0]?.transcript;
   if(text){state.question=text;const questionInput=$('livyAiQuestion');if(questionInput)questionInput.value=text;state.recording=false;state.recognition=null;void askQuestion();}
 };
 recognition.onerror=event=>{state.recording=false;state.error='Microphone recognition failed: '+String(event.error||'unknown');redraw()};
 recognition.onend=()=>{state.recording=false;redraw()};
 try{recognition.start();state.error='';redraw();}
 catch(error){state.recording=false;state.error='Could not start microphone: '+error.message;redraw();}
}
function fromFile(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))return Promise.reject(Error('Choose a JPG, PNG or WebP screenshot.'));
 if(file.size>6000000)return Promise.reject(Error('Screenshot is too large (max 6 MB input).'));
 return createImageBitmap(file).then(bitmap=>{
   const max=1400,scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height));
   const canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));
   canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   bitmap.close();
   let dataUrl=canvas.toDataURL('image/jpeg',.8);
   for(let q=.7;dataUrl.length>2100000&&q>=.4;q-=.1)dataUrl=canvas.toDataURL('image/jpeg',q);
   if(dataUrl.length>2100000)throw Error('Image still too large. Crop it to the relevant artist/release area.');
   state.image={mimeType:'image/jpeg',base64:dataUrl.split(',')[1]};
   state.preview=dataUrl;state.draft=null;state.error='';state.status='Review the screenshot. Tap Analyse to send it to Gemini.';
   redraw();
 }).catch(err=>{state.error=err.message;redraw();});
}
async function capture() {
 if(!navigator.mediaDevices?.getDisplayMedia){state.error='Screen sharing is unavailable in this browser. Use Choose screenshot instead.';redraw();return;}
 try {
   const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
   let video=null;
   try {
     video=document.createElement('video');video.srcObject=stream;video.muted=true;
     await video.play();
     // Wait briefly for the first useful video frame, not ongoing recording.
     if(video.readyState<2)await new Promise((resolve,reject)=>{
       const deadline=setTimeout(()=>reject(Error('Screen frame timed out.')),4000);
       video.onloadeddata=()=>{clearTimeout(deadline);resolve()};
     });
     if(!video.videoWidth||!video.videoHeight)throw Error('Screen has no video frame.');
     const canvas=document.createElement('canvas');
     const scale=Math.min(1,1400/Math.max(video.videoWidth,video.videoHeight));
     canvas.width=Math.round(video.videoWidth*scale);
     canvas.height=Math.round(video.videoHeight*scale);
     canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
     await fromFile(await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.8)));
   } finally {
     stream.getTracks().forEach(track=>track.stop());
     if(video){video.pause();video.srcObject=null;}
   }
 }catch(err){state.error=err.name==='NotAllowedError'?'Screen sharing was cancelled or blocked.':err.message;redraw();}
}
async function extract(){
 if(!state.image||state.busy)return;
 state.error='';state.busy=true;redraw();
 try{
   const result=await api({mode:'vision',image:state.image});
   if(!result?.draft||typeof result.draft!=='object')throw Error('No usable extraction returned.');
   state.draft=result.draft;
   state.status='Draft extracted. Researching the matching release…';
   if(state.draft.artist&&state.draft.releaseTitle){
     try{
       const found=await api({mode:'research',action:'search',kind:'album',query:state.draft.artist+' '+state.draft.releaseTitle});
       const clean=x=>String(x||'').replace(/\s*-\s*(single|ep)$/i,'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
       const hits=found.results.filter(x=>clean(x.artist)===clean(state.draft.artist)&&clean(x.releaseTitle)===clean(state.draft.releaseTitle));
       if(hits.length===1){state.draft=(await api({mode:'research',action:'release',id:hits[0].id})).draft;state.status='Screenshot matched to a public release. Review the edition, sources and complete tracklist.';}
       else state.status='Screenshot extracted. Use Research full release to select the correct edition.';
     }catch(e){state.status='Screenshot extracted. Catalogue research unavailable: '+e.message;}
   }else state.status='Enter the artist and release title, then research the full release.';
 }catch(err){state.error=err.message;}
 finally{state.busy=false;redraw();}
}
function formDraft() {
 const artist=($('livyAiArtist')?.value||'').trim().slice(0,140);
 const title=($('livyAiRelease')?.value||'').trim().slice(0,180);
 const type=$('livyAiType')?.value||'unknown';
 const releaseDate=$('livyAiDate')?.value||'';
 const raw=$('livyAiTracks')?.value||'';
 const tracks=raw.split(/\r?\n/).map((line,i)=>{
  if(!line.trim())return null;
  const fields=line.split('|');
  let number=Number(fields[0]?.trim());
  if(fields.length<2||!Number.isInteger(number)||number<1)number=i+1;
  const songTitle=(fields.length>1?fields[1]:fields[0]).trim().slice(0,180);
  return {title:songTitle,trackNumber:number,features:(fields.length>2?fields.slice(2).join('|'):'').trim().slice(0,200)};
 }).filter(x=>x?.title).slice(0,200);
 return {artist,title,type,releaseDate,tracks};
}
function saveReview(){
 if(!session){state.error='Sign in first.';redraw();return;}
 const draft=formDraft();
 if(!draft.artist){state.error='Enter and verify the artist name.';redraw();return;}
 if(draft.title&&draft.type==='unknown'){state.error='Choose single, EP or album before saving the release.';redraw();return;}
 if(draft.tracks.length&&!draft.title){state.error='A release title is required before saving its songs.';redraw();return;}
 
 if(draft.title&&draft.type!=='single'&&!state.draft?.trackCount&&draft.tracks.length<1){state.error='Verify the tracklist before saving this '+draft.type+'; do not invent song counts.';redraw();return;}
 if(!confirm('Save these reviewed artist/release/song records in your private WMA catalogue as drafts? No songs will be marked uploaded or distributed.'))return;
 if(state.draft?.id&&window.LivyResearch){
   try{window.LivyResearch.importDraft({...state.draft,artist:draft.artist,releaseTitle:draft.title,releaseType:draft.type,releaseDate:draft.releaseDate,tracks:draft.tracks.map((t,i)=>({...state.draft.tracks[i],...t}))});state.draft=null;state.status='Researched release and songs saved. Open Music research or Songs to mark WMA uploads.';redraw();}catch(e){state.error=e.message;redraw();}return;
 }
 const d=clone(),normalize=x=>String(x||'').trim().toLocaleLowerCase();
 let artist=d.artists.find(x=>normalize(x.name)===normalize(draft.artist)),addedArtists=0,addedReleases=0,addedSongs=0;
 if(!artist){
   artist={id:uid(),name:draft.artist,contact:'',genre:'',dateAdded:today(),status:'profile created',
           notes:'Created from LIVY Vision: human-reviewed screenshot metadata',role:'main'};
   d.artists.push(artist);addedArtists++;
 }
 if(draft.title){
   let release=d.releases.find(x=>x.artistId===artist.id&&normalize(x.title)===normalize(draft.title));
   if(!release){
     release={id:uid(),artistId:artist.id,title:draft.title,type:draft.type,releaseDate:draft.releaseDate,
       status:'draft',dateAdded:today(),trackCount:Math.max(draft.tracks.length,draft.type==='single'?1:0,draft.type==='EP'?2:1),
       uploadStatus:'not uploaded',uploadDate:'',collaborators:''};
     d.releases.push(release);addedReleases++;
   }
   for(const track of draft.tracks){
     const exists=d.songs.some(x=>x.releaseId===release.id&&normalize(x.title)===normalize(track.title));
     if(exists)continue;
     d.songs.push({id:uid(),releaseId:release.id,title:track.title,trackNumber:track.trackNumber,
         features:track.features,dateAdded:today()});
     addedSongs++;
   }
   if(addedReleases===0){
     const recorded=d.songs.filter(x=>x.releaseId===release.id).length;
     release.trackCount=Math.max(Number(release.trackCount)||0,recorded);
   }
 }
 try {
   validate(d);
   reconcileAutoTasks(d);
   log(d,'Added','livy-ai',draft.artist+' — '+(draft.title||'artist only'),
      'Human-reviewed metadata: '+addedArtists+' artists, '+addedReleases+' releases, '+addedSongs+' songs.');
   if(!commit(d))return;
   state.draft=null;state.image=null;state.preview='';
   state.error='';state.status='Saved '+addedArtists+' new artists, '+addedReleases+' releases and '+addedSongs+' songs. Existing matches were reused.';
   redraw();
 }catch(err){state.error='Cannot save draft: '+err.message;redraw();}
}
function bind(){
 const form=$('livyAiChat');if(form)form.onsubmit=e=>{e.preventDefault();void askQuestion()};
 const q=$('livyAiQuestion');if(q)q.oninput=()=>{state.question=q.value};
 const lang=$('livyAiLanguage');if(lang)lang.onchange=()=>state.mode=lang.value;
 const summary=$('livyAiSummary');if(summary)summary.onchange=()=>state.includeStats=summary.checked;
 const talk=$('livyAiTalk');if(talk)talk.onclick=listen;
 const stop=$('livyAiStop');if(stop)stop.onclick=()=>{stopVoice();state.autoSpeak=false;redraw()};
 const read=$('livyAiRead');if(read)read.onclick=()=>{state.autoSpeak=true;speak(state.answer)};
 const take=$('livyAiCapture');if(take)take.onclick=()=>void capture();
 const file=$('livyAiFile');if(file)file.onchange=()=>{if(file.files?.[0])void fromFile(file.files[0])};
 const choose=$('livyAiChoose');if(choose)choose.onclick=()=>file?.click();
 const clear=$('livyAiClear');if(clear)clear.onclick=()=>{state.image=null;state.preview='';state.draft=null;redraw()};
 const extractButton=$('livyAiExtract');if(extractButton)extractButton.onclick=()=>void extract();
 const discard=$('livyAiDiscard');if(discard)discard.onclick=()=>{state.draft=null;redraw()};
 const research=$('livyAiResearch');if(research)research.onclick=()=>{const d=formDraft();window.LivyResearch?.openRelease(d.artist,d.title,result=>{state.draft=result;page='livy-ai';render();});};
 const save=$('livyAiSave');if(save)save.onclick=saveReview;
}
const oldRender=render;
render=function(){
 const isAi=page==='livy-ai';
 if(isAi){page='dashboard';oldRender();page='livy-ai';}
 else oldRender();
 if($('nav')&&!$('nav').querySelector('[data-type="livy-ai"]')){
   $('nav').insertAdjacentHTML('beforeend','<button data-action="nav" data-type="livy-ai" class="'+(isAi?'active':'')+'">LIVY Head of Operations</button>');
 }
 const mobile=$('livyMobileNav');
 if(mobile){
   const voice=mobile.querySelector('[data-mobile-destination="livy"]');
   if(voice){voice.dataset.mobileDestination='livy-ai';voice.classList.toggle('active',isAi);voice.querySelector('small').textContent='LIVY AI';}
 }
 const more=$('livyMoreMenu');
 if(more&&!more.querySelector('[data-mobile-destination="livy-ai"]')){
   more.insertAdjacentHTML('beforeend','<button data-mobile-destination="livy-ai" type="button">LIVY Head of Operations</button>');
 }
 if(isAi)redraw();
};
window.LivyHeadOfOperations={getState:()=>({hasImage:!!state.image,hasDraft:!!state.draft,recording:state.recording})};
})();

