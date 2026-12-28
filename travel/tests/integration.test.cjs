'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const files = f => fs.readFileSync(path.join(root,f),'utf8');
function memory() { const m=new Map(); return {get length(){return m.size}, key(i){return [...m.keys()][i]??null}, getItem(k){return m.get(k)??null},setItem(k,v){m.set(k,String(v));},removeItem(k){m.delete(k);}}; }
const store=memory();
global.localStorage=store;
const ctx=vm.createContext({window:global,globalThis:global});
vm.runInContext(files('data/trips.js'),ctx);
const C=require('../core.js'), B=require('../budget-model.js');
function sample(id,currency,timeZone){return {id,title:'Synthetic '+id,country:'Demo',currency,timeZone,budgetMinor:currency==='JPY'?10000:10000,days:[{id:'one',date:'2027-01-03',title:'One',city:'A',places:[{id:'place-one',name:'Example',address:'Example',minutes:60,travelMinutes:10}]}]};}
const japan=C.saveTrip(sample('qa-japan','JPY','Asia/Tokyo'));
const china=C.saveTrip(sample('qa-china','CNY','Asia/Shanghai'));
test('new trip configuration and planner progress are isolated from another trip and old legacy keys',()=>{
  store.setItem('japan2026_tracker_v1','legacy-never-touch');
  C.setActiveTripId(japan.id);
  C.saveState(japan.id,{schemaVersion:1,tripId:japan.id,placeStatuses:{'place-one':'done'}});
  C.setActiveTripId(china.id);
  assert.deepEqual(C.getState(china.id).placeStatuses,{});
  assert.equal(C.getState(japan.id).placeStatuses['place-one'],'done');
  assert.equal(store.getItem('japan2026_tracker_v1'),'legacy-never-touch');
});
test('budget storage isolates JPY/CNY, handoff restores both concurrent offline expenses without duplicate',()=>{
  const j=B.createLocalStore(store,japan), a=B.createLocalStore(store,china), b=B.createLocalStore(memory(),china);
  const op=(id,amountMinor)=>({id,type:'expense.add',at:10,date:'2027-01-03',category:'food',amountMinor,note:'synthetic'});
  j.append([op('j-1',1000)]);a.append([op('c-1',B.parseMinor('12,50','CNY'))]); b.append([op('c-2',250)]);
  assert.equal(B.summarize(china,a.read()).remaining,8750);
  assert.equal(B.summarize(japan,j.read()).remaining,9000);
  b.mergeBackup(a.exportBackup()); a.mergeBackup(b.exportBackup()); a.mergeBackup(b.exportBackup());
  assert.equal(B.summarize(china,a.read()).spent,1500);
  assert.equal(B.summarize(china,b.read()).spent,1500);
  assert.equal(a.read().length,2);
  const fresh=B.createLocalStore(memory(),china);fresh.mergeBackup(a.exportBackup());
  assert.equal(B.summarize(china,fresh.read()).remaining,8500);
  assert.throws(()=>j.mergeBackup(a.exportBackup()));
  assert.equal(B.summarize(japan,j.read()).remaining,9000);
});
test('near midnight, config and budget agree on local calendar',()=>{
 const now=new Date('2027-01-03T15:15:00Z');
 assert.equal(C.today(japan,now),'2027-01-04');assert.equal(B.today(japan,now),'2027-01-04');
 assert.equal(C.today(china,now),'2027-01-03');assert.equal(B.today(china,now),'2027-01-03');
});
test('shell contains only real local files and both pages load dependencies',()=>{
 for(const name of ['index.html','budget.html']){
   const html=files(name);for(const match of html.matchAll(/(?:src|href)=["'](\.\/[^"'#?]+)["']/g)){
     assert.ok(fs.existsSync(path.join(root,match[1])), name+' missing '+match[1]);
   }
   assert.match(html,/data\/trips\.js/);assert.match(html,/core\.js/);assert.match(html,/offline\.js/);
 }
 const sw=files('sw.js');const shell=sw.match(/const SHELL\s*=\s*\[([^\]]+)\]/)[1];for(const match of shell.matchAll(/['"]([^'"]+)['"]/g))assert.ok(fs.existsSync(path.join(root,match[1])),'PWA missing '+match[1]);
 assert.equal(JSON.parse(files('manifest.webmanifest')).scope,'./');
});

test('same origin, separate app paths cannot touch each other’s new trip data',()=>{
 const shared=memory();
 function modules(appPath){const sandbox={location:{href:'https://example.test/'+appPath+'/index.html'},localStorage:shared,URL,Intl,Date,crypto:global.crypto};sandbox.window=sandbox;
 const c=vm.createContext(sandbox);for(const file of ['data/trips.js','core.js','budget-model.js'])vm.runInContext(files(file),c);return {core:c.TravelCore,budget:c.TravelBudget};}
 const one=modules('old-test'),two=modules('new-travel');
 const config=sample('same-identifier','CNY','Asia/Shanghai');
 one.core.saveTrip(config);two.core.saveTrip(config);
 one.core.saveState(config.id,{tripId:config.id,placeStatuses:{'place-one':'done'}});
 assert.equal(two.core.getState(config.id).placeStatuses['place-one'],undefined);
 const a=one.budget.createLocalStore(shared,config),b=two.budget.createLocalStore(shared,config);
 a.append([{id:'one-scope-expense',type:'expense.add',at:10,date:'2027-01-03',category:'food',amountMinor:100,note:''}]);
 assert.equal(b.read().length,0);assert.equal(a.read().length,1);
});
