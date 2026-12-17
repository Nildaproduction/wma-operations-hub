const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const index=fs.readFileSync('index.html','utf8');
const worker=fs.readFileSync('sw.js','utf8');
const radar=fs.readFileSync('radar-ui.js','utf8');
const pages=fs.readFileSync('.github/workflows/pages.yml','utf8');

assert.match(index,/e\.status=r\.status/,'API failures retain the exact HTTP status');
assert.match(index,/console\.error\('LIVY API request failed'/,'API failures are visible in browser diagnostics');
assert.match(index,/responseHeaders/,'response headers are attached to API errors');
assert.match(worker,/wma-cloud-v\d+/,'deployed release advances the stale-cache generation');
for(const asset of ['./index.html','./radar-ui.js','./livy-operations.js','./livy-ai-gemini.js','./livy-glass.css','./app-update.js','./manifest.json','./version.json','./sw.js']) {
  assert.ok(worker.includes(asset) || asset==='./sw.js','service worker cache manifest must cover '+asset);
}
assert.match(radar,/Apple Music returned HTTP /,'Apple Music failures expose their exact status');
assert.match(radar,/Apple Music artist ID is not confirmed/,'missing Apple artist IDs have a clear message');
assert.match(pages,/actions\/configure-pages@v5/,'GitHub Pages deployment is configured explicitly');
assert.match(pages,/actions\/deploy-pages@v4/,'GitHub Pages deployment uses the official deployment action');

const h={get:name=>name.toLowerCase()==='content-type'?'application/json':''};
const context={
  URLBASE:'https://example.supabase.co',API:'test-key',session:{access_token:'redacted'},
  fetch:async()=>({ok:false,status:404,text:async()=>JSON.stringify({message:'relation livy_radar does not exist'}),headers:h}),
  navigator:{onLine:true},AbortSignal,opts:{},console:{error(){},log(){},info(){}},encodeURIComponent,JSON,Error
};
vm.createContext(context);
const requestBegin=index.indexOf('async function request(path,opts={},auth=true)');
const requestEnd=index.indexOf('\n',requestBegin);
assert.ok(requestBegin>=0&&requestEnd>requestBegin,'request function exists');
vm.runInContext(index.slice(requestBegin,requestEnd)+';this.request=request;',context);
(async()=>{
  await assert.rejects(context.request('/rest/v1/livy_radar'),error=>{
    assert.equal(error.status,404);
    assert.match(error.message,/Request failed \(404\)/);
    assert.match(error.message,/relation livy_radar/);
    assert.equal(error.url,'https://example.supabase.co/rest/v1/livy_radar');
    return true;
  });
  console.log('LIVY HTTP 404 diagnostic checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
