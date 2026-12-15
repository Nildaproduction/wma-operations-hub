/* LIVY Head of Operations — AI Meeting Room.
   One-to-one AI session, not a multi-person WebRTC conference or continuous Gemini Live feed.
   Camera and shared display stay local unless the user explicitly sends one still frame. */
(() => {
'use strict';
const safe = x => esc(x);
const state = {
  camera:null, screen:null, messages:[], question:'', language:'en-GB',
  source:'none', isListening:false, recognition:null, busy:false,
  status:'Camera and screen previews remain on this device until you send a frame.',
  error:'', open:false
};
let dialog;
function add(role,text) {
  state.messages.push({role,text:String(text||'').slice(0,6000)});
  if (state.messages.length>30) state.messages=state.messages.slice(-30);
}
function streamOn(stream){return !!stream&&stream.getVideoTracks().some(t=>t.readyState==='live')}
function endStream(which) {
  const stream=state[which];
  if(stream)stream.getTracks().forEach(track=>track.stop());
  state[which]=null;
  if(state.source===which)state.source=streamOn(state.screen)?'screen':streamOn(state.camera)?'camera':'none';
}
function stopAudio(){
  try{state.recognition?.stop()}catch{}
  state.recognition=null;state.isListening=false;
  try{window.speechSynthesis?.cancel()}catch{}
}
function end(){
  endStream('camera');
  endStream('screen');
  stopAudio();
  state.open=false;state.busy=false;state.question='';
  // No localStorage, backend transcript persistence or recording.
  if(dialog?.open)dialog.close();
  state.messages=[];
  state.status='Meeting ended. Local media stopped.';
  state.error='';
}
function createDialog(){
 if(dialog)return dialog;
 dialog=document.createElement('dialog');
 dialog.id='livyAiMeetingDialog';
 dialog.setAttribute('aria-labelledby','livyMeetingTitle');
 dialog.className='livy-ai-meeting';
 document.body.append(dialog);
 dialog.addEventListener('close',()=>{if(state.open)end()});
 dialog.addEventListener('click',event=>{
   const action=event.target.closest('[data-meeting-action]')?.dataset.meetingAction;
   if(!action)return;
   if(action==='end')end();
   else if(action==='camera')void toggleCamera();
   else if(action==='screen')void toggleScreen();
   else if(action==='listen')listen();
   else if(action==='mute'){stopAudio();render();}
   else if(action==='download')downloadNotes();
 });
 dialog.addEventListener('submit',event=>{if(event.target.id==='livyMeetingForm'){event.preventDefault();void ask()}});
 dialog.addEventListener('input',event=>{
   if(event.target.id==='livyMeetingQuestion')state.question=event.target.value;
 });
 dialog.addEventListener('change',event=>{
   if(event.target.id==='livyMeetingSource')state.source=event.target.value;
   if(event.target.id==='livyMeetingLanguage')state.language=event.target.value;
 });
 return dialog;
}
function meetingMarkup(){
 const camera=streamOn(state.camera), screen=streamOn(state.screen);
 const options='<option value="none"'+(state.source==='none'?' selected':'')+'>Text only (no image)</option>'+
 (screen?'<option value="screen"'+(state.source==='screen'?' selected':'')+'>Shared screen frame</option>':'')+
 (camera?'<option value="camera"'+(state.source==='camera'?' selected':'')+'>Camera frame</option>':'');
 return '<div class="livy-meeting-header"><div><small>LIVY HEAD OF OPERATIONS · PRIVATE AI SESSION</small>'+
 '<h2 id="livyMeetingTitle">Meeting with LIVY</h2><p>Talk about the artist, song metadata or operational task in front of you.</p></div>'+
 '<button type="button" data-meeting-action="end" class="livy-meeting-hangup">End meeting ✕</button></div>'+
 '<div class="livy-meeting-grid"><div class="livy-meeting-main">'+
 '<div class="livy-meeting-stage">'+
 (screen?'<video id="livyMeetingScreen" autoplay playsinline muted aria-label="Your shared screen preview"></video>':
 '<div class="livy-meeting-placeholder"><span>▣</span><strong>No screen is shared</strong><small>Choose Share screen to show content here.</small></div>')+
 (camera?'<video id="livyMeetingCamera" autoplay playsinline muted aria-label="Your camera preview" class="'+(screen?'livy-meeting-pip':'livy-meeting-self')+'"></video>':'')+
 '<span class="livy-meeting-badge">'+(screen?'Screen sharing is on':camera?'Camera preview is on':'Camera and screen off')+'</span>'+
 '</div>'+
 '<div class="livy-meeting-controls">'+
 '<button type="button" data-meeting-action="camera">'+(camera?'Turn camera off':'📷 Turn camera on')+'</button>'+
 '<button type="button" data-meeting-action="screen">'+(screen?'Stop screen share':'▣ Share screen')+'</button>'+
 '<button type="button" data-meeting-action="listen">'+(state.isListening?'Stop listening':'🎤 Speak')+'</button>'+
 '<button type="button" data-meeting-action="mute">🔇 Stop voice</button>'+
 '</div>'+
 '<p class="livy-meeting-privacy">Camera and screen are only local previews. One image frame is sent to Gemini <strong>only when you choose a frame source and press Ask LIVY</strong>. Avoid sharing confidential WMA data on the free tier. No automatic recording.</p>'+
 '</div><section class="livy-meeting-chat">'+
 '<div class="livy-meeting-chat-head"><strong>LIVY AI</strong><button type="button" data-meeting-action="download">Download notes</button></div>'+
 '<div class="livy-meeting-messages" id="livyMeetingMessages" role="log" aria-live="polite">'+
 (state.messages.length?state.messages.map(m=>'<div class="livy-meeting-message '+(m.role==='You'?'mine':'livy')+'"><small>'+safe(m.role)+'</small><p>'+safe(m.text)+'</p></div>').join(''):
 '<p class="muted">Start by asking LIVY a question. Responses are spoken when available, with a text transcript here.</p>')+
 '</div>'+
 '<form id="livyMeetingForm"><label>What should LIVY examine?<textarea id="livyMeetingQuestion" rows="3" maxlength="1800" placeholder="LIVY, read the artist on my screen and tell me which metadata is visible.">'+safe(state.question)+'</textarea></label>'+
 '<label>Send a frame with this question<select id="livyMeetingSource">'+options+'</select></label>'+
 '<label>Conversation language<select id="livyMeetingLanguage"><option value="en-GB"'+(state.language==='en-GB'?' selected':'')+'>English</option><option value="fr-FR"'+(state.language==='fr-FR'?' selected':'')+'>Français</option></select></label>'+
 '<button type="submit" class="primary"'+(state.busy?' disabled':'')+'>'+(state.busy?'LIVY is responding…':'Ask LIVY')+'</button></form>'+
 (state.error?'<p class="livy-meeting-error" role="alert">'+safe(state.error)+'</p>':'')+
 '<p class="livy-meeting-status" role="status">'+safe(state.status)+'</p></section></div>';
}
function attachVideo(id,stream){
  const el=document.getElementById(id);
  if(!el||!streamOn(stream))return;
  el.srcObject=stream;el.muted=true;el.playsInline=true;
  const result=el.play();
  if(result&&typeof result.catch==='function')result.catch(()=>{});
}
function render(){
  if(!dialog||!state.open)return;
  const active=document.activeElement?.id;
  const start=active==='livyMeetingQuestion'?document.activeElement.selectionStart:null;
  const logScroll=dialog.querySelector('#livyMeetingMessages');
  const bottom=logScroll?logScroll.scrollHeight-logScroll.clientHeight-logScroll.scrollTop<80:true;
  dialog.innerHTML=meetingMarkup();
  attachVideo('livyMeetingCamera',state.camera);
  attachVideo('livyMeetingScreen',state.screen);
  const log=dialog.querySelector('#livyMeetingMessages');
  if(log&&bottom)log.scrollTop=log.scrollHeight;
  if(active==='livyMeetingQuestion'){
    const field=dialog.querySelector('#livyMeetingQuestion');
    if(field){field.focus();if(start!==null)field.setSelectionRange(start,start);}
  }
}
async function toggleCamera(){
 if(streamOn(state.camera)){endStream('camera');state.status='Camera off.';render();return;}
 if(!navigator.mediaDevices?.getUserMedia){state.error='Camera access is unsupported in this browser.';render();return;}
 try{
  // Call getUserMedia directly from the user click, not after unrelated awaits.
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
  if(!state.open){stream.getTracks().forEach(track=>track.stop());return;}
  state.camera=stream;
  for(const t of stream.getVideoTracks())t.addEventListener('ended',()=>{
    if(state.camera===stream){state.camera=null;if(state.source==='camera')state.source=streamOn(state.screen)?'screen':'none';render();}
  });
  if(state.source==='none')state.source='camera';
  state.error='';state.status='Camera on. Your camera remains local until you send a frame.';
 }catch(e){state.error=e.name==='NotAllowedError'?'Camera permission was denied.':String(e.message||e);}
 render();
}
async function toggleScreen(){
 if(streamOn(state.screen)){endStream('screen');state.status='Screen sharing stopped.';render();return;}
 if(!navigator.mediaDevices?.getDisplayMedia){state.error='Screen sharing is unavailable here. Try a desktop browser.';render();return;}
 try{
  // Permission is requested only from an explicit click; no automatic capture.
  const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
  if(!state.open){stream.getTracks().forEach(track=>track.stop());return;}
  state.screen=stream;state.source='screen';
  for(const t of stream.getVideoTracks())t.addEventListener('ended',()=>{
    if(state.screen===stream){state.screen=null;state.source=streamOn(state.camera)?'camera':'none';state.status='Screen sharing stopped.';render();}
  });
  state.error='';state.status='Screen sharing is on. LIVY receives no frames until Ask LIVY is pressed.';
 }catch(e){state.error=e.name==='NotAllowedError'?'Screen share was cancelled.':String(e.message||e);}
 render();
}
function snapshot(which){
  const stream=state[which];
  const video=dialog?.querySelector('#livyMeeting'+(which==='screen'?'Screen':'Camera'));
  if(!streamOn(stream)||!video||video.readyState<2||!video.videoWidth||!video.videoHeight){
    throw Error('Selected '+which+' frame is not ready. Check the preview and retry.');
  }
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
  canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image capture is unavailable.');
  ctx.drawImage(video,0,0,canvas.width,canvas.height);
  let encoded=canvas.toDataURL('image/jpeg',.7).split(',')[1];
  if(encoded.length>2000000)encoded=canvas.toDataURL('image/jpeg',.45).split(',')[1];
  if(encoded.length>2000000)throw Error('Frame is too large. Select a smaller display region.');
  return {mimeType:'image/jpeg',base64:encoded};
}
async function ask(){
 if(state.busy)return;
 const input=dialog?.querySelector('#livyMeetingQuestion');
 if(input)state.question=input.value;
 const source=dialog?.querySelector('#livyMeetingSource');
 if(source)state.source=source.value;
 const language=dialog?.querySelector('#livyMeetingLanguage');
 if(language)state.language=language.value;
 const question=state.question.trim();
 if(!question){state.error='Enter a question or use the microphone.';render();return;}
 if(!session){state.error='Sign in to LIVY first.';render();return;}
 let image=null;
 try {if(state.source!=='none')image=snapshot(state.source);}
 catch(e){state.error=e.message;render();return;}
 state.error='';state.busy=true;
 add('You',question+(image?' [One '+state.source+' frame sent for review]':''));
 state.question='';state.status='LIVY is processing your question…';render();
 try{
   await refresh();
   const payload=image?{mode:'meeting',question,image}:{mode:'chat',question};
   const data=await request('/functions/v1/livy-ai',{method:'POST',body:JSON.stringify(payload)});
   if(!state.open)return;
   const answer=String(data.answer||'No answer returned.');
   add('LIVY',answer);
   state.status=image?'LIVY analysed the selected still frame. This is not continuous video analysis.':'LIVY answered your question.';
   if('speechSynthesis' in window&&'SpeechSynthesisUtterance' in window){
     window.speechSynthesis.cancel();
     const voice=new SpeechSynthesisUtterance(answer.slice(0,3500));
     voice.lang=state.language;voice.rate=.98;
     window.speechSynthesis.speak(voice);
   }
 }catch(e){if(state.open)state.error=String(e.message||'LIVY AI unavailable.');}
 finally{state.busy=false;if(state.open)render();}
}
function listen(){
 if(state.isListening){stopAudio();state.status='Microphone stopped.';render();return;}
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Speech){state.error='Voice recognition is not available in this browser. Type your question instead.';render();return;}
 stopAudio();
 const recognition=new Speech();state.recognition=recognition;state.isListening=true;
 recognition.lang=state.language;recognition.continuous=false;recognition.interimResults=false;
 recognition.onresult=event=>{
   if(!state.open)return;
   const transcript=event.results?.[0]?.[0]?.transcript;
   if(transcript){state.question=transcript;state.isListening=false;state.recognition=null;render();void ask();}
 };
 recognition.onend=()=>{state.isListening=false;state.recognition=null;if(state.open)render();};
 recognition.onerror=e=>{state.isListening=false;state.recognition=null;state.error='Microphone: '+String(e.error||'unknown error');if(state.open)render();};
 try{recognition.start();state.error='';state.status='Listening to your question…';render();}
 catch(e){state.isListening=false;state.error=String(e.message||e);render();}
}
function downloadNotes(){
 if(!state.messages.length){state.status='No meeting notes to download yet.';render();return;}
 const content='LIVY Head of Operations — AI Meeting Notes\nGenerated: '+new Date().toISOString()+
   '\nNote: This transcript was produced from browser speech recognition and AI responses.\n\n'+
   state.messages.map(m=>m.role+': '+m.text).join('\n\n');
 if(typeof download==='function')download(content,'LIVY-AI-meeting-notes.txt','text/plain');
 else {
   const blob=new Blob([content],{type:'text/plain'});
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');a.href=url;a.download='LIVY-AI-meeting-notes.txt';a.click();
   URL.revokeObjectURL(url);
 }
}
function open(){
 if(!session){alert('Sign in to LIVY before starting a meeting.');return;}
 createDialog();
 state.open=true;state.error='';state.busy=false;
 render();
 if(!dialog.open)dialog.showModal();
}
window.addEventListener('pagehide',()=>{
 endStream('camera');endStream('screen');stopAudio();
 if(state.open){state.status='Camera and screen sharing stopped because the page was left.';render();}
});
document.addEventListener('click',event=>{
 if(event.target.closest('#logout'))end();
});
window.LivyMeetingRoom={open,close:end,getState:()=>({
  open:state.open,camera:streamOn(state.camera),screen:streamOn(state.screen),
  source:state.source,messages:state.messages.length
})};
})();
