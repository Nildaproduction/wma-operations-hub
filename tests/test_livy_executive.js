const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const js=fs.readFileSync('livy-executive.js','utf8');
const html=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const version=JSON.parse(fs.readFileSync('version.json','utf8'));
const edge=fs.readFileSync('supabase/functions/livy-ai/index.ts','utf8');
assert.ok(fs.readFileSync('sw.js','utf8').includes("RELEASE_VERSION = '"+version.version+"'"));
assert.match(html,/src="\.\/livy-executive\.js"/);
assert.match(sw,/\.\/livy-executive\.js/);
assert.match(js,/Operations Inbox/);
assert.match(js,/Partnership Pipeline/);
assert.match(js,/Campaign Manager/);
assert.match(js,/Finance Register/);
assert.match(js,/Issue & Incident Centre/);
assert.match(js,/Executive Decision Log/);
assert.match(js,/Contracts Register/);
assert.match(js,/Targets & OKRs/);
assert.match(js,/Release Quality Inspector/);
assert.match(js,/Apple Music Country Charts/);
assert.match(js,/source==='Apple Marketing Tools RSS'/);
assert.match(js,/LivyPlaylistRecommendations/);
assert.match(js,/LivyMeetingRoom/);
assert.match(js,/No fabricated trends/);
assert.doesNotMatch(js,/GEMINI_API_KEY|service_role|sb_secret_/);
assert.match(edge,/mode === "charts"/);
assert.match(edge,/rss\.applemarketingtools\.com/);
assert.match(edge,/COUNTRIES = new Set/);
assert.match(edge,/Apple Marketing Tools RSS/);
assert.match(edge,/\/auth\/v1\/user/);
const view={innerHTML:'',querySelectorAll:()=>[]}, nav={querySelector:()=>null,insertAdjacentHTML:()=>{}};
const els={view,nav};
let committed=null,dialogOpen=false;
const ctx={
 window:{LivyUpdates:{version:version.version},LivyPlaylistScanner:{},LivyPlaylistRecommendations:{},LivyMeetingRoom:{open(){dialogOpen=true}}},
 document:{getElementById:id=>els[id]||null,querySelectorAll:()=>[]},
 page:'executive',session:{user:{id:'test-owner'}},
 db:{
 artists:[{id:'a',name:'Artist One',status:'live',role:'main'}],
 releases:[{id:'r',artistId:'a',title:'Release',type:'single',releaseDate:'',uploadStatus:'not uploaded'}],
 songs:[{id:'s',releaseId:'r',title:'Track'}],
 tasks:[{id:'t',status:'pending',dueDate:'2026-12-10',task:'Review track'}],
 ambassadors:[{id:'v',name:'Ambassador',signups:4}],
 pipeline:[],operationsInbox:[{id:'i',subject:'Artist contact',category:'Artist submission',priority:'High',status:'Pending',due:'2026-12-10'}],
 operationsTargets:[{id:'g',name:'Registrations',metric:'Ambassador sign-ups',goal:'20',progress:'999',due:'2026-12-30'}],
 operationsIncidents:[],operationsDecisions:[],operationsPartnerships:[]
 },
 render(){this.lastRender='dashboard'},
 esc:x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 $:id=>els[id]||null,log(){},clone(){return JSON.parse(JSON.stringify(ctx.db))},commit(d){committed=d;ctx.db=d;return true;},
 sync:async()=>{},refresh:async()=>{},request:async()=>({}),
 dirty:false,busy:false,conflict:false,
 uid:()=> 'newid',stamp:()=> '2026-12-15T18:00:00.000Z',
 today:()=> '2026-12-15',date:()=> '2026-12-15',
 artistName:()=> 'Artist One',catalogueTotal:()=>1,uploadedTotal:()=>0,
 download:()=>{},alert:()=>{},confirm:()=>true,
 Date,Promise,JSON,Number,String,Array,Object,Set,Map,Math,console
};
vm.createContext(ctx);vm.runInContext(js,ctx);
assert.ok(ctx.window.LivyExecutive);
assert.ok(ctx.window.LivyExecutive.getModules().includes('inbox'));
assert.ok(ctx.window.LivyExecutive.getModules().includes('finance'));
assert.equal(ctx.window.LivyExecutive.progressFor({metric:'Ambassador sign-ups',goal:20}),4,'uses recorded sign-ups, not target data');
assert.equal(ctx.window.LivyExecutive.progressFor({metric:'Registered tracks'}),1);
ctx.render();
assert.match(view.innerHTML,/Head of Operations/);
assert.match(view.innerHTML,/Open inbox/);
assert.match(view.innerHTML,/4 \/ 20/,'targets must reflect actual manual records rather than invented figures');
assert.match(view.innerHTML,/Artist contact/);
assert.match(view.innerHTML,/overdue/i);
assert.equal(dialogOpen,false);
assert.equal(committed,null,'render must not modify catalogue or user data');
assert.match(view.innerHTML,/Executive Command Centre|LIVY Head of Operations/);
assert.equal(ctx.page,'executive');
console.log('LIVY 6.0 executive: all owner modules, privacy, truthful targets and no render-time mutations verified.');
