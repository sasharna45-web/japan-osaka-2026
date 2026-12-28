/* TravelCore: reusable, local-only trip planner. */
(function(root,factory){
  if(typeof module==='object'&&module.exports) module.exports=factory(root);
  else root.TravelCore=factory(root);
})(typeof window==='object'?window:globalThis,function(root){
  'use strict';
  const scope=root.location?.href?encodeURIComponent(new URL('.',root.location.href).pathname)+':':'';
  const PREFIX='travel:v2:'+scope, TRIPS=PREFIX+'trips', ACTIVE=PREFIX+'active', STATE=PREFIX+'state:';
  const ID=/^[a-z0-9][a-z0-9-]{0,63}$/, own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const validId=x=>typeof x==='string'&&ID.test(x)&&!['constructor','prototype'].includes(x);
  const clone=x=>JSON.parse(JSON.stringify(x));
  const memory=new Map();
  const storage=()=>{
    if(root.localStorage) return root.localStorage;
    if(typeof window!=='object') return {getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
    throw new Error('Локальное хранилище недоступно.');
  };
  function read(k,fallback,strict=false){
    try{
      const raw=storage().getItem(k);
      return raw===null?fallback:JSON.parse(raw);
    }catch(e){if(strict)throw new Error('Сохранённые данные повреждены или недоступны; не перезаписываю их.');return fallback;}
  }
  function write(k,v){try{storage().setItem(k,JSON.stringify(v));}catch(e){throw new Error('Не удалось сохранить данные: проверьте доступ и объём локального хранилища.');}}
  const code=x=>typeof x==='string'?x.trim().toUpperCase():'';
  function currencyDigits(c){
    c=code(c);
    if(!/^[A-Z]{3}$/.test(c)||c==='XXX'||c==='XTS')throw new Error('Недопустимый код валюты.');
    if(typeof Intl.supportedValuesOf==='function'&&!Intl.supportedValuesOf('currency').includes(c)&&!['XAF','XOF','XPF'].includes(c))throw new Error('Неизвестная валюта: '+c);
    return new Intl.NumberFormat('ru-RU',{style:'currency',currency:c}).resolvedOptions().maximumFractionDigits;
  }
  function formatMoney(minor,c){const digits=currencyDigits(c);
    if(!Number.isSafeInteger(minor))throw new Error('Денежная сумма должна быть целым числом минимальных денежных единиц.');
    return new Intl.NumberFormat('ru-RU',{style:'currency',currency:code(c)}).format(minor/10**digits);
  }
  function validDate(x){
    if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
    const d=new Date(x+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===x;
  }
  function validZone(x){try{if(typeof x!=='string'||!x)return false;new Intl.DateTimeFormat('en',{timeZone:x});return true;}catch{return false;}}
  function validateTrip(input){
    const errors=[];
    if(!object(input))return{ok:false,errors:['Ожидался объект поездки.'],trip:null};
    const err=(p,m)=>errors.push(p+': '+m);
    function str(v,p,max=500,required=false){
      if(v==null||v===''){if(required)err(p,'обязательное поле');return '';}
      if(typeof v!=='string'){err(p,'ожидался текст');return '';}
      const t=v.trim();if((required&&!t)||t.length>max)err(p,'пустое или слишком длинное поле (макс. '+max+')');return t;
    }
    function id(v,p,seen){
      if(!validId(v)){err(p,'ожидался уникальный id из a-z, 0-9, дефисов (до 64)');return '';}
      if(seen&&seen.has(v))err(p,'повтор id: '+v);if(seen)seen.add(v);return v;
    }
    function num(v,p,max,required=false){
      if(v==null&&!required)return 0;
      if(!Number.isSafeInteger(v)||v<0||v>max){err(p,'нужно целое 0..'+max);return 0;}
      return v;
    }
    function bool(v,p){if(v==null)return false;if(typeof v!=='boolean')err(p,'ожидалось true/false');return v===true;}
    function url(v,p){const s=str(v,p,2000);if(!s)return '';try{const u=new URL(s);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();return u.href;}catch{err(p,'нужна безопасная HTTP(S)-ссылка');return '';}}
    function texts(obj,keys,p){return Object.fromEntries(keys.map(k=>[k,str(obj[k],p+'.'+k,5000)]));}
    const t={id:id(input.id,'id'),title:str(input.title,'title',180,true),
      subtitle:str(input.subtitle,'subtitle',300),country:str(input.country,'country',120,true),
      currency:code(input.currency),timeZone:str(input.timeZone,'timeZone',100,true),
      budgetMinor:num(input.budgetMinor,'budgetMinor',100000000000),
      softDailyMinor:num(input.softDailyMinor,'softDailyMinor',100000000000),
      ...texts(input,['hotel','taxi','planB','note'],'trip'),days:[],checklist:[]};
    try{currencyDigits(t.currency);}catch(e){err('currency',e.message);}
    if(!validZone(t.timeZone))err('timeZone','нужен корректный часовой пояс IANA');
    if(input.theme!=null){
      if(!object(input.theme))err('theme','ожидался объект');
      else{t.theme={}; for(const k of ['accent','accentSoft']){
        if(input.theme[k]==null||input.theme[k]==='')continue;
        if(typeof input.theme[k]!=='string'||!/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(input.theme[k]))err('theme.'+k,'нужен HEX-цвет #RGB или #RRGGBB');
        else t.theme[k]=input.theme[k];}}
    }
    const dayIds=new Set(),dateSet=new Set(),placeIds=new Set(),checkIds=new Set();
    if(!Array.isArray(input.days)||input.days.length>366)err('days','ожидался массив до 366 дней');
    else input.days.forEach((day,i)=>{
      const p='days['+i+']';if(!object(day)){err(p,'ожидался объект');return;}
      const d={id:id(day.id,p+'.id',dayIds),date:str(day.date,p+'.date',10,true),title:str(day.title,p+'.title',180),city:str(day.city,p+'.city',120),
        ...texts(day,['hotel','taxi','planB','note'],p),places:[]};
      if(!validDate(d.date))err(p+'.date','нужна существующая дата YYYY-MM-DD');
      if(dateSet.has(d.date))err(p+'.date','день с такой датой уже есть');dateSet.add(d.date);
      const places=day.places??[];
      if(!Array.isArray(places)||places.length>60)err(p+'.places','ожидался массив до 60 мест на день');
      else places.forEach((place,j)=>{
        const q=p+'.places['+j+']';if(!object(place)){err(q,'ожидался объект');return;}
        const r={id:id(place.id,q+'.id',placeIds),name:str(place.name,q+'.name',250,true),
          address:str(place.address,q+'.address',400),localName:str(place.localName,q+'.localName',250),localAddress:str(place.localAddress,q+'.localAddress',400),
          role:str(place.role,q+'.role',80)||'visit',minutes:num(place.minutes,q+'.minutes',1440),travelMinutes:num(place.travelMinutes,q+'.travelMinutes',1440),
          note:str(place.note,q+'.note',5000),optional:bool(place.optional,q+'.optional'),
          allowRepeat:bool(place.allowRepeat,q+'.allowRepeat'),time:str(place.time,q+'.time',5),fixed:bool(place.fixed,q+'.fixed'),
          booking:str(place.booking,q+'.booking',2000),link:url(place.link,q+'.link')};
        if(place.locationId!=null&&place.locationId!=='')r.locationId=id(place.locationId,q+'.locationId');
        if(r.time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time))err(q+'.time','нужно время HH:MM');
        if(r.fixed&&!r.time)err(q+'.time','нужно время для фиксированной записи');d.places.push(r);
      });
      t.days.push(d);
    });
    t.days.sort((a,b)=>a.date.localeCompare(b.date));
    const list=input.checklist??[];
    if(!Array.isArray(list)||list.length>200)err('checklist','ожидался массив до 200 пунктов');
    else list.forEach((item,i)=>{const p='checklist['+i+']';if(!object(item)){err(p,'ожидался объект');return;} t.checklist.push({id:id(item.id,p+'.id',checkIds),text:str(item.text,p+'.text',500,true)});});
    return {ok:errors.length===0,errors,trip:errors.length?null:t};
  }
  function getTrips(){
    const saved=read(TRIPS,[]), map=new Map();
    for(const item of [...(Array.isArray(root.TRAVEL_TRIPS)?root.TRAVEL_TRIPS:[]),...(Array.isArray(saved)?saved:[])]){
      const v=validateTrip(item);if(v.ok)map.set(v.trip.id,v.trip);
    }
    return [...map.values()];
  }
  const getTrip=id=>getTrips().find(t=>t.id===id)||null;
  function saveTrip(input){
    const v=validateTrip(input);if(!v.ok)throw new Error(v.errors.join('\n'));
    const existing=read(TRIPS,[],true);if(!Array.isArray(existing)||existing.some(x=>!validateTrip(x).ok))throw new Error('Список поездок повреждён; сохранение отменено.');
    write(TRIPS,[...existing.filter(t=>t.id!==v.trip.id),v.trip]);return clone(v.trip);
  }
  function getActiveTripId(){const v=read(ACTIVE,null);return getTrip(v)?v:getTrips()[0]?.id||null;}
  function setActiveTripId(id){if(!getTrip(id))throw new Error('Неизвестная поездка.');write(ACTIVE,id);return id;}
  function normalizeState(trip,raw){
    const completed={},skipped={},placeStatuses={},checklist={};
    const ids=trip.days.flatMap(d=>d.places.map(p=>p.id));
    raw=object(raw)&&(!raw.tripId||raw.tripId===trip.id)?raw:{};
    const canonical=object(raw.placeStatuses), statuses=canonical?raw.placeStatuses:{},done=object(raw.completed)?raw.completed:{},skip=object(raw.skipped)?raw.skipped:{};
    for(const id of ids){
      const value=canonical?(own(statuses,id)?statuses[id]:null):(own(skip,id)&&skip[id]===true?'skipped':own(done,id)&&done[id]===true?'done':null);
      if(value==='done'){Object.defineProperty(completed,id,{value:true,enumerable:true});Object.defineProperty(placeStatuses,id,{value:'done',enumerable:true});}
      else if(value==='skipped'){Object.defineProperty(skipped,id,{value:true,enumerable:true});Object.defineProperty(placeStatuses,id,{value:'skipped',enumerable:true});}
    }
    for(const item of trip.checklist)if(object(raw.checklist)&&own(raw.checklist,item.id)&&raw.checklist[item.id]===true)Object.defineProperty(checklist,item.id,{value:true,enumerable:true});
    return clone({schemaVersion:1,tripId:trip.id,completed,skipped,placeStatuses,checklist});
  }
  function getState(id){const t=getTrip(id);if(!t)throw new Error('Неизвестная поездка.');return normalizeState(t,read(STATE+id,null));}
  function saveState(id,state){
    const t=getTrip(id);if(!t||!object(state)||state.tripId&&state.tripId!==id||state.schemaVersion!=null&&state.schemaVersion!==1)throw new Error('Состояние не относится к этой поездке или неизвестной версии.');
    const previous=read(STATE+id,null,true);
    if(previous!==null&&(!object(previous)||previous.tripId&&previous.tripId!==id||previous.schemaVersion!=null&&previous.schemaVersion!==1))throw new Error('Состояние сохранено в другой версии; не перезаписываю его.');
    const v=normalizeState(t,state);write(STATE+id,v);return v;
  }
  function today(trip,date=new Date()){
    const d=date instanceof Date?date:new Date(date);if(!validZone(trip.timeZone)||Number.isNaN(+d))throw new Error('Недопустимые дата/часовой пояс.');
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:trip.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
    const val=k=>parts.find(p=>p.type===k).value;return val('year')+'-'+val('month')+'-'+val('day');
  }
  const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[\p{P}\p{S}\s]+/gu,' ').trim();
  const transit=p=>/^(transit|transport|transfer|train|flight|airport|station|переезд|транспорт|пересадка|аэропорт|вокзал)$/.test(norm(p.role));
  const repeatedOk=p=>p.allowRepeat||transit(p)||/^(hotel|accommodation|lodging|отель|гостиница)$/.test(norm(p.role));
  function warnings(input){
    const v=validateTrip(input);if(!v.ok)return[];const t=v.trip, out=[], seen=new Map();
    const add=(type,d,p,message)=>out.push({type,dayId:d.id,...(p?{placeId:p.id}:{}),message});
    let prior=null;
    for(const d of t.days){
      let mandatory=0,total=0;
      if(prior&&norm(prior.city)&&norm(d.city)&&norm(prior.city)!==norm(d.city)&&!d.places.some(p=>!p.optional&&(transit(p)||(p.travelMinutes||0)>=60))){
        add('travel',d,null,'Смена города: запланируйте время на дорогу, багаж и заселение.');
      }
      prior=d;
      for(const p of d.places){
        const mins=p.minutes+p.travelMinutes;total+=mins;if(!p.optional)mandatory+=mins;
        if(repeatedOk(p))continue;
        const name=norm(p.localName||p.name), addr=norm(p.localAddress||p.address);
        const key=p.locationId?'id:'+p.locationId:addr?'address:'+name+'|'+addr:'name:'+name+'|'+norm(d.city);
        if(seen.has(key)){const first=seen.get(key);add('repeat',d,p,'Возможный повтор «'+p.name+'» (уже есть '+first.date+').');}else seen.set(key,d);
      }
      if(mandatory>540)add('overload',d,null,'Обязательные пункты занимают '+Math.round(mandatory/6)/10+' ч без дополнительных пауз.');
      else if(total>540)add('overload',d,null,'Со всеми необязательными пунктами день займёт '+Math.round(total/6)/10+' ч; оставьте запас.');
    }
    return out;
  }
  return {validateTrip,getTrips,getTrip,saveTrip,getActiveTripId,setActiveTripId,getState,saveState,today,warnings,formatMoney,currencyDigits};
});
