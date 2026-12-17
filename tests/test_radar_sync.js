const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('radar-ui.js','utf8');
const begin=source.indexOf('async function saveRadar(change) {');
const end=source.indexOf('\nfunction catalogueEvidence()',begin);
assert.ok(begin>=0&&end>begin,'Radar save function exists');
const script=source.slice(begin,end);
const original={
 user_id:'user-test',
 checked_at:'2026-12-15T17:00:00+00:00',
 watchlist:[{catalogue_id:'a1',name:'Artist One',apple:'12345'}],
 releases:Array.from({length:2000},(_,i)=>({id:'release-'+i,title:'Release '+i,status:'Awaiting review',date:'2026-12-01'})),
 scan_errors:[]
};
let calls=[];
let reply=structuredClone(original);
const ctx={
 loadRadar:async()=>structuredClone(original),
 radarPath:()=>'/rest/v1/livy_radar?user_id=eq.user-test',
 request:async(path,opts)=>{
  calls.push({path,opts});
  if(path.length>2000)throw Error('Request failed (500)');
  return [reply];
 },
 radarCache:null,cacheRadar(){},navigator:{onLine:true},
 encodeURIComponent,JSON,Error
};
vm.createContext(ctx);
vm.runInContext(script+';this.save=saveRadar;',ctx);
(async()=>{
 const updatedWatch=[...original.watchlist,{catalogue_id:'a2',name:'Artist Two'}];
 reply={...original,watchlist:updatedWatch};
 const result=await ctx.save(()=>({watchlist:updatedWatch}));
 assert.equal(result.watchlist.length,2);
 assert.equal(calls.length,1);
 assert.equal(calls[0].opts.method,'PATCH');
 assert.ok(calls[0].path.length<300, 'Radar request URL must remain short even for thousands of releases');
 assert.ok(calls[0].path.includes('checked_at=eq.'), 'scan concurrency guard required');
 assert.ok(!calls[0].path.includes('watchlist=eq.'));
 assert.ok(!calls[0].path.includes('releases=eq.'));
 assert.deepEqual(JSON.parse(calls[0].opts.body),{watchlist:updatedWatch});
 assert.deepEqual(result.releases,original.releases,'existing Radar release history preserved');
 calls=[];
 await ctx.save(()=>({watchlist:original.watchlist}));
 assert.equal(calls.length,0,'unchanged watchlist must not be written');
 calls=[];
 ctx.request=async(path,opts)=>{calls.push({path,opts});return []};
 await assert.rejects(ctx.save(()=>({watchlist:updatedWatch})),/another scan or device/);
 assert.equal(calls.length,1);
 console.log('Radar safe sync: short URL, no-op, release preservation, concurrency guard checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
