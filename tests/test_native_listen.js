const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('livy-native-capture.js','utf8');
(async()=>{
 const sent=[],bridge={postMessage(s){sent.push(JSON.parse(s));}};
 const context={window:{LivyNative:bridge},crypto:require('node:crypto').webcrypto,atob,Blob,Uint8Array};
 vm.runInNewContext(source,context);
 const native=context.window.LivyNativeCapture;assert.equal(native.available,true);
 let ready=0,clips=[];
 const task=native.start({onReady:()=>ready++,onClip:async b=>clips.push(new Uint8Array(await b.arrayBuffer()))});
 const id=sent[0].id;
 bridge.onmessage({data:JSON.stringify({type:'ready',id})});
 bridge.onmessage({data:JSON.stringify({type:'clip',id:'wrong',wav:'AA=='})});
 bridge.onmessage({data:JSON.stringify({type:'clip',id,wav:'AQID'})});
 bridge.onmessage({data:JSON.stringify({type:'done',id})});
 await task.done;assert.equal(ready,1);assert.deepEqual([...clips[0]],[1,2,3]);assert.equal(clips.length,1);
 const next=native.start({onClip:()=>{throw Error('cancelled clip delivered');}});next.cancel();await next.done;assert.equal(sent.at(-1).action,'stop');
 const browser={window:{}};vm.runInNewContext(source,browser);assert.equal(browser.window.LivyNativeCapture.available,false);
 console.log('Native bridge: message routing, WAV payload, cancellation, browser fallback passed');
})().catch(e=>{console.error(e);process.exit(1);});
