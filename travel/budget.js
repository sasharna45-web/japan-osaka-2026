(function(){
  "use strict";
  const core=window.TravelCore, model=window.TravelBudget;
  const $=id=>document.getElementById(id);
  const el=(tag,cls,text)=>{ const n=document.createElement(tag); if(cls)n.className=cls; if(text!=null)n.textContent=String(text); return n; };
  const button=(cls,text,handler)=>{const b=el("button",cls,text);b.type="button";b.addEventListener("click",handler);return b;};
  let trip,store,selectedDay,category="food",journal=[],pendingBackup=null;
  const money=n=>n===null?"—":model.formatMoney(n,trip.currency);
  const dayLabel=d=>d?new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(d+"T00:00:00Z")):"—";
  const message=(id,text,bad=false)=>{const p=$(id);p.hidden=!text;p.textContent=text||"";p.classList.toggle("budget-error",bad);};
  const text=(id,value)=>{$(id).textContent=String(value);};
  const errorText=e=>String(e?.message||"Не удалось сохранить данные.");
  function guard(id,action) {
    try { action(); } catch(e) { message(id,errorText(e),true); }
  }
  function onlyText(parent,cl,value) { const node=el("span",cl,value);parent.append(node);return node; }

  function buildCategories(){
    $("category-buttons").replaceChildren(...model.CATEGORIES.map(c=>{
      const b=button("b-cat",c.emoji+" "+c.label,()=>{category=c.id;buildCategories();});
      b.setAttribute("aria-pressed",String(category===c.id));return b;
    }));
  }
  function dayOptions(){
    return [...new Set([...model.dates(trip),...journal.filter(o=>o.type==="expense.add"||o.type==="exchange.add").map(o=>o.date),selectedDay])].sort();
  }
  function buildDayOptions(){
    const available=dayOptions();
    $("expense-date").replaceChildren(...available.map(d=>{
      const opt=el("option",null,dayLabel(d)+" · "+d);opt.value=d;return opt;
    }));
    $("expense-date").value=selectedDay;
  }
  function cancelPreview(){
    pendingBackup=null;$("backup-preview").hidden=true;$("backup-file").value="";
  }
  function loadTrip(id){
    const found=core.getTrip(id);
    if(!found) throw new Error("Сначала создай поездку на главной странице.");
    trip=found;store=model.createLocalStore(window.localStorage,trip);journal=store.read();
    selectedDay=model.dayForInput(trip);
    cancelPreview();category="food";buildCategories();buildDayOptions();
    $("expense-amount").value="";$("expense-note").value="";
    $("exchange-from").value="";$("exchange-to").value="";$("exchange-reserve").value="";$("exchange-note").value="";
    $("exchange-currency").value=trip.currency==="USD"?"EUR":"USD";
    ["entry-message","budget-day-message","settings-message","backup-message","budget-error"].forEach(x=>message(x,""));
    $("budget-content").hidden=false;
    text("budget-hero-trip",trip.title+" · трекер");
    render(true);updateRate();
  }
  function changeDay(date){
    selectedDay=date;buildDayOptions();render(false);
  }
  function record(operations) {
    journal=store.append(operations);
    render(false);
  }
  function drawRows(container,rows,empty){
    container.replaceChildren(...(rows.length?rows:[el("p","b-muted",empty)]));
  }
  function expenseRow(e){
    const cat=model.CATEGORIES.find(c=>c.id===e.category);
    const row=el("div","b-list-row"),copy=el("div","b-row-copy");
    // All imported and manually entered notes remain literal text, never HTML.
    copy.append(el("strong",null,e.note||cat.label),el("small",null,cat.emoji+" "+cat.label));
    const amount=el("b","b-row-amount",money(e.amountMinor));
    const remove=button("b-small","Удалить",()=>guard("budget-day-message",()=>{
      if(!window.confirm("Удалить этот расход? При обмене файлами удаление передаётся вместе с остальными операциями."))return;
      record([model.op("expense.delete",{targetId:e.id})]);message("budget-day-message","Расход удалён.");
    }));
    remove.setAttribute("aria-label","Удалить расход "+(e.note||cat.label));
    row.append(copy,amount,remove);return row;
  }
  function exchangeRow(x){
    const row=el("div","b-list-row"),copy=el("div","b-row-copy");
    const rate=model.exchangeRate(x,trip.currency);
    copy.append(el("strong",null,model.formatMoney(x.fromMinor,x.fromCurrency)+" → "+money(x.receivedMinor)),
      el("small",null,dayLabel(x.date)+" · курс "+new Intl.NumberFormat("ru-RU",{maximumSignificantDigits:6}).format(rate)+" "+trip.currency+"/"+x.fromCurrency));
    if(x.note)copy.append(el("small",null,x.note));
    row.append(copy,button("b-small","Удалить",()=>guard("settings-message",()=>{
      if(!window.confirm("Удалить этот обмен из расчётов?"))return;
      record([model.op("exchange.delete",{targetId:x.id})]);message("settings-message","Обмен удалён.");
    })));return row;
  }
  function render(syncInputs){
    const s=model.summarize(trip,journal,selectedDay);
    text("budget-currency",trip.currency);text("entry-unit",trip.currency);
    text("budget-year",selectedDay.slice(0,4));
    text("remaining",money(s.remaining));$("remaining").classList.toggle("is-negative",s.remaining<0);
    text("envelope-caption",(s.mode==="auto"&&s.exchanges.length?"Лимит по факту обмена: ":"Лимит по плану: ")+money(s.envelope));
    text("planned",money(s.planned));text("total-spent",money(s.spent));
    $("budget-progress").value=s.envelope>0?Math.min(100,s.spent/s.envelope*100):(s.spent?100:0);
    $("budget-progress").classList.toggle("is-danger",s.remaining<=0&&s.spent>0);
    $("budget-progress").classList.toggle("is-warn",s.remaining>0&&s.envelope>0&&s.spent/s.envelope>=.8);
    text("day-avg",money(s.avgLeft));
    text("days-left",s.daysLeft?"Осталось дней: "+s.daysLeft:"На оставшиеся дни лимит не рассчитан");
    text("day-spent",money(s.daySpent));text("daily-target",money(s.dailyTarget));
    $("day-spent").parentNode.classList.toggle("is-over",s.dailyTarget!==null&&s.daySpent>s.dailyTarget);
    $("budget-prefill").disabled=!s.dailyTarget;
    const navDays=dayOptions();
    $("budget-prev-day").disabled=navDays.indexOf(selectedDay)<=0;
    $("budget-next-day").disabled=navDays.indexOf(selectedDay)>=navDays.length-1;
    if(s.dailyTarget===null)text("pace-note","Плановый или дневной лимит пока не задан.");
    else if(s.daySpent>s.dailyTarget)text("pace-note","Выше дневной цели на "+money(s.daySpent-s.dailyTarget)+".");
    else text("pace-note","До дневной цели осталось "+money(s.dailyTarget-s.daySpent)+".");
    text("ledger-date",dayLabel(selectedDay));
    drawRows($("expense-list"),s.expenses.filter(e=>e.date===selectedDay).slice().reverse().map(expenseRow),"В этот день расходов ещё нет.");
    $("category-totals").replaceChildren(...model.CATEGORIES.map(c=>{
      const wrap=el("div","b-category-line"),line=el("div");
      onlyText(line,"",c.emoji+" "+c.label);line.append(el("b",null,money(s.byCategory[c.id])));
      const progress=el("progress");progress.max=100;progress.value=s.spent?s.byCategory[c.id]/s.spent*100:0;
      progress.setAttribute("aria-label","Доля расходов: "+c.label);
      wrap.append(line,progress);return wrap;
    }));
    const allDays=[...new Set([...model.dates(trip),...Object.keys(s.byDay),selectedDay])].sort();
    $("day-list").replaceChildren(...allDays.map(d=>{
      const b=button("b-day","",()=>{changeDay(d);$("today").open=true;$("today").scrollIntoView({block:"start"});});
      b.setAttribute("aria-current",String(d===selectedDay));b.append(el("span",null,dayLabel(d)),el("b",null,money(s.byDay[d]||0)));return b;
    }));
    text("exchanged",money(s.exchanged));
    text("reserve",s.reserves.length?s.reserves.map(([c,n])=>model.formatMoney(n,c)).join(" · "):"Не указан");
    drawRows($("exchange-list"),s.exchanges.slice().reverse().map(exchangeRow),"Обмен ещё не добавлен.");
    if(syncInputs){
      $("budget-mode").value=s.mode;
      $("budget-soft").value=s.dailyLimit===null?"":model.minorInput(s.dailyLimit,trip.currency);
    }
  }
  function getExchangeFields(){
    const fromCurrency=$("exchange-currency").value.trim().toUpperCase();
    const fromMinor=model.parseMinor($("exchange-from").value,fromCurrency);
    const receivedMinor=model.parseMinor($("exchange-to").value,trip.currency);
    const reserveRaw=$("exchange-reserve").value.trim();
    const reserveMinor=reserveRaw?model.parseMinor(reserveRaw,fromCurrency,true):null;
    if(fromCurrency===trip.currency)throw new Error("Укажи валюту, отличную от валюты поездки.");
    return {date:selectedDay,fromCurrency,fromMinor,receivedMinor,reserveMinor,note:$("exchange-note").value};
  }
  function updateRate(){
    try{
      const x=getExchangeFields();
      text("rate-hint","1 "+x.fromCurrency+" = "+new Intl.NumberFormat("ru-RU",{maximumSignificantDigits:6}).format(model.exchangeRate(x,trip.currency))+" "+trip.currency);
    }catch{ text("rate-hint","Курс по введённым суммам появится здесь."); }
  }
  function readFile(file){
    if(file.size>8000000)throw new Error("Файл слишком большой.");
    return file.text();
  }
  function doExport(){
    const snapshot=JSON.stringify(store.exportBackup(),null,2),url=URL.createObjectURL(new Blob([snapshot],{type:"application/json"}));
    const link=el("a");link.href=url;link.download="travel-budget-"+trip.id+".json";document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
    message("backup-message","JSON сформирован. Он содержит только журнал этой поездки. Файл может включать личные записи; не публикуй его.");
  }
  const THEME_KEY="tabi.ui.theme";
  function applyTheme(){
    let theme;
    try{theme=localStorage.getItem(THEME_KEY);}catch{}
    const dark=theme!=="light";
    document.documentElement.classList.toggle("dark-theme",dark);
    $("budget-theme").setAttribute("aria-pressed",String(dark));
    $("budget-theme").textContent=dark?"☀":"☾";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content",dark?"#000000":"#f3efe7");
  }
  applyTheme();
  $("budget-theme").addEventListener("click",()=>{
    const dark=!document.documentElement.classList.contains("dark-theme");
    try{localStorage.setItem(THEME_KEY,dark?"dark":"light");}catch{message("budget-error","Не удалось сохранить тему.",true);return;}
    applyTheme();
  });
  window.addEventListener("travel:pwa",e=>{
    if(e.detail?.status==="ready")text("sync-status","Локальный журнал · офлайн-копия готова");
    else if(e.detail?.status==="preparing")text("sync-status","Локальный журнал · готовим офлайн-копию");
    else text("sync-status","Локальный журнал · "+(e.detail?.status==="refresh"?"доступно обновление":"без онлайн-синхронизации"));
  });
  function init(){
    if(!core||!model){message("budget-error","Модуль не загрузился. Перезагрузи страницу.",true);return;}
    const tripSelect=$("budget-trip");
    try{
      const trips=core.getTrips(),active=core.getActiveTripId();
      if(!trips.length)throw new Error("Сначала создай поездку на главной странице.");
      tripSelect.replaceChildren(...trips.map(t=>{const o=el("option",null,t.title);o.value=t.id;return o;}));
      const requested=new URLSearchParams(location.search).get("trip");
      const chosen=requested&&core.getTrip(requested)?requested:active||trips[0].id;
      if(requested&&core.getTrip(requested))core.setActiveTripId(requested);
      tripSelect.value=chosen;loadTrip(chosen);
    }catch(e){message("budget-error",errorText(e),true);return;}
    tripSelect.addEventListener("change",()=>guard("budget-error",()=>{
      const next=tripSelect.value;
      $("budget-content").hidden=true;
      core.setActiveTripId(next);loadTrip(next);
    }));
    for(const a of document.querySelectorAll("a[data-open-section]"))a.addEventListener("click",()=>{
      const id=a.getAttribute("href")?.slice(1);
      const section=id?$(id):null;if(section)section.open=true;
    });
    if(location.hash){const target=$(location.hash.slice(1));if(target?.tagName==="DETAILS")target.open=true;}
    $("expense-date").addEventListener("change",()=>changeDay($("expense-date").value));
    $("budget-prev-day").addEventListener("click",()=>{const all=dayOptions(),i=all.indexOf(selectedDay);if(i>0)changeDay(all[i-1]);});
    $("budget-next-day").addEventListener("click",()=>{const all=dayOptions(),i=all.indexOf(selectedDay);if(i<all.length-1)changeDay(all[i+1]);});
    $("budget-today").addEventListener("click",()=>changeDay(model.dayForInput(trip)));
    $("budget-prefill").addEventListener("click",()=>{const limit=model.summarize(trip,journal,selectedDay).dailyTarget;if(limit){$("expense-amount").value=model.minorInput(limit,trip.currency);$("expense-amount").focus();}});
    $("expense-form").addEventListener("submit",e=>{e.preventDefault();guard("entry-message",()=>{
      const amountMinor=model.parseMinor($("expense-amount").value,trip.currency);
      record([model.op("expense.add",{date:selectedDay,category,amountMinor,note:$("expense-note").value})]);
      $("expense-amount").value="";$("expense-note").value="";
      message("entry-message","Расход сохранён на этом устройстве.");$("expense-amount").focus();
    });});
    ["exchange-currency","exchange-from","exchange-to","exchange-reserve"].forEach(id=>$(id).addEventListener("input",updateRate));
    $("exchange-form").addEventListener("submit",e=>{e.preventDefault();guard("settings-message",()=>{
      record([model.op("exchange.add",getExchangeFields())]);["exchange-from","exchange-to","exchange-reserve","exchange-note"].forEach(id=>$(id).value="");updateRate();
      message("settings-message","Обмен сохранён. Лимит пересчитан в выбранном режиме.");
    });});
    $("limits-form").addEventListener("submit",e=>{e.preventDefault();guard("settings-message",()=>{
      const amountMinor=$("budget-soft").value.trim()?model.parseMinor($("budget-soft").value,trip.currency):null;
      record([model.op("budgetMode.set",{mode:$("budget-mode").value}),model.op("dailyLimit.set",{amountMinor})]);render(true);
      message("settings-message","Лимиты сохранены.");
    });});
    $("backup-download").addEventListener("click",()=>guard("backup-message",doExport));
    $("backup-file").addEventListener("change",async()=>{
      const file=$("backup-file").files[0];
      pendingBackup=null;$("backup-preview").hidden=true;
      const activeTrip=trip.id,activeStore=store;
      if(!file)return;
      try{
        const raw=await readFile(file);
        if(trip.id!==activeTrip||store!==activeStore||$("backup-file").files[0]!==file)return;
        const p=store.previewBackup(raw);
        pendingBackup={raw,tripId:activeTrip};
        text("preview-text","Версия "+p.version+" · "+p.tripId+" · "+p.currency+"\nНовых операций: "+p.newCount+" (расходов: "+p.newExpenses+", удалений: "+p.newDeletes+"). Повторов: "+p.duplicateCount+".\nРасходы после объединения: "+money(p.beforeSpent)+" → "+money(p.afterSpent)+".");
        $("backup-preview").hidden=false;
        message("backup-message","Просмотр: файл пока не импортирован.");
      }catch(e){message("backup-message",errorText(e),true);}
    });
    $("backup-cancel").addEventListener("click",()=>{cancelPreview();message("backup-message","Импорт отменён.");});
    $("backup-confirm").addEventListener("click",()=>guard("backup-message",()=>{
      if(!pendingBackup||pendingBackup.tripId!==trip.id)throw new Error("Сначала выбери файл этой поездки.");
      journal=store.mergeBackup(pendingBackup.raw);
      cancelPreview();buildDayOptions();render(true);
      message("backup-message","Журналы объединены. Уже известные операции не дублируются.");
    }));
    window.addEventListener("storage",e=>{
      if(e.key===THEME_KEY||e.key===null)applyTheme();
      if(!store||!(e.key===null||e.key.startsWith(store.prefix)))return;
      guard("budget-error",()=>{journal=store.read();buildDayOptions();render(false);});
    });
  }
  init();
})();
