import assert from 'node:assert/strict';
const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'test-key',LIVY_INTELLIGENCE_OWNER_ID:'owner',YOUTUBE_API_KEY:'fake',SPOTIFY_CLIENT_ID:'fake',SPOTIFY_CLIENT_SECRET:'fake',AUDD_API_TOKEN:'fake'};
let handler;globalThis.Deno={env:{get:n=>env[n]},serve:fn=>{handler=fn;}};
const reply=(x,status=200)=>new Response(JSON.stringify(x),{status});
let calls=[];
globalThis.fetch=async(url,opts={})=>{
 const u=new URL(url);calls.push(u.hostname);
 if(u.hostname==='example.supabase.co')return reply({id:opts.headers.Authorization==='Bearer wrong'?'not-owner':'owner'});
 if(u.hostname==='itunes.apple.com'){
  const wanted={wrapperType:'track',kind:'song',trackName:'Track',artistName:'Artist',collectionName:'Right Album',trackViewUrl:'https://music.apple.com/ke/album/right/1?i=2',artworkUrl100:'https://is1-ssl.mzstatic.com/right.jpg'};
  return reply({results:[{...wanted,artistName:'Other',artworkUrl100:'https://is1-ssl.mzstatic.com/wrong.jpg'},{...wanted,collectionName:'Wrong Album',artworkUrl100:'https://is1-ssl.mzstatic.com/wrong2.jpg'},wanted]});
 }
 if(u.hostname==='accounts.spotify.com')return reply({access_token:'test',expires_in:300});
 if(u.hostname==='api.spotify.com')return reply({tracks:{items:[{name:'Track',artists:[{name:'Artist'}],album:{name:'Right Album',images:[{url:'https://i.scdn.co/spotify.jpg'}]},external_urls:{spotify:'https://open.spotify.com/track/ABC'}}]}});
 if(u.hostname==='www.googleapis.com')return reply({items:[{id:{videoId:'aaaaaaaaaaa'},snippet:{title:'Track remix',channelTitle:'Artist - Topic'}},{id:{videoId:'bbbbbbbbbbb'},snippet:{title:'Track',channelTitle:'Artist - Topic'}}]});
 if(u.hostname==='api.audd.io')return reply({status:'success',result:{title:'Track',artist:'Artist',album:'Right Album',song_link:'https://song.link/s/ABC',apple_music:{url:'https://music.apple.com/ke/album/right/1?i=2',artwork:{url:'https://is1-ssl.mzstatic.com/abc/{w}x{h}bb.jpg'}},spotify:{external_urls:{spotify:'https://open.spotify.com/track/ABC'}}}});
 throw Error('Unexpected mocked endpoint');
};
await import('../supabase/functions/livy-intelligence-feeds/index.ts');
const req=(body,token='ok')=>new Request('https://example.com',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
const input={action:'track-metadata',title:'Track',artist:'Artist',album:'Right Album'};
let res=await handler(req(input,'wrong'));assert.equal(res.status,403);assert.deepEqual(calls,['example.supabase.co']);
res=await handler(req(input));assert.equal(res.status,200);const data=await res.json();
assert.equal(data.artwork,'https://is1-ssl.mzstatic.com/right.jpg');assert.equal(data.appleUrl,'https://music.apple.com/ke/album/right/1?i=2');
assert.equal(data.spotifyUrl,'https://open.spotify.com/track/ABC');assert.equal(data.youtubeUrl,'https://www.youtube.com/watch?v=bbbbbbbbbbb');assert.equal(data.partial,false);
res=await handler(req({...input,album:'Unknown album'}));const missing=await res.json();assert.equal(missing.artwork,'');assert.equal(missing.appleUrl,'');
const form=new FormData();form.append('file',new Blob(['test'],{type:'audio/wav'}),'sample.wav');
res=await handler(new Request('https://example.com',{method:'POST',headers:{Authorization:'Bearer ok'},body:form}));const m=(await res.json()).match;
assert.equal(m.artwork,'https://is1-ssl.mzstatic.com/abc/600x600bb.jpg');assert.equal(m.spotifyUrl,'https://open.spotify.com/track/ABC');assert.equal(m.url,'https://song.link/s/ABC');
console.log('Metadata Edge tests: authorization, strict album matching, correct provider URLs, artwork template, original recognition path passed.');
