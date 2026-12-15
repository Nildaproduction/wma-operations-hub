// LIVY AI Meeting Room — privacy, permission, frame-level transmission and shutdown.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync('livy-meeting-room.js','utf8');
const edge=fs.readFileSync('supabase/functions/livy-ai/index.ts','utf8');
const html=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const css=fs.readFileSync('livy-glass.css','utf8');
assert.match(html,/src="\.\/livy-meeting-room\.js"/);
assert.match(sw,/\.\/livy-meeting-room\.js/);
assert.match(css,/\.livy-ai-meeting/);
assert.match(code,/getUserMedia\(\{video:\{facingMode:'user'\},audio:false\}\)/);
assert.match(code,/getDisplayMedia\(\{video:true,audio:false\}\)/);
assert.match(code,/getTracks\(\)\.forEach\(track=>track\.stop\(\)\)/);
assert.match(code,/mode:'meeting'/);
assert.match(code,/SpeechRecognition/);
assert.match(code,/SpeechSynthesisUtterance/);
assert.match(code,/no localStorage|No localStorage/i);
assert.doesNotMatch(code,/GEMINI_API_KEY|generativelanguage\.googleapis\.com|localStorage\.setItem/);
assert.match(edge,/mode === "meeting"/);
assert.match(edge,/meetingQuestion/);
assert.match(edge,/Answer the user's question about this one still image/);
const events={},calls=[],cameraStreams=[],screenStreams=[];
let activeSource='screen';
function makeStream(type){
  const track={readyState:'live',onended:null,addEventListener(event,fn){if(event==='ended')this.onended=fn},
    stop(){this.readyState='ended';if(this.onended)this.onended();}};
  const stream={type,track,getVideoTracks:()=>[track],getTracks:()=>[track]};
  (type==='camera'?cameraStreams:screenStreams).push(stream);
  return stream;
}
const fakeVideo=()=>({readyState:4,videoWidth:800,videoHeight:500,srcObject:null,
 muted:false,playsInline:false,play:()=>Promise.resolve()});
const videos={livyMeetingCamera:fakeVideo(),livyMeetingScreen:fakeVideo()};
const dialog={
 open:false,innerHTML:'',listeners:{},setAttribute(){},
 addEventListener(k,fn){this.listeners[k]=fn;},
 showModal(){this.open=true;},
 close(){this.open=false;this.listeners.close?.()},
 querySelector(selector){
   if(selector==='#livyMeetingScreen')return videos.livyMeetingScreen;
   if(selector==='#livyMeetingCamera')return videos.livyMeetingCamera;
   if(selector==='#livyMeetingQuestion')return {value:'Can you identify the visible track title?'};
   if(selector==='#livyMeetingSource')return {value:activeSource};
   if(selector==='#livyMeetingLanguage')return {value:'en-GB'};
   if(selector==='#livyMeetingMessages')return {scrollHeight:100,clientHeight:100,scrollTop:0};
   return null;
 }
};
const env={
 window:{addEventListener(type,fn){events[type]=fn},speechSynthesis:{cancel(){},speak(){}},
   SpeechSynthesisUtterance:function(txt){this.txt=txt}},
 document:{body:{append(){}},createElement(tag){
     if(tag==='dialog')return dialog;
     if(tag==='canvas')return {width:0,height:0,getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,aGVsbG8='};
     return {};
   },getElementById(id){
     if(dialog.innerHTML.includes('id="'+id+'"'))return videos[id]||null;
     return null;
   },addEventListener(type,fn){events[type]=fn}},
 navigator:{mediaDevices:{
   getUserMedia:async()=>makeStream('camera'),
   getDisplayMedia:async()=>makeStream('screen')
 }},
 SpeechSynthesisUtterance:function(text){this.text=text;},
 session:{user:{id:'one'},access_token:'token'},
 esc:text=>String(text||'').replace(/[&<>]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[x])),
 refresh:async()=>{},
 request:async(path,options)=>{
   const value=JSON.parse(options.body);calls.push({path,value});
   return {answer:'The visible page shows a music track.'};
 },
 download:()=>{},
 alert:()=>{},
 Date,Error,JSON,URL,Blob,Set,Promise,String,Number,Math,console,setTimeout,clearTimeout
};
vm.createContext(env);vm.runInContext(code,env);
const api=env.window.LivyMeetingRoom;
assert.equal(typeof api.open,'function');
const click=action=>dialog.listeners.click({target:{closest:()=>({dataset:{meetingAction:action}})}});
const delay=()=>new Promise(resolve=>setTimeout(resolve,20));
(async()=>{
 api.open();
 assert.equal(api.getState().open,true);
 assert.match(dialog.innerHTML,/Meeting with LIVY/);
 assert.equal(calls.length,0);
 click('camera');await delay();
 assert.equal(api.getState().camera,true);
 assert.equal(calls.length,0,'camera preview must not send frames to Gemini');
 click('screen');await delay();
 assert.equal(api.getState().screen,true);
 assert.equal(calls.length,0,'screen share preview must not send frames to Gemini');
 assert.ok(dialog.innerHTML.includes('livyMeetingCamera'));
 assert.ok(dialog.innerHTML.includes('livyMeetingScreen'));
 activeSource='screen';
 dialog.listeners.submit({target:{id:'livyMeetingForm'},preventDefault(){}});
 await delay();
 assert.equal(calls.length,1,'frame sent only after explicit user request');
 assert.equal(calls[0].value.mode,'meeting');
 assert.equal(calls[0].value.image.mimeType,'image/jpeg');
 assert.equal(calls[0].value.image.base64,'aGVsbG8=');
 assert.equal(api.getState().messages,2);
 activeSource='none';
 dialog.listeners.submit({target:{id:'livyMeetingForm'},preventDefault(){}});
 await delay();
 assert.equal(calls.length,2);
 assert.equal(calls[1].value.mode,'chat','text-only meeting must not send an image');
 click('end');
 assert.equal(api.getState().open,false);
 assert.equal(api.getState().camera,false);
 assert.equal(api.getState().screen,false);
 assert.equal(cameraStreams[0].track.readyState,'ended');
 assert.equal(screenStreams[0].track.readyState,'ended');
 assert.equal(api.getState().messages,0,'meeting transcript should not persist after end');
 console.log('LIVY AI Meeting Room: camera, screen, explicit frame transmission, text chat and media cleanup all passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
