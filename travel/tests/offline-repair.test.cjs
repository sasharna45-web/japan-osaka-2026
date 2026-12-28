'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','offline.js'),'utf8');
const scope='https://example.test/guide/travel/';
function harness(onLine){
  let cached=new Set(),requests=0;
  let collect={};
  const worker={scriptURL:scope+'sw.js'};
  const reg={scope,active:worker,addEventListener(){}};
  const sw={controller:worker,register:async()=>reg,ready:Promise.resolve(reg),addEventListener(){}};
  const ctx=vm.createContext({navigator:{serviceWorker:sw,onLine},isSecureContext:true,URL,Request,CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts.detail;}},setTimeout,document:{visibilityState:'visible',addEventListener(){}},caches:{open:async key=>{
    assert.equal(key,'travel-v2-shell:'+encodeURIComponent(scope)+':1.0.0');
    return {match:async u=>cached.has(u)?{}:undefined,addAll:async items=>{requests++;for(const r of items)cached.add(r.url);}};
  }}});
  ctx.window=ctx;ctx.dispatchEvent=()=>{};ctx.addEventListener=(type,handler)=>collect[type]=handler;
  vm.runInContext(source,ctx);
  return {ctx,collect,requests:()=>requests,clear:()=>cached.clear(),size:()=>cached.size};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('repair the template-only cache when older page clears it and network is available',async()=>{
 const h=harness(true);await tick();await tick();
 assert.equal(h.ctx.travelPwaState.status,'ready');assert.equal(h.size(),12);assert.equal(h.requests(),1);
 h.clear();await h.collect.focus();assert.equal(h.size(),12);assert.equal(h.requests(),2);
 assert.equal(h.ctx.travelPwaState.status,'ready');
});
test('do not claim a missing offline cache is ready when network is absent',async()=>{
 const h=harness(false);await tick();await tick();
 assert.equal(h.ctx.travelPwaState.status,'unavailable');assert.equal(h.requests(),0);
});
