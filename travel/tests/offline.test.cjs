'use strict';
// Local contract tests: simulated service worker cache; no network access.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function worker(){
  const base='https://example.test/guide/';
  const calls={install:[],deleted:[]};
  const handlers={};
  const values=new Map();
  const version='travel-v2-shell:'+encodeURIComponent(base)+':1.0.0';
  const names=[version,'unrelated','travel-v2-shell:'+encodeURIComponent(base)+':old','travel-v2-shell:'+encodeURIComponent('https://example.test/guide-two/')+':old'];
  const caches={
    open:async name=>{assert.equal(name,version);return {
      addAll:async requests=>{calls.install.push(...requests);},
      match:async key=>values.get(key)
    };},
    keys:async()=>names,
    delete:async key=>{calls.deleted.push(key);return true;}
  };
  const ctx=vm.createContext({self:{registration:{scope:base},addEventListener:(evt,fn)=>{handlers[evt]=fn;}},caches,URL,Request,Response,fetch:async()=>{throw Error('offline');},console});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8'),ctx);
  function event(type,request){let promise;handlers[type]({request,waitUntil:p=>{promise=p;},respondWith:p=>{promise=p;}});return promise;}
  const nav=url=>({method:'GET',mode:'navigate',url});
  const asset=url=>({method:'GET',mode:'cors',url});
  return {base,calls,values,event,nav,asset,names,version};
}

test('offline shell precache, relative scope and targeted cleanup',async()=>{
  const w=worker();await w.event('install');await w.event('activate');
  const urls=w.calls.install.map(r=>r.url);
  assert.ok(urls.includes(w.base+'budget.html'));
  assert.ok(urls.includes(w.base+'data/trips.js'));
  assert.ok(!urls.includes(w.base+'sync.js'));
  assert.ok(urls.every(u=>u.startsWith(w.base)));
  assert.equal(new Set(urls).size,urls.length);
  assert.deepEqual(w.calls.deleted,[w.names[2]]);
});

test('offline routing stays on correct pages; HTML fallback only on navigation',async()=>{
  const w=worker();
  w.values.set(w.base+'index.html',new Response('guide'));
  w.values.set(w.base+'budget.html',new Response('budget'));
  w.values.set(w.base+'app.js',new Response('script'));
  assert.equal(await (await w.event('fetch',w.nav(w.base+'?trip=china'))).text(),'guide');
  assert.equal(await (await w.event('fetch',w.nav(w.base+'budget.html?trip=china'))).text(),'budget');
  assert.equal(await (await w.event('fetch',w.asset(w.base+'app.js?v=1'))).text(),'script');
  const offline=await w.event('fetch',w.nav(w.base+'not-cached'));
  assert.equal(offline.status,503);assert.match(offline.headers.get('Content-Type'),/^text\/html/);
  assert.equal(w.event('fetch',w.asset(w.base+'not-cached.css')),undefined);
  await assert.rejects(w.event('fetch',w.asset(w.base+'budget.js')));
  assert.equal(w.event('fetch',w.nav('https://example.test/guide-two/')),undefined);
  assert.equal(w.event('fetch',w.nav('https://else.test/guide/')),undefined);
  assert.equal(w.event('fetch',{method:'POST',url:w.base+'budget.html'}),undefined);
});

