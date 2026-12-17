/* Origin-scoped Android companion messaging; harmless in browsers. */
(()=>{
 'use strict';
 const bridge=window.LivyNative;
 if(!bridge||typeof bridge.postMessage!=='function'){window.LivyNativeCapture={available:false};return;}
 let active=null;
 bridge.onmessage=event=>{
  let m;try{m=JSON.parse(event.data);}catch{return;}
  const a=active;if(!a||a.id!==m.id)return;
  if(m.type==='ready'){a.onReady?.();return;}
  if(m.type==='clip'){
   a.chain=a.chain.then(async()=>{if(a.stopped)return;const bin=atob(m.wav);const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));await a.onClip(new Blob([bytes],{type:'audio/wav'}));}).catch(e=>a.fail(e));
   return;
  }
  if(m.type==='done'||m.type==='error'){
   a.chain.then(()=>{if(active===a)active=null;m.type==='error'?a.reject(Error(m.message||'Audio capture unavailable.')):a.resolve();});
  }
 };
 window.LivyNativeCapture={available:true,start({onReady,onClip}){
  if(active)throw Error('Recognition already active.');
  const id=crypto.randomUUID();let resolve,reject;
  const done=new Promise((yes,no)=>{resolve=yes;reject=no;});
  const a={id,onReady,onClip,resolve,reject,chain:Promise.resolve(),stopped:false,fail(e){if(active===a){active=null;bridge.postMessage(JSON.stringify({action:'stop',id}));reject(e);}}};
  active=a;bridge.postMessage(JSON.stringify({action:'start',id}));
  return {done,cancel(){if(active!==a)return;a.stopped=true;active=null;bridge.postMessage(JSON.stringify({action:'stop',id}));a.chain.then(resolve);}};
 }};
})();
