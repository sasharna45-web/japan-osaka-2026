"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const B=require("../budget-model.js");
const days=[{date:"2027-01-01"},{date:"2027-01-02"},{date:"2027-01-03"}];
const china={id:"test-china",currency:"CNY",timeZone:"Asia/Shanghai",budgetMinor:10000,days};
const japan={id:"test-japan",currency:"JPY",timeZone:"Asia/Tokyo",budgetMinor:10000,days};
const now=new Date("2027-01-02T03:00:00Z");
const expense=(id,amountMinor,date="2027-01-02",note="")=>({id,type:"expense.add",at:1,category:"food",amountMinor,date,note});
const storage=()=>{
  const map=new Map();
  return {get length(){return map.size;},key:i=>Array.from(map.keys())[i]??null,getItem:k=>map.get(k)??null,
    setItem:(k,v)=>map.set(String(k),String(v)),removeItem:k=>map.delete(k)};
};
test("CNY minor: 100.00 minus 12.50 yields 87.50",()=>{
  assert.equal(B.currencyDigits("CNY"),2);
  assert.equal(B.parseMinor("12,50","CNY"),1250);
  assert.equal(B.summarize(china,[expense("c1",1250)],null,now).remaining,8750);
  assert.equal(B.minorInput(8750,"CNY"),"87.50");
  assert.throws(()=>B.parseMinor("12.503","CNY"),/знаков/);
});
test("JPY integer, no fractional money silently rounded",()=>{
  assert.equal(B.currencyDigits("JPY"),0);
  assert.equal(B.parseMinor("1999","JPY"),1999);
  assert.equal(B.summarize(japan,[expense("j1",1999)],null,now).remaining,8001);
  assert.throws(()=>B.parseMinor("12.5","JPY"),/целая сумма/);
});
test("reject nonfinite, zero and negative expenses; allow 0 reserve",()=>{
  for(const s of ["", "NaN", "Infinity", "-10", "0", "1e3","--5"])assert.throws(()=>B.parseMinor(s,"CNY"));
  assert.equal(B.parseMinor("0","USD",true),0);
});
test("trip boundary and time zone",()=>{
  assert.equal(B.today(china,new Date("2027-01-01T15:40:00Z")),"2027-01-01");
  assert.equal(B.today(japan,new Date("2027-01-01T15:40:00Z")),"2027-01-02");
  assert.equal(B.dayForInput(china,new Date("2027-02-01T00:00:00Z")),"2027-01-03");
  const s=B.summarize(china,[expense("c",100)],"2027-01-02",now);
  assert.equal(s.daysLeft,2);assert.equal(s.daySpent,100);assert.equal(s.avgLeft,4950);
});
test("offline independent clients merge both additions, idempotent and commutative",()=>{
  const a=B.createLocalStore(storage(),china),b=B.createLocalStore(storage(),china);
  a.append([expense("a",1250)]);b.append([expense("b",750)]);
  const ba=a.exportBackup(),bb=b.exportBackup();
  assert.equal(a.previewBackup(bb).newCount,1);
  a.mergeBackup(bb);b.mergeBackup(ba);
  assert.deepEqual(a.read(),b.read());
  assert.equal(B.summarize(china,a.read()).spent,2000);
  assert.equal(a.previewBackup(bb).newCount,0);
  assert.equal(a.mergeBackup(bb).length,2);
});
test("deletion tombstone arriving before addition stays deleted and does not erase unrelated expense",()=>{
  const e=expense("a",1250);
  const del={id:"x",type:"expense.delete",at:2,targetId:"a"};
  const a=B.createLocalStore(storage(),china);
  a.append([del]);a.append([e,expense("b",500)]);
  assert.equal(B.summarize(china,a.read()).spent,500);
  assert.equal(a.read().length,3);
  assert.equal(a.mergeBackup(B.exportBackup(china,[e])).length,3);
});
test("trip storage is independent and there is no bulk reset",()=>{
  const disk=storage(),a=B.createLocalStore(disk,china),b=B.createLocalStore(disk,japan),other=B.createLocalStore(storage(),china);
  a.append([expense("a",300)]);b.append([expense("a",900)]);other.mergeBackup(a.exportBackup());
  assert.equal(a.resetLocal,undefined);
  assert.equal(a.read().length,1);assert.equal(b.read().length,1);assert.equal(other.read().length,1);
});
test("separate browser tabs on same storage: no stale whole snapshot overwrites",()=>{
  const disk=storage(),a=B.createLocalStore(disk,china),b=B.createLocalStore(disk,china);
  assert.equal(a.read().length,0);assert.equal(b.read().length,0);
  a.append([expense("first",500)]);b.append([expense("second",800)]);
  assert.equal(a.read().length,2);assert.equal(B.summarize(china,b.read()).spent,1300);
});
test("backup preview gives exact amounts; export restores all operations including exchange, settings, deletion",()=>{
  const a=B.createLocalStore(storage(),china),b=B.createLocalStore(storage(),china);
  const ops=[expense("a",1250),expense("b",250),
    {id:"x",type:"exchange.add",at:2,date:"2027-01-02",fromCurrency:"USD",fromMinor:5000,receivedMinor:35000,reserveMinor:1000,note:"cash"},
    {id:"del",type:"expense.delete",at:3,targetId:"b"},{id:"limit",type:"dailyLimit.set",at:3,amountMinor:2500}];
  a.append(ops);
  const backup=JSON.stringify(a.exportBackup()),p=b.previewBackup(backup);
  assert.equal(p.tripId,china.id);assert.equal(p.version,1);assert.equal(p.newDeletes,1);assert.equal(p.afterSpent,1250);
  assert.equal(b.read().length,0);
  b.mergeBackup(backup);
  assert.deepEqual(a.read(),b.read());
  const s=B.summarize(china,b.read(),"2027-01-02",now);
  assert.equal(s.envelope,35000);assert.equal(s.remaining,33750);assert.equal(s.dailyTarget,2500);
  assert.deepEqual(s.reserves,[["USD",1000]]);assert.equal(B.exchangeRate(s.exchanges[0],"CNY"),7);
});
test("plan mode ignores exchanged envelope while preserving expenditure tracking",()=>{
  const ops=[expense("a",1250),{id:"x",type:"exchange.add",at:2,date:"2027-01-02",fromCurrency:"USD",fromMinor:5000,receivedMinor:35000,note:""},{id:"mode",type:"budgetMode.set",at:3,mode:"plan"}];
  const s=B.summarize(china,ops);
  assert.equal(s.envelope,10000);assert.equal(s.exchanged,35000);assert.equal(s.remaining,8750);
});
test("wrong id, currency, version or amount rejects without writes",()=>{
  const a=B.createLocalStore(storage(),china);
  a.append([expense("a",1250)]);
  const backup=a.exportBackup();
  for(const bad of [{...backup,tripId:japan.id},{...backup,currency:"JPY"},{...backup,version:99},{...backup,operations:[expense("bad",1.25)]}]){
    assert.throws(()=>a.previewBackup(bad));assert.throws(()=>a.mergeBackup(bad));
    assert.deepEqual(a.read(),backup.operations);
  }
});
test("ID conflict not resolved silently; operation delete before add allowed",()=>{
  const a=B.createLocalStore(storage(),china);
  a.append([expense("same",1250)]);
  assert.throws(()=>a.append([expense("same",300)]),/Конфликт ID/);
  assert.equal(B.summarize(china,a.read()).spent,1250);
});
test("notes remain literal text even from a crafted backup; UI renders via textContent",()=>{
  const unsafe="<img src=x onerror=alert(1)><script>foo</script>";
  const a=B.createLocalStore(storage(),china),b=B.createLocalStore(storage(),china);
  a.append([expense("note",10,"2027-01-02",unsafe)]);
  b.mergeBackup(a.exportBackup());
  assert.equal(b.read()[0].note,unsafe);
  const source=fs.readFileSync(path.join(__dirname,"../budget.js"),"utf8");
  assert.match(source,/textContent=String\(text\)/);
  assert.match(source,/el\("strong",null,e\.note\|\|cat\.label\)/);
  assert.doesNotMatch(source,/\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\(/);
});
test("local quota/storage failure does not mutate prior journal or report successful append",()=>{
  const disk=storage(),a=B.createLocalStore(disk,china);
  a.append([expense("first",100)]);
  disk.setItem=()=>{throw new Error("quota");};
  assert.throws(()=>a.append([expense("second",100)]),/quota/);
  assert.equal(a.read().length,1);
});
