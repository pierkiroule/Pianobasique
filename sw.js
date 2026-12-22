const CACHE='pianobasique-o-v13';
const ASSETS=['./','./index.html','./macros.js','./master-live.js','./demo-piano.js','./matter.js','./spatial.js','./live-pcm.js','./manifest.webmanifest','./icon.svg','./mechanics/SOURCES.md',...['rel28','rel52','rel76','pedalD1','pedalU1'].map(n=>'./mechanics/'+n+'.ogg'),...[24,36,48,60,72,84,96,108].map(n=>'./demo-samples/'+n+'.ogg')];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('pianobasique-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope))return;
 if(e.request.mode==='navigate'){e.respondWith(caches.match('./index.html').then(r=>r||fetch(e.request)));return;}
 e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));
});

