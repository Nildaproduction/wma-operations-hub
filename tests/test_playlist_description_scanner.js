const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync('livy-playlist-scanner.js','utf8');
const ops=fs.readFileSync('livy-operations.js','utf8');
const index=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const version=JSON.parse(fs.readFileSync('version.json','utf8'));

assert.ok(fs.readFileSync('sw.js','utf8').includes("RELEASE_VERSION = '"+version.version+"'"));
assert.match(index,/src="\.\/livy-playlist-scanner\.js"/);
assert.match(sw,/livy-playlist-scanner\.js/);
assert.match(sw,/wma-cloud-v\d+/);
assert.match(ops,/Playlist description<textarea name="description"/);
assert.match(ops,/data-save-playlist-description/);
assert.match(ops,/data-scan-playlist/);
assert.match(ops,/data-playlist-add-track/);
assert.match(ops,/data-playlist-remove-track/);
assert.match(ops,/playlistShortlist/);
assert.match(ops,/Playlist shortlist/);
assert.doesNotMatch(code,/streamCount|popularityScore|downloadAudio|audio-ssl\.itunes\.apple/);

const calls=[];
const ctx={
  window:{},JSON,Date,URL,Error,Map,Set,RegExp,Object,Number,Promise,Array,String,
  setTimeout,clearTimeout,AbortController,
  fetch:async url=>{
    calls.push(String(url));
    const parsed=new URL(String(url));
    const name=parsed.searchParams.get('term');
    const id=parsed.searchParams.get('id');
    if(parsed.pathname.endsWith('/search')){
      const names=['Njerae','Xenia Manasseh',"Nikita Kering'",'Karun'];
      const i=names.indexOf(name);
      return {ok:true,json:async()=>({results:i>=0?[{artistId:12000+i,artistName:names[i],
        artistViewUrl:'https://music.apple.com/ke/artist/'+(12000+i)}]:[]})};
    }
    if(parsed.pathname.endsWith('/lookup')){
      const n=Number(id),names=['Njerae','Xenia Manasseh',"Nikita Kering'",'Karun'];
      const i=n-12000;
      return {ok:true,json:async()=>({results:i>=0&&i<4?[
        {wrapperType:'artist',artistId:n,artistName:names[i]},
        {wrapperType:'track',trackId:70000+i,artistId:n,artistName:names[i],
         trackName:'Love In The Night',collectionName:'Heart Songs',releaseDate:'2026-11-01',
         primaryGenreName:'R&B/Soul',trackViewUrl:'https://music.apple.com/ke/song/'+(70000+i),
         artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/example.jpg'},
        {wrapperType:'track',trackId:81000+i,artistId:999999,artistName:'Wrong Artist',
         trackName:'Do Not Add',releaseDate:'2026-11-01',primaryGenreName:'R&B/Soul'}
      ]:[]})};
    }
    throw Error('Unexpected API path');
  },
  radarCache:{watchlist:[]}
};
vm.createContext(ctx);
vm.runInContext(code,ctx);
const api=ctx.window.LivyPlaylistScanner;
assert.ok(api);

const brief='Romantic late-night Kenyan and Tanzanian R&B with soulful melodies.';
const intent=api.interpret(brief,'RnB City');
assert.deepEqual(Array.from(intent.nations),['KE','TZ']);
assert.equal(intent.genres.rnb,true);
assert.equal(intent.moods.romantic,true);
assert.equal(intent.moods.calm,true);
assert.equal(api.interpret('Kenyan soul songs','RnB Kenya').nations.length,1);
assert.ok(api.seedArtists(intent,{artists:[]}).length>=20);
const db={artists:[],releases:[],songs:[],playlists:[],playlistShortlist:[]};
const scoring=api.scoreTrack({id:'70000',artist:'Njerae',title:'Love In The Night',
  date:'2026-11-01',genre:'R&B/Soul'},intent,db,new Date('2026-12-15'));
assert.equal(scoring.parts.genre,50);
assert.equal(scoring.parts.mood,20);
assert.equal(scoring.parts.recency,20);
assert.equal(scoring.score,90);
const notSame=api.resultsForArtist([
  {wrapperType:'track',artistId:111,trackId:701,trackName:'Wrong Artist'},
  {wrapperType:'track',artistId:333,trackId:702,trackName:'Love',primaryGenreName:'R&B/Soul'}
],{id:'333',name:'Correct'},{name:'Correct',country:'TZ'},intent,db);
assert.equal(notSame.length,1);
assert.equal(notSame[0].id,'702');

(async()=>{
 const plan={id:'playlist-1',name:'RnB City',description:brief};
 api.select(plan.id);
 assert.equal(api.getSelected(),plan.id);
 assert.match(api.render(plan,db),/Smart Song Scanner/);
 assert.match(api.render(plan,db),/Romantic late-night/);
 assert.match(api.render(plan,db),/Scan for matching songs/);
 let redraws=0;
 await api.scan(plan,db,()=>redraws++);
 const songs=api.results(plan);
 assert.equal(songs.length,4,'deduplicate identical tracks between storefronts');
 assert.equal(songs[0].score,90);
 assert.equal(api.getState(plan).visited.size,4,'scans four artist profiles per batch');
 assert.ok(redraws>=2);
 assert.ok(calls.some(x=>x.includes('itunes.apple.com/search?')));
 assert.ok(calls.some(x=>x.includes('itunes.apple.com/lookup?')));
 assert.ok(songs.every(x=>x.url.startsWith('https://music.apple.com')));
 assert.ok(songs.every(x=>x.title==='Love In The Night'));
 assert.match(api.render(plan,db),/Ranked song suggestions/);
 assert.match(api.render(plan,db),/90\/100/);
 assert.match(api.render(plan,db),/Shortlist/);
 const before=api.getState(plan).rows.length;
 plan.description='Energetic Kenyan hip-hop';
 api.getState(plan);
 assert.equal(api.getState(plan).rows.length,0,'description edit invalidates previous recommendations');
 assert.notEqual(before,0);
 console.log('Description scanner: editable brief, country/genre/mood parsing, official Apple IDs, track ranking and shortlist controls passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
