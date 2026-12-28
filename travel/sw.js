/* Travel v2: immutable scoped offline shell. Bump VERSION for every shell change. */
'use strict';
const VERSION = '1.0.0';
const SCOPE = new URL(self.registration.scope);
const PREFIX = 'travel-v2-shell:' + encodeURIComponent(SCOPE.href) + ':';
const CACHE = PREFIX + VERSION;
const SHELL = ['index.html','app.js','styles.css','core.js','data/trips.js','budget.html','budget.css','budget.js','budget-model.js','offline.js','icon.svg','manifest.webmanifest'];
const shellUrls = new Set(SHELL.map(file => new URL(file,SCOPE).href));
function shellKey(url){
  if(url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname))return null;
  if(url.pathname === SCOPE.pathname) return new URL('index.html', SCOPE).href;
  const canonical = new URL(url.pathname,url.origin).href;
  return shellUrls.has(canonical) ? canonical : null;
}
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([...shellUrls].map(url=>new Request(url,{cache:'reload',credentials:'same-origin'})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))));
});
function offlinePage(){return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Нет сети</title><p>Страница ещё не сохранена офлайн.</p><p><a href="'+new URL('index.html',SCOPE).href+'">Открыть путеводитель</a></p>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}});}
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname))return;
  const key=shellKey(url);
  if(!key){
    if(req.mode==='navigate')event.respondWith(fetch(req).catch(offlinePage));
    return;
  }
  event.respondWith(caches.open(CACHE).then(cache=>cache.match(key)).catch(()=>undefined).then(cached=>cached||fetch(req)).catch(error=>{
    if(req.mode==='navigate')return offlinePage();
    throw error;
  }));
});
