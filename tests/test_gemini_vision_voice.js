// Real handler tests with mocked Supabase Auth and Gemini API — no network or secrets.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ui=fs.readFileSync('livy-ai-gemini.js','utf8');
const edge=fs.readFileSync('supabase/functions/livy-ai/index.ts','utf8');
const html=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const config=fs.readFileSync('supabase/config.toml','utf8');
assert.match(html,/src="\.\/livy-ai-gemini\.js"/);
assert.match(sw,/livy-ai-gemini\.js/);
assert.match(ui,/getDisplayMedia\(\{video:true,audio:false\}\)/);
assert.match(ui,/stream\.getTracks\(\)\.forEach\(track=>track\.stop\(\)\)/);
assert.match(ui,/SpeechRecognition/);
assert.match(ui,/SpeechSynthesisUtterance/);
assert.match(ui,/confirm\('Save these reviewed/);
assert.match(ui,/uploadStatus:'not uploaded'/);
assert.match(ui,/status:'draft'/);
assert.match(ui,/validate\(d\)/);
assert.match(ui,/data-type="livy-ai"/);
assert.doesNotMatch(ui,/generativelanguage\.googleapis\.com|GEMINI_API_KEY|AIza[0-9A-Za-z_-]{30,}/);
assert.match(edge,/\/auth\/v1\/user/);
assert.match(edge,/GEMINI_API_KEY/);
assert.match(edge,/source|image|metadata/);
assert.match(config,/verify_jwt = false/);

const view={innerHTML:''};
const nav={querySelector:()=>null,insertAdjacentHTML:()=>{}};
const nodes={view,nav};
const fakeWindow={};
const browser={
 window:fakeWindow,document:{},navigator:{},
 page:'livy-ai',db:{artists:[],songs:[],releases:[],tasks:[]},
 session:{access_token:'token'},esc:x=>String(x??'').replace(/[&<>"']/g,''),
 $:id=>nodes[id]||null,render:()=>{},request:async()=>({}),refresh:async()=>{},
 uploadedTotal:()=>0,clone:()=>({artists:[],releases:[],songs:[],tasks:[],activity:[]}),
 today:()=> '2026-12-15',uid:()=>String(Math.random()),validate:()=>{},
 reconcileAutoTasks:()=>{},log:()=>{},commit:()=>true,confirm:()=>true,localStorage:{},
 setTimeout,clearTimeout,console
};
vm.createContext(browser);
vm.runInContext(ui,browser);
browser.render();
assert.match(view.innerHTML,/LIVY Head of Operations/);
assert.match(view.innerHTML,/Share screen &amp; capture|Share screen & capture/);
assert.match(view.innerHTML,/Choose screenshot/);
assert.match(ui,/Analyse image with Gemini/);
assert.match(view.innerHTML,/Include limited dashboard totals/);
assert.match(view.innerHTML,/Speech|Speak to LIVY/);
assert.deepEqual(JSON.parse(JSON.stringify(fakeWindow.LivyHeadOfOperations.getState())),
 {hasImage:false,hasDraft:false,recording:false});

let apiHandler;
let calls=[];
const fakeEnv={SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'sb_public_key',GEMINI_API_KEY:'private-test-only'};
const serverContext={
 Deno:{env:{get:k=>fakeEnv[k]},serve:fn=>{apiHandler=fn}},
 Response,Request,Headers,URL,AbortSignal,JSON,Date,Error,SyntaxError,Array,String,Number,Set,console,
 fetch:async(url,opts)=>{
   calls.push({url,opts});
   if(String(url).endsWith('/auth/v1/user'))return new Response(JSON.stringify({id:'user-123'}),{status:200});
   if(String(url).includes('rss.applemarketingtools.com'))return new Response(JSON.stringify({feed:{results:[
     {id:'chart-1',name:'Test song',artistName:'Example',url:'https://music.apple.com/ke/song/test',releaseDate:'2026-12-01'},
     {id:'chart-2',name:'Second song',artistName:'Example Two',url:'https://untrusted.example/track'}
   ]}}),{status:200});
   if(String(url).includes('generateContent')){
      const body=JSON.parse(opts.body);
      const vision=body.generationConfig?.responseMimeType==='application/json';
      return new Response(JSON.stringify({candidates:[{content:{parts:[{text:vision?
        JSON.stringify({artist:'Tiki ziki',releaseTitle:"Don't You Know",releaseType:'single',releaseDate:'2026-12-12',
          tracks:[{title:"Don't You Know",trackNumber:1,features:'',isrc:''}],uncertainty:['ISRC not visible']}):
        'Only verified totals can be used.'}]}}]}),{status:200});
   }
   throw Error('Unexpected URL '+url);
 }
};
vm.createContext(serverContext);
vm.runInContext(edge,serverContext);
assert.equal(typeof apiHandler,'function');

const base='https://nildaproduction.github.io';
const request=(body,token='Bearer token',origin=base)=>new Request('https://example.supabase.co/functions/v1/livy-ai',{
 method:'POST',headers:{origin,authorization:token,'content-type':'application/json'},
 body:JSON.stringify(body)
});
(async()=>{
 let r=await apiHandler(request({mode:'chat',question:'Hello'},'Bearer token','https://evil.invalid'));
 assert.equal(r.status,403);
 assert.equal(calls.length,0,'must reject unapproved origins before calling auth/Gemini');
 r=await apiHandler(request({mode:'chat',question:'Hello'},''));
 assert.equal(r.status,401);
 assert.equal(calls.length,0);
 r=await apiHandler(request({mode:'chat',question:'Hello',publicSummary:'Artists: 3'}));
 assert.equal(r.status,200);
 assert.equal((await r.json()).answer,'Only verified totals can be used.');
 assert.equal(calls.length,2,'one auth request plus one model request');
 const googleCall=calls.find(x=>String(x.url).includes('generativelanguage.'));
 assert.ok(googleCall);
 assert.equal(googleCall.opts.headers['x-goog-api-key'],'private-test-only');
 assert.ok(!googleCall.url.includes('private-test-only'));
 assert.equal(JSON.parse(googleCall.opts.body).generationConfig.responseMimeType,undefined);
 r=await apiHandler(request({mode:'vision',image:{mimeType:'image/jpeg',base64:'aGVsbG8='}}));
 assert.equal(r.status,200);
 const data=(await r.json()).draft;
 assert.equal(data.artist,'Tiki ziki');
 assert.equal(data.tracks.length,1);
 assert.equal(data.tracks[0].title,"Don't You Know");
 assert.deepEqual(JSON.parse(JSON.stringify(data.uncertainty)),['ISRC not visible']);
 r=await apiHandler(request({mode:'vision',image:{mimeType:'application/pdf',base64:'aGVsbG8='}}));
 assert.equal(r.status,400);
 r=await apiHandler(request({mode:'vision',image:{mimeType:'image/jpeg',base64:'BAD IMAGE <script>'}}));
 assert.equal(r.status,400);
 r=await apiHandler(request({mode:'chat',question:''}));
 assert.equal(r.status,400);
 r=await apiHandler(request({mode:'charts',country:'ke'}));
 assert.equal(r.status,200,'Apple country chart fetch allowed for authenticated user');
 const chart=await r.json();
 assert.equal(chart.source,'Apple Marketing Tools RSS');
 assert.equal(chart.country,'ke');
 assert.equal(chart.results.length,2);
 assert.equal(chart.results[0].name,'Test song');
 assert.equal(chart.results[1].url,'','untrusted chart URLs are never exposed as live links');
 r=await apiHandler(request({mode:'charts',country:'ZZ'}));
 assert.equal(r.status,400,'invalid countries rejected before fetching external chart');
 // Modern Supabase project: named publishable keys are available without the legacy anon key.
 fakeEnv.SUPABASE_PUBLISHABLE_KEYS=JSON.stringify({default:'sb_publishable_test'});
 delete fakeEnv.SUPABASE_ANON_KEY;
 const beforeNamed=calls.length;
 r=await apiHandler(request({mode:'chat',question:'Authenticated using named key'}));
 assert.equal(r.status,200);
 assert.equal(calls[beforeNamed].opts.headers.apikey,'sb_publishable_test');
 // Regression: charts must still work when Gemini key is absent from Edge secrets.
 delete fakeEnv.GEMINI_API_KEY;
 const noKeyCalls=calls.length;
 r=await apiHandler(request({mode:'charts',country:'ke'}));
 assert.equal(r.status,200,'Apple country charts must not need Gemini credentials');
 assert.equal((await r.json()).results.length,2);
 assert.equal(calls.length,noKeyCalls+2,'charts should only fetch user auth and Apple RSS');
 r=await apiHandler(request({mode:'chat',question:'Test missing API key'}));
 assert.equal(r.status,503,'AI chat should clearly identify missing Gemini secret');
 const missingKey=await r.json();
 assert.match(missingKey.error,/GEMINI_API_KEY/);
 assert.deepEqual(JSON.parse(JSON.stringify(missingKey.missing)),['GEMINI_API_KEY']);
 assert.ok(!JSON.stringify(missingKey).includes('private-test-only'));
 // Missing Supabase public key should be diagnosed without mentioning Gemini first.
 delete fakeEnv.SUPABASE_PUBLISHABLE_KEYS;
 r=await apiHandler(request({mode:'charts',country:'ke'}));
 assert.equal(r.status,503);
 assert.match((await r.json()).error,/SUPABASE_PUBLISHABLE_KEYS/);
 console.log('Gemini Vision & Voice integration: frontend, auth, origin protection, chat, image extraction, validation, no frontend secret passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
