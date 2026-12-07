const CACHE='ttgt-web-__CACHE_VERSION__';
const SHELL=['./','./index.html','./style.css','./app.js','./model.js','./sync.js','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png','./data/base.json'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL.map(url=>new Request(url,{cache:'reload'}))))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('ttgt-web-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url),scope=new URL(self.registration.scope);
  if(event.request.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
  // Versioned cache stays internally consistent; remote replacement data is
  // validated and saved by the application, never cached blindly here.
  if(event.request.mode==='navigate'){event.respondWith(caches.open(CACHE).then(c=>c.match('./index.html')).then(r=>r||fetch(event.request)));return}
  if(SHELL.some(p=>new URL(p,scope).href===url.href))event.respondWith(caches.open(CACHE).then(c=>c.match(event.request)).then(r=>r||fetch(event.request)));
});

self.addEventListener('message',event=>{if(event.data?.type==='ACTIVATE')event.waitUntil(self.skipWaiting())});
