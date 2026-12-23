const CACHE='pianobasique-o-v24';
const ASSETS=['./index.html','./native-bridge.js','./lutherie.js','./midi-profile.js','./yamaha-clp825-profile.json','./macros.js','./master-live.js','./demo-piano.js','./matter.js','./spatial.js','./live-pcm.js','./manifest.webmanifest','./icon.svg','./mechanics/SOURCES.md',...['rel28','rel52','rel76','pedalD1','pedalU1'].map(n=>'./mechanics/'+n+'.ogg'),...[24,36,48,60,72,84,96,108].map(n=>'./demo-samples/'+n+'.ogg')];
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(ASSETS.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})));
  // Ne pas activer un cache si le CDN a renvoyé un ancien index.
  const index=await cache.match('./index.html');
  if(!index||!(await index.text()).includes(CACHE.match(/v[0-9]+$/)[0].toUpperCase()+' · Tout reste local'))throw Error('Version HTML non concordante');
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  await self.clients.claim();
  await Promise.all((await caches.keys()).filter(k=>k.startsWith('pianobasique-')&&k!==CACHE).map(k=>caches.delete(k)));
})()));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url),scope=new URL(self.registration.scope);
  if(e.request.method!=='GET'||u.origin!==scope.origin||!u.href.startsWith(scope.href))return;
  // Une navigation versionnée charge le même ensemble HTML/JS que le worker actif.
  const app=e.request.mode==='navigate'&&(u.pathname===scope.pathname||u.pathname===scope.pathname+'index.html');
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(app?'./index.html':e.request);
    return cached||fetch(e.request);
  })());
});
