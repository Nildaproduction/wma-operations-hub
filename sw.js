/* LIVY PWA worker. Increment CACHE_VERSION with each public release. */
const CACHE_VERSION = 'wma-cloud-v53';
const RELEASE_VERSION = '6.10.1';
const ASSETS = ['./', './index.html', './terms.html', './privacy.html', './app-update.js', './livy-operations.js', './livy-ai-gemini.js', './livy-meeting-room.js', './livy-executive.js', './livy-research.js', './livy-catalogue-browser.js', './livy-upload-queue.js', './livy-playlist-scanner.js', './livy-playlist-recs.js', './livy-media-assets.js', './livy-intelligence.js', './livy-native-capture.js', './livy-track-metadata.js', './livy-track-metadata.css', './livy-listen.css', './listen-manifest.json', './listen-icon.svg', './livy-audio-queue.js', './livy-suite.js', './livy-office.svg', './livy-glass.css', './radar-ui.js', './manifest.json', './version.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_VERSION);
    // Request the current published bytes, not the browser's HTTP cache.
    // Check the complete shell before allowing activation.
    try {
      await cache.addAll(ASSETS.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})));
      const index=await cache.match('./index.html'),root=await cache.match('./'),updater=await cache.match('./app-update.js'),manifest=await cache.match('./version.json');
      const [html,rootHTML,js,meta]=await Promise.all([index.text(),root.text(),updater.text(),manifest.json()]);
      const marker='name="livy-release" content="'+RELEASE_VERSION+'"';
      if(!html.includes(marker)||!rootHTML.includes(marker)||!js.includes("CURRENT_VERSION = '"+RELEASE_VERSION+"'")||meta.version!==RELEASE_VERSION)throw Error('Published files have mixed release versions. Retry after deployment completes.');
    } catch(error){await caches.delete(CACHE_VERSION);throw error;}
  })());
  // Updates remain waiting until the user presses Install update.
});
self.addEventListener('message', event => {
  if (event.data?.type === 'LIVY_GET_VERSION') event.ports[0]?.postMessage({version:RELEASE_VERSION,cache:CACHE_VERSION});
  if (event.data?.type === 'LIVY_SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(
    names.filter(name => name.startsWith('wma-cloud-') && name !== CACHE_VERSION)
      .map(name => caches.delete(name))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Version checks must not be served from an old cache.
  if (url.pathname.endsWith('/version.json')) {
    event.respondWith(fetch(event.request, {cache: 'no-store'}));
    return;
  }
  // Serve the installed release as a consistent, offline-capable app shell.
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE_VERSION);
    const match=await cache.match(event.request,{ignoreSearch:true});
    if(match)return match;
    try{return await fetch(event.request);}catch(error){
      if(event.request.mode==='navigate'&&url.pathname.startsWith(new URL(self.registration.scope).pathname))return await cache.match('./index.html')||Response.error();
      return Response.error();
    }
  })());
});


self.addEventListener('notificationclick',event=>{event.notification.close();const data=event.notification.data||{};event.waitUntil((async()=>{const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=clients.find(c=>c.url.startsWith(self.registration.scope));if(client){await client.focus();client.postMessage({type:'LIVY_NOTIFICATION_OPEN',destination:data.destination,artistId:data.artistId,notificationId:data.notificationId,userId:data.userId});}else await self.clients.openWindow('./index.html'+(data.notificationId?'?livyNotice='+encodeURIComponent(data.notificationId):''));})());});
