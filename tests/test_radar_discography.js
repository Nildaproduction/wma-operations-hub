const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('radar-ui.js','utf8');
const index=fs.readFileSync('index.html','utf8');
const styles=fs.readFileSync('livy-glass.css','utf8');
const worker=fs.readFileSync('sw.js','utf8');
const version=JSON.parse(fs.readFileSync('version.json','utf8'));
const esc=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
let requests=[];
const collections={
 KE:[
  {wrapperType:'artist',artistId:1534272288,artistName:'Lilmaina'},
  {wrapperType:'collection',artistId:1534272288,collectionId:100,collectionName:'Old EP',releaseDate:'2024-04-02T00:00:00Z',trackCount:4,artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/example.jpg',collectionViewUrl:'https://music.apple.com/ke/album/100'},
  {wrapperType:'collection',artistId:22,collectionId:999,collectionName:'Wrong artist',releaseDate:'2025-01-01',trackCount:9},
  {wrapperType:'collection',artistId:1534272288,collectionId:101,collectionName:'New Single',releaseDate:'2026-12-10T00:00:00Z',trackCount:1}
 ],
 US:[
  {wrapperType:'collection',artistId:1534272288,collectionId:100,collectionName:'Old EP',releaseDate:'2024-04-02',trackCount:4},
  {wrapperType:'collection',artistId:1534272288,collectionId:102,collectionName:'First Album',releaseDate:'2023-02-10',trackCount:10}
 ]
};
const ctx={URL,URLSearchParams,console,livyAnswer:()=>'',esc,fetch:async url=>{
 requests.push(String(url));
 const query=new URL(String(url)).searchParams;
 if(query.get('entity')==='song'){
  return {ok:true,json:async()=>({results:[
   {wrapperType:'collection',collectionId:100},
   {wrapperType:'track',collectionId:100,discNumber:1,trackNumber:2,trackName:'Second track'},
   {wrapperType:'track',collectionId:100,discNumber:1,trackNumber:1,trackName:'First track'},
   {wrapperType:'track',collectionId:99,trackName:'Other album'}
  ]})};
 }
 return {ok:true,json:async()=>({results:collections[query.get('country')]||[]})};
}};
vm.createContext(ctx);
vm.runInContext(source+'\nthis.api={fetchArtistDiscography,fetchDiscographyTracks,artistAccordion,discographyReleaseMarkup,appleArtwork};',ctx);
(async()=>{
 const api=ctx.api;
 const catalogue=await api.fetchArtistDiscography('1534272288');
 assert.equal(catalogue.releases.length,3);
 assert.deepEqual(Array.from(catalogue.releases.map(x=>x.title)),['New Single','Old EP','First Album']);
 assert.deepEqual(Array.from(catalogue.releases.map(x=>x.type)),['Single','EP','Album']);
 assert.ok(requests.some(x=>x.includes('entity=album')&&x.includes('country=KE')));
 assert.ok(requests.some(x=>x.includes('entity=album')&&x.includes('country=US')));
 const count=requests.length;
 await api.fetchArtistDiscography('1534272288');
 assert.equal(requests.length,count,'cached releases should not trigger repeat requests');
 await assert.rejects(api.fetchArtistDiscography('invalid'),/valid Apple Music/);
 assert.equal(api.appleArtwork('https://example.com/evil.jpg'),'');
 assert.match(api.appleArtwork('https://is1-ssl.mzstatic.com/image/thumb/a.jpg'),/mzstatic/);
 const tracks=await api.fetchDiscographyTracks('100');
 assert.deepEqual(Array.from(tracks),['First track','Second track']);
 assert.equal(requests.length,count+1);
 const artist=api.artistAccordion({catalogue_id:'a1',name:'Lilmaina',apple:'1534272288'});
 assert.match(artist,/livy-radar-artist/);
 assert.match(artist,/Tap to browse releases/);
 assert.match(api.discographyReleaseMarkup(catalogue.releases[0]),/livy-radar-release/);
 assert.match(api.discographyReleaseMarkup(catalogue.releases[1]),/Open release/);
 assert.match(source,/details.addEventListener\('toggle'/);
 assert.match(index,/href="\.\/livy-glass\.css"/);
 assert.match(worker,/livy-glass\.css/);
 assert.equal(version.version,'5.3.0');
 assert.match(styles,/backdrop-filter:blur/);
 assert.match(styles,/prefers-reduced-motion/);
 assert.match(styles,/touch-action:manipulation/);
 console.log('Discography and glassmorphism integration checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
