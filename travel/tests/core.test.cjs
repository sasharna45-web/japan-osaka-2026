'use strict';
const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const seed=require('../data/trips.js');
globalThis.TRAVEL_TRIPS=seed;
const api=require('../core.js');
let m;
beforeEach(()=>{
  m=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}});
});
const jp=()=>api.getTrip('sample-japan'),cn=()=>api.getTrip('sample-china');
test('synthetic seed validates, clones, and has two isolated profiles',()=>{
  assert.equal(api.getTrips().length,2);
  assert(seed.every(t=>api.validateTrip(t).ok));
  const a=jp();a.title='mutated';assert.notEqual(jp().title,a.title);
});
test('currency uses correct precision and rejects malformed codes',()=>{
  assert.equal(api.currencyDigits('JPY'),0);assert.equal(api.currencyDigits('CNY'),2);
  assert.equal(api.currencyDigits('XAF'),0);assert.equal(api.currencyDigits('KWD'),3);
  assert.match(api.formatMoney(8750,'CNY'),/87,50/);
  assert.throws(()=>api.formatMoney(12.5,'JPY'));assert.throws(()=>api.currencyDigits('????'));
});
test('today is based on trip timezone, not device timezone',()=>{
  const d='2030-01-05T15:15:00Z';assert.equal(api.today(jp(),d),'2030-01-06');assert.equal(api.today(cn(),d),'2030-01-05');
});
test('state, active trip and configured money are isolated',()=>{
  api.setActiveTripId('sample-china');assert.equal(api.getActiveTripId(),'sample-china');
  const a=api.getState('sample-japan');a.placeStatuses['jp-park-1']='done';a.placeStatuses['jp-food-1']='skipped';a.checklist.passport=true;
  api.saveState('sample-japan',a);
  assert.deepEqual(api.getState('sample-china').placeStatuses,{});
  assert.deepEqual(api.getState('sample-japan').completed,{'jp-park-1':true});
  assert.deepEqual(api.getState('sample-japan').skipped,{'jp-food-1':true});
  assert.equal(api.getState('sample-japan').checklist.passport,true);
  const local=cn();local.budgetMinor=12345;api.saveTrip(local);
  assert.equal(jp().budgetMinor,60000);
});
test('move occurrence preserving id preserves status; deletion removes stale status',()=>{
  const t=jp();let s=api.getState(t.id);s.placeStatuses['jp-park-1']='done';api.saveState(t.id,s);
  const p=t.days[0].places.splice(1,1)[0];t.days[1].places.push(p);api.saveTrip(t);
  assert.equal(api.getState(t.id).placeStatuses[p.id],'done');
  t.days[1].places.pop();api.saveTrip(t);assert.equal(api.getState(t.id).placeStatuses[p.id],undefined);
});
test('repeat and load warnings are advisory, transit/hotel excluded',()=>{
  const w=api.warnings(jp());assert(w.some(x=>x.type==='overload'));
  assert(w.some(x=>x.type==='repeat'&&x.placeId==='jp-park-2'));
  assert(!w.some(x=>x.placeId==='jp-hotel-2'));
  assert(api.warnings(cn()).some(x=>x.type==='travel'));
  const t=jp();t.days[1].places[1].allowRepeat=true;assert(!api.warnings(t).some(x=>x.type==='repeat'));
});
test('invalid trip schema never overwrites previously saved config',()=>{
  const t=jp();t.title='Changed';api.saveTrip(t);
  const bad=jp();bad.days[1].date='2030-02-31';assert.throws(()=>api.saveTrip(bad));
  bad.days[1].date=jp().days[1].date;bad.days[1].places[0].id=bad.days[0].places[0].id;
  assert.equal(api.validateTrip(bad).ok,false);assert.equal(jp().title,'Changed');
});
test('dangerous link, invalid theme, mismatched state, invalid time are rejected',()=>{
  const t=jp();t.days[0].places[0].link='javascript:alert(1)';assert(!api.validateTrip(t).ok);
  t.days[0].places[0].link='';t.theme.accent='url(evil)';assert(!api.validateTrip(t).ok);
  t.theme.accent='#abc';t.days[0].places[0].time='27:01';assert(!api.validateTrip(t).ok);
  assert.throws(()=>api.saveState('sample-japan',api.getState('sample-china')));
});
test('corrupted storage and unknown state versions do not get overwritten',()=>{
  m.set('travel:v2:trips','bad json');assert.throws(()=>api.saveTrip(jp()));assert.equal(m.get('travel:v2:trips'),'bad json');m.delete('travel:v2:trips');
  const k='travel:v2:state:sample-japan';m.set(k,'bad json');assert.throws(()=>api.saveState('sample-japan',{}));assert.equal(m.get(k),'bad json');
  m.set(k,JSON.stringify({schemaVersion:99,tripId:'sample-japan'}));assert.throws(()=>api.saveState('sample-japan',{}));assert.equal(JSON.parse(m.get(k)).schemaVersion,99);
});
test('quota error is visible and does not return a false success',()=>{
  const t=jp();globalThis.localStorage.setItem=()=>{throw new Error('QuotaExceeded');};assert.throws(()=>api.saveTrip(t),/Не удалось сохранить/);
});
test('new trip with zero budget, no days and day sort are valid',()=>{
  api.saveTrip({id:'empty-trip',title:'Новая поездка',country:'Не выбрано',currency:'EUR',timeZone:'Etc/UTC',budgetMinor:0,days:[]});
  assert.equal(api.getTrip('empty-trip').budgetMinor,0);
  const t=jp();t.days.reverse();const v=api.saveTrip(t);assert(v.days[0].date<v.days[1].date);
});

