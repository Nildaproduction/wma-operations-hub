const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const radar=fs.readFileSync('radar-ui.js','utf8');
const css=fs.readFileSync('livy-glass.css','utf8');
const index=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const version=JSON.parse(fs.readFileSync('version.json','utf8'));
assert.ok(fs.readFileSync('sw.js','utf8').includes("RELEASE_VERSION = '"+version.version+"'"));
assert.match(index,/<link rel="stylesheet" href="\.\/livy-glass\.css">/);
assert.match(sw,/livy-glass\.css/);
assert.match(css,/backdrop-filter:blur/);
assert.match(css,/-webkit-backdrop-filter:blur/);
assert.match(css,/\.radar-artist-summary/);
assert.match(css,/#livyMobileNav/);
assert.match(css,/prefers-reduced-motion/);
assert.match(css,/@supports not \(backdrop-filter/);
assert.match(radar,/data-artist-card/);
assert.match(radar,/details\.addEventListener\('toggle'/);
assert.match(radar,/data-tracklist/);
assert.match(radar,/function displayArtistDiscography/);
assert.match(radar,/function radarSavedReleases/);
assert.match(radar,/Apple Music discography/);
const requests=[];
const testArtistID='1635827394';
const album=(collectionId,title,date,storefront,artistId=testArtistID)=>({
  wrapperType:'collection',collectionId,collectionName:title,artistId,
  releaseDate:date,trackCount:5,collectionType:'Album',storefront,
  artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/a.jpg',
  collectionViewUrl:'https://music.apple.com/us/album/test/'+collectionId
});
const context={
  console,JSON,Error,Promise,Map,Set,URL,URLSearchParams,
  setTimeout,clearTimeout,AbortController,
  esc:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  livyAnswer:()=>'', db:{artists:[],releases:[],songs:[]},
  fetch:async url=>{
    const text=String(url);
    requests.push(text);
    const params=new URL(text).searchParams;
    assert.equal(params.get('id'),testArtistID);
    assert.equal(params.get('entity'),'album');
    if(params.get('country')==='KE')
      return {ok:true,json:async()=>({results:[
        {wrapperType:'artist',artistId:Number(testArtistID),artistName:'Example'},
        album(101,'First Album','2023-03-10','KE'),
        album(102,'Later EP','2025-01-20','KE')
      ]})};
    return {ok:true,json:async()=>({results:[
      album(102,'Later EP','2025-01-20','US'),
      album(103,'Latest Single','2026-12-15','US'),
      album(999,'Wrong Artist','2026-01-01','US','77777')
    ]})};
  }
};
vm.createContext(context);
vm.runInContext(radar+'\nthis.api={loadArtistDiscography,appleAlbumDisplay,radarArtistCard,radarSavedReleases,appleAlbumCard,discographyCache,safeAppleArtwork};',context);
const api=context.api;
(async()=>{
  const watch={catalogue_id:'a1',name:'Example',apple:testArtistID,search_spellings:'EXAMPLE'};
  const result=await api.loadArtistDiscography(watch);
  assert.equal(result.items.length,3,'merge KE and US; reject different artist IDs');
  assert.deepEqual(Array.from(result.items,x=>x.title),['Latest Single','Later EP','First Album']);
  assert.equal(requests.length,2,'one request per storefront');
  await api.loadArtistDiscography(watch);
  assert.equal(requests.length,2,'reuse cached response');
  assert.equal(result.failures.length,0);
  assert.ok(api.appleAlbumCard(result.items[0]).includes('data-tracklist="103"'));
  assert.ok(api.appleAlbumCard(result.items[0]).includes('Latest Single'));
  assert.equal(api.appleAlbumDisplay(album(11,'Wrong Album','2026-01-01','KE','999'),testArtistID),'');
  assert.equal(api.safeAppleArtwork('https://untrusted.example/image.png'),'');
  assert.match(api.radarArtistCard(watch),/<details class="radar-artist-card"/);
  assert.match(api.radarArtistCard(watch),/Apple Music ID/);
  vm.runInContext('radarCache.releases='+JSON.stringify([
    {id:'one',artist:'Example',title:'Stored Release',date:'2025-03-20',source:'Apple Music'},
    {id:'two',artist:'Another Artist',title:'Unrelated',date:'2026-01-01'}
  ]),context);
  assert.deepEqual(Array.from(api.radarSavedReleases(watch),x=>x.title),['Stored Release']);
  console.log('LIVY discography and glass design tests passed');
})().catch(error=>{console.error(error);process.exitCode=1});
