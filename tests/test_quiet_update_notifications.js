const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const update=fs.readFileSync('app-update.js','utf8');
const operations=fs.readFileSync('livy-operations.js','utf8');
const index=fs.readFileSync('index.html','utf8');
const worker=fs.readFileSync('sw.js','utf8');
const version=JSON.parse(fs.readFileSync('version.json','utf8'));
const currentVersion=version.version;
const nextVersion=currentVersion.split('.').map(Number).map((n,i)=>i===2?n+1:n).join('.');
assert.ok(worker.includes("RELEASE_VERSION = '"+currentVersion+"'"));
assert.match(worker,/wma-cloud-v\d+/);
assert.match(operations,/function renderUpdates\(/);
assert.match(operations,/\['updates','Updates'\]/);
assert.match(operations,/dest==='updates'/);
assert.match(operations,/window.LivyUpdates\.check\(\)/);
assert.match(index,/id="livyUpdateBanner" hidden/);

function makeRuntime(initial) {
  let latest=initial;
  const elements={
    livyUpdateBanner:{hidden:true},
    livyUpdateMessage:{textContent:''},
    livyUpdateButton:{textContent:'Install update',disabled:false,hidden:false,
      addEventListener(event,fn){this[event]=fn}},
    livyUpdateDismiss:{addEventListener(event,fn){this[event]=fn}},
    livyCurrentVersion:{textContent:''}
  };
  const events={};
  let requests=0;
  const ctx={
    console:{info(){},error(){}},Date,JSON,Error,Promise,parseInt,MessageChannel:require('node:worker_threads').MessageChannel,setTimeout,clearTimeout,location:{protocol:'https:',reload(){}},
    navigator:{onLine:true,serviceWorker:{
      controller:{postMessage(message,ports){ports[0].postMessage({version:currentVersion});}},ready:Promise.resolve({waiting:null,update:async()=>{}}),
      addEventListener(){},
      getRegistration:async()=>({waiting:null,update:async()=>{}})
    }},
    document:{getElementById(id){return elements[id]},visibilityState:'visible',querySelector(){return {content:currentVersion}},
      addEventListener(name,fn){events[name]=fn}},
    window:{addEventListener(name,fn){events[name]=fn}},
    fetch:async(url,options)=>{
      assert.match(url,/version\.json\?check=/);
      assert.equal(options.cache,'no-store');
      requests++;
      if(latest==='HTTP404')return {ok:false,status:404};
      if(latest==='offline_error')throw Error('Network unavailable');
      return {ok:true,json:async()=>({version:latest})};
    },
    setInterval(){return 1}
  };
  vm.createContext(ctx);
  vm.runInContext(update,ctx);
  return {ctx,elements,events,setLatest(v){latest=v},getRequests(){return requests}};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,25));
(async()=>{
 const same=makeRuntime(currentVersion);
 await flush();
 assert.equal(same.elements.livyUpdateBanner.hidden,true,'no banner on startup when current');
 assert.equal(same.elements.livyCurrentVersion.textContent,'LIVY '+currentVersion);
 const current=await same.ctx.window.LivyUpdates.check();
 assert.equal(current.status,'up-to-date');
 assert.match(current.message,/up to date/);
 assert.equal(same.elements.livyUpdateBanner.hidden,true,'manual check never opens up-to-date banner');

 const updateAvailable=makeRuntime(nextVersion);
 await flush();
 assert.equal(updateAvailable.elements.livyUpdateBanner.hidden,false,'new published update opens banner');
 assert.equal(updateAvailable.elements.livyUpdateButton.textContent,'Install update');
 assert.ok(updateAvailable.elements.livyUpdateMessage.textContent.includes(nextVersion));
 updateAvailable.elements.livyUpdateDismiss.click();
 assert.equal(updateAvailable.elements.livyUpdateBanner.hidden,true,'dismiss hides notification');
 updateAvailable.events.focus();
 await flush();
 assert.equal(updateAvailable.elements.livyUpdateBanner.hidden,true,'background focus does not re-show dismissed update');
 const manualResult=await updateAvailable.ctx.window.LivyUpdates.check();
 assert.equal(manualResult.status,'available');
 assert.equal(updateAvailable.elements.livyUpdateBanner.hidden,false,'manual check can reopen dismissed update');

 const recovery=makeRuntime(currentVersion);
 await flush();
 recovery.setLatest(currentVersion);
 const repaired=await recovery.ctx.window.LivyUpdates.check();
 assert.equal(repaired.status,'up-to-date');
 assert.equal(recovery.elements.livyUpdateBanner.hidden,true,'hides old notification when no update exists');

 const errors=makeRuntime('HTTP404');
 await flush();
 assert.equal(errors.elements.livyUpdateBanner.hidden,true,'HTTP errors must never open a banner');
 const failure=await errors.ctx.window.LivyUpdates.check();
 assert.equal(failure.status,'error');
 assert.match(failure.message,/HTTP 404/);
 assert.equal(errors.elements.livyUpdateBanner.hidden,true);

 const offline=makeRuntime(currentVersion);
 await flush();
 offline.ctx.navigator.onLine=false;
 const offlineResult=await offline.ctx.window.LivyUpdates.check();
 assert.equal(offlineResult.status,'offline');
 assert.equal(offline.elements.livyUpdateBanner.hidden,true);

 const unsynced=makeRuntime(nextVersion);
 await flush();
 unsynced.ctx.dirty=true;
 unsynced.ctx.busy=false;
 unsynced.ctx.conflict=false;
 unsynced.elements.livyUpdateButton.click();
 assert.match(unsynced.elements.livyUpdateMessage.textContent,/Finish active edits or recording/i);
 assert.equal(unsynced.elements.livyUpdateButton.disabled,false,'installation does not start with unsynced edits');

 console.log('LIVY quiet updater behavior: current, available, dismissed, manual, HTTP error, offline, unsynced all passed');
})().catch(error=>{console.error(error);process.exitCode=1});
