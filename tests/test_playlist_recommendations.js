const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('livy-playlist-recs.js','utf8');
const ops=fs.readFileSync('livy-executive.js','utf8');
const index=fs.readFileSync('index.html','utf8');
const worker=fs.readFileSync('sw.js','utf8');
const version=JSON.parse(fs.readFileSync('version.json','utf8'));
assert.ok(fs.readFileSync('sw.js','utf8').includes("RELEASE_VERSION = '"+version.version+"'"));
assert.ok(index.includes('<script src="./livy-playlist-recs.js"></script>'));
assert.match(worker,/livy-playlist-recs\.js/);
assert.match(ops,/LivyPlaylistRecommendations/);
assert.match(ops,/\['recommendations','Song Discovery'/);
assert.match(ops,/playlistShortlist/);
assert.match(ops,/playlistShortlist/);
assert.match(source,/itunes\.apple\.com\/?('|")?\s*\+/);
assert.doesNotMatch(source,/streamCount|estimatedStreams|popularity.*\*|fakeStream/);
const ctx={window:{},URL,Date,console,fetch:async()=>{throw Error('No network in tests')},AbortController,setTimeout,clearTimeout};
vm.createContext(ctx);
vm.runInContext(source,ctx);
const api=ctx.window.LivyPlaylistRecommendations;
assert.ok(api);
const local={artists:[{id:'artist-1',name:'Jux',genre:'R&B',country:'Tanzania'}],
  releases:[{id:'release-1',artistId:'artist-1',title:'Test Love'}],
  songs:[{id:'song-1',releaseId:'release-1',title:'Test Love'}]};
let seeds=api.artistSeed(local);
assert.equal(seeds.length,20);
assert.ok(seeds.some(x=>x.name==='Njerae'&&x.country==='KE'));
assert.ok(seeds.some(x=>x.name==='Jux'&&x.country==='TZ'));
api.reset('kenya');
seeds=api.artistSeed(local);
assert.ok(seeds.length>=10&&seeds.every(x=>x.country==='KE'));
api.reset('tanzania');
seeds=api.artistSeed(local);
assert.ok(seeds.length>=10&&seeds.every(x=>x.country==='TZ'));
api.reset('city');
const yes=api.matchArtist('Xenia Manasseh',[
  {artistId:1234,artistName:'Xenia Manasseh',artistViewUrl:'https://music.apple.com/us/artist/1234'}]);
assert.equal(yes.artist.id,'1234');
const no=api.matchArtist('Karun',[
  {artistId:1234,artistName:'Karun'},
  {artistId:6789,artistName:'Karun'}]);
assert.equal(no.artist,null,'ambiguous exact-name IDs must not be chosen');
const fuzzy=api.matchArtist('Njerae',[
  {artistId:1234,artistName:'Njerae Official'}]);
assert.equal(fuzzy.artist,null,'similar artist names may not be automatically confirmed');
const appleArtist={id:'1234',name:'Jux'};
const verified=api.verifiedSongs([
  {trackId:77,artistId:1234,trackName:'Test Love',wrapperType:'track',
   releaseDate:'2026-11-01',primaryGenreName:'R&B/Soul',trackViewUrl:'https://music.apple.com/ke/song/test/77'},
  {trackId:78,artistId:9000,trackName:'Another Person',wrapperType:'track',
   releaseDate:'2026-11-01',primaryGenreName:'R&B/Soul'},
  {trackId:80,artistId:1234,trackName:'Not A Track',wrapperType:'collection'},
],appleArtist,{country:'TZ',name:'Jux'},local);
assert.equal(verified.length,1);
assert.equal(verified[0].id,'77');
assert.equal(verified[0].country,'TZ');
assert.equal(verified[0].scoreParts.genre,45);
assert.equal(verified[0].scoreParts.evidence,15);
assert.ok(verified[0].score>80);
const old=api.scoreTrack({id:'80',date:'2021-01-01',artist:'Jux',title:'Not In Catalogue',genre:'Pop',url:'https://music.apple.com/ke/song/80'},local,new Date('2026-12-15'));
assert.equal(old.scoreParts.genre,25);
assert.equal(old.scoreParts.recency,10);
assert.equal(old.scoreParts.evidence,0);
assert.ok(old.score<verified[0].score);
const rendered=api.render(local);
assert.match(rendered,/RnB City/);
assert.match(rendered,/RnB Tanzania/);
assert.match(rendered,/Songs ranked by verified release data/);
assert.match(rendered,/not streams or chart popularity/);
assert.match(rendered,/Find verified recommendations/);
console.log('LIVY playlist recommendations: filter, ranking, ID ambiguity, source and shortlist integration checks passed');
