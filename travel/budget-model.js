/* Travel budget: immutable operation journal; no network or private legacy data. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TravelBudget = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = 1;
  const MAX_OPS = 10000;
  const MAX_MINOR = 100000000000;
  const MAX_NOTE = 500;
  const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
  const CATEGORIES = Object.freeze([
    Object.freeze({id:"food", label:"Еда", emoji:"🍜"}),
    Object.freeze({id:"transport", label:"Транспорт", emoji:"🚇"}),
    Object.freeze({id:"sights", label:"Билеты и досуг", emoji:"🎟️"}),
    Object.freeze({id:"shopping", label:"Покупки", emoji:"🛍️"}),
    Object.freeze({id:"lodging", label:"Жильё", emoji:"🏨"}),
    Object.freeze({id:"other", label:"Другое", emoji:"•"})
  ]);
  const allowedCats = new Set(CATEGORIES.map(c => c.id));
  const fail = msg => { throw new Error(msg); };

  function currencyDigits(currency) {
    if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) fail("Нужен трёхбуквенный код валюты (ISO).");
    if (typeof Intl.supportedValuesOf === "function" && !Intl.supportedValuesOf("currency").includes(currency) && !["XAF","XOF","XPF"].includes(currency))
      fail("Неизвестный код валюты.");
    return new Intl.NumberFormat("ru-RU", {style:"currency", currency}).resolvedOptions().maximumFractionDigits;
  }

  function parseMinor(value, currency, allowZero = false) {
    const digits = currencyDigits(currency);
    const raw = String(value).trim().replace(/[\s\u00a0\u202f]/g,"").replace(",",".");
    if (!/^\d+(?:\.\d+)?$/.test(raw)) fail("Введите сумму цифрами, без знака валюты.");
    const [whole, fraction = ""] = raw.split(".");
    if (fraction.length > digits) fail(digits ? "Не более " + digits + " знаков после запятой." : "В этой валюте нужна целая сумма.");
    const amount = BigInt(whole) * (10n ** BigInt(digits)) + BigInt(fraction.padEnd(digits,"0") || "0");
    if (amount > BigInt(MAX_MINOR) || (!allowZero && amount === 0n)) fail("Введите допустимую положительную сумму.");
    return Number(amount);
  }

  function minorInput(minor, currency) {
    const digits = currencyDigits(currency);
    const n = Math.abs(minor);
    const scale = 10 ** digits;
    const sign = minor < 0 ? "-" : "";
    return sign + Math.floor(n / scale) + (digits ? "." + String(n % scale).padStart(digits,"0") : "");
  }

  function formatMoney(minor, currency) {
    const digits = currencyDigits(currency);
    return new Intl.NumberFormat("ru-RU", {style:"currency", currency, minimumFractionDigits:digits, maximumFractionDigits:digits}).format(minor / 10 ** digits);
  }

  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const ms = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === value;
  }

  function dates(trip) {
    if (!Array.isArray(trip.days)) return [];
    return [...new Set(trip.days.map(d => typeof d === "string" ? d : d && (d.date || d.iso)).filter(validDate))].sort();
  }

  function today(trip, now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {timeZone: trip.timeZone, year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
    const get = type => parts.find(x=>x.type===type)?.value;
    return get("year")+"-"+get("month")+"-"+get("day");
  }

  function dayForInput(trip, now = new Date()) {
    const all = dates(trip), iso = today(trip, now);
    if (!all.length || all.includes(iso)) return iso;
    return all.find(d=>d>=iso) || all[all.length-1];
  }

  function validateTrip(trip) {
    if (!trip || !ID_RE.test(trip.id || "")) fail("Нет корректного ID поездки.");
    currencyDigits(trip.currency);
    if (!Number.isSafeInteger(trip.budgetMinor) || trip.budgetMinor < 0 || trip.budgetMinor > MAX_MINOR) fail("Некорректный плановый бюджет.");
    today(trip);
    return trip;
  }

  function checkedDate(value) {
    if (!validDate(value)) fail("Некорректная дата операции.");
    // Preserve historical operations even if the itinerary dates later change.
    return value;
  }

  function checkedMinor(value, allowZero = false) {
    if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1) || value > MAX_MINOR) fail("Некорректная сумма операции.");
    return value;
  }

  function checkedId(id) {
    if (typeof id !== "string" || !ID_RE.test(id)) fail("Некорректный ID операции.");
    return id;
  }

  function checkedNote(value) {
    if (value === undefined) return "";
    if (typeof value !== "string" || value.length > MAX_NOTE) fail("Заметка слишком длинная или некорректна.");
    // Render this only as text. Never interpret expense/backup notes as markup.
    return value.trim();
  }

  function validateOp(op, trip) {
    if (!op || typeof op !== "object" || Array.isArray(op)) fail("Некорректная операция.");
    if (!Number.isSafeInteger(op.at) || op.at < 0 || op.at > 8640000000000000) fail("Некорректное время операции.");
    const base = {id:checkedId(op.id), type:op.type, at:op.at};
    switch (op.type) {
      case "expense.add":
        if (!allowedCats.has(op.category)) fail("Неизвестная категория расхода.");
        return {...base, date:checkedDate(op.date), category:op.category, amountMinor:checkedMinor(op.amountMinor), note:checkedNote(op.note)};
      case "expense.delete":
      case "exchange.delete":
        if (op.targetId === op.id) fail("Операция не может удалить саму себя.");
        return {...base, targetId:checkedId(op.targetId)};
      case "exchange.add": {
        currencyDigits(op.fromCurrency);
        if (op.fromCurrency === trip.currency) fail("Валюты обмена должны различаться.");
        return {...base, date:checkedDate(op.date), fromCurrency:op.fromCurrency,
          fromMinor:checkedMinor(op.fromMinor), receivedMinor:checkedMinor(op.receivedMinor),
          reserveMinor:op.reserveMinor == null ? null : checkedMinor(op.reserveMinor,true), note:checkedNote(op.note)};
      }
      case "dailyLimit.set":
        return {...base, amountMinor:op.amountMinor === null ? null : checkedMinor(op.amountMinor)};
      case "budgetMode.set":
        if (!["auto","plan"].includes(op.mode)) fail("Неизвестный режим бюджета.");
        return {...base, mode:op.mode};
      default:
        fail("Неизвестный тип операции.");
    }
  }

  function compare(a,b) { return a.at === b.at ? (a.id === b.id ? 0 : a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1; }

  function mergeOps(trip, first, second = []) {
    validateTrip(trip);
    if (![first,second].every(Array.isArray) || first.length > MAX_OPS || second.length > MAX_OPS) fail("Некорректный или слишком большой журнал.");
    const map = new Map();
    for (const raw of [...first,...second]) {
      const op = validateOp(raw,trip), prev = map.get(op.id);
      if (prev && JSON.stringify(prev) !== JSON.stringify(op)) fail("Конфликт ID: разные операции с одним ключом. Импорт остановлен.");
      if (!prev) map.set(op.id,op);
    }
    if (map.size > MAX_OPS) fail("Журнал слишком большой.");
    return [...map.values()].sort(compare);
  }

  function randomId() {
    if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
    if (typeof globalThis.crypto?.getRandomValues !== "function") fail("Браузер не поддерживает безопасное создание ID.");
    return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,"0")).join("");
  }

  function op(type, fields = {}) {
    return { ...fields, type, id:randomId(), at:Date.now() };
  }

  function summarize(trip, raw, selectedDay, now = new Date()) {
    const journal = mergeOps(trip,raw);
    const removedExpenses = new Set(journal.filter(o=>o.type==="expense.delete").map(o=>o.targetId));
    const removedExchanges = new Set(journal.filter(o=>o.type==="exchange.delete").map(o=>o.targetId));
    const expenses = journal.filter(o=>o.type==="expense.add"&&!removedExpenses.has(o.id));
    const exchanges = journal.filter(o=>o.type==="exchange.add"&&!removedExchanges.has(o.id));
    const sum = (arr,key) => arr.reduce((s,o)=>s+o[key],0);
    const spent = sum(expenses,"amountMinor"), exchanged = sum(exchanges,"receivedMinor");
    const mode = journal.filter(o=>o.type==="budgetMode.set").at(-1)?.mode || "auto";
    const planned = trip.budgetMinor;
    const envelope = mode === "auto" && exchanges.length ? exchanged : planned;
    const day = selectedDay || dayForInput(trip,now), iso = today(trip,now), all = dates(trip);
    const byDay = Object.create(null);
    const byCategory = Object.fromEntries(CATEGORIES.map(c=>[c.id,0]));
    for (const e of expenses) {
      byDay[e.date]=(byDay[e.date]||0)+e.amountMinor;
      byCategory[e.category]+=e.amountMinor;
    }
    const daysLeft=all.filter(d=>d>=iso).length;
    const elapsed=all.filter(d=>d<=iso).length;
    const dailyEdit = journal.filter(o=>o.type==="dailyLimit.set").at(-1);
    const dailyLimit = dailyEdit ? dailyEdit.amountMinor : (Number.isSafeInteger(trip.softDailyMinor) && trip.softDailyMinor>0 ? trip.softDailyMinor : null);
    const dailyTarget = dailyLimit ?? (all.length && envelope > 0 ? Math.floor(envelope/all.length) : null);
    const reserves = new Map();
    for (const x of exchanges) if (x.reserveMinor !== null) reserves.set(x.fromCurrency,x.reserveMinor);
    return {journal,expenses,exchanges,planned,exchanged,envelope,mode,spent,remaining:envelope-spent,
      day,daySpent:byDay[day]||0,byDay,byCategory,daysLeft,elapsed,today:iso,dailyLimit,dailyTarget,
      avgLeft:daysLeft ? Math.floor((envelope-spent)/daysLeft) : null,reserves:[...reserves.entries()]};
  }

  function exchangeRate(exchange,currency) {
    return exchange.receivedMinor / 10**currencyDigits(currency) / (exchange.fromMinor / 10**currencyDigits(exchange.fromCurrency));
  }

  function exportBackup(trip, operations) {
    return {schema:"travel-budget",version:VERSION,tripId:validateTrip(trip).id,currency:trip.currency,
      createdAt:new Date().toISOString(),operations:mergeOps(trip,operations)};
  }

  function parseBackup(input,trip) {
    validateTrip(trip);
    if (typeof input === "string" && input.length > 8000000) fail("Файл слишком большой.");
    let backup;
    try { backup = typeof input === "string" ? JSON.parse(input) : input; } catch { fail("Не удалось прочитать JSON."); }
    if (!backup || backup.schema !== "travel-budget" || backup.version !== VERSION) fail("Неподдерживаемый тип или версия файла. Старые экспорты не импортируются автоматически.");
    if (backup.tripId !== trip.id) fail("Файл принадлежит другой поездке: импорт остановлен.");
    if (backup.currency !== trip.currency) fail("Валюта файла не совпадает с валютой поездки.");
    if (!Array.isArray(backup.operations)) fail("В файле нет журнала операций.");
    return exportBackup(trip, backup.operations);
  }

  function previewBackup(input,trip,current = []) {
    const backup = parseBackup(input,trip);
    const local = mergeOps(trip,current);
    const seen=new Set(local.map(o=>o.id));
    const merged = mergeOps(trip,local,backup.operations);
    const newlyAdded=backup.operations.filter(o=>!seen.has(o.id));
    return {version:VERSION,tripId:trip.id,currency:trip.currency,total:backup.operations.length,
      newCount:newlyAdded.length,duplicateCount:backup.operations.length-newlyAdded.length,
      newExpenses:newlyAdded.filter(o=>o.type==="expense.add").length,
      newDeletes:newlyAdded.filter(o=>o.type.endsWith(".delete")).length,
      beforeSpent:summarize(trip,local).spent,afterSpent:summarize(trip,merged).spent,
      newOps:newlyAdded,merged};
  }

  function createLocalStore(storage,trip) {
    validateTrip(trip);
    const scope=globalThis.location?.href?encodeURIComponent(new URL(".",globalThis.location.href).pathname)+":" : "";
    const prefix="travel:v2:"+scope+"budget:"+encodeURIComponent(trip.id)+":";
    // Each batch is immutable and written with a single setItem. Independent
    // tabs/devices cannot lose a transaction by replacing today's snapshot.
    function keys() {
      const result=[];
      for(let i=0;i<storage.length;i++){
        const key=storage.key(i);
        if(typeof key==="string"&&key.startsWith(prefix)) result.push(key);
      }
      return result;
    }
    function read() {
      let operations=[];
      for(const key of keys()){
        let batch;
        const value=storage.getItem(key);
        if(value===null) continue;
        try { batch=JSON.parse(value); } catch { fail("Повреждён локальный журнал. Ничего не перезаписано."); }
        if (batch?.schema !== "travel-budget-batch" || batch.version !== VERSION || batch.tripId !== trip.id || batch.currency !== trip.currency || !Array.isArray(batch.operations))
          fail("Неизвестный формат или валюта локального журнала. Ничего не перезаписано.");
        operations.push(...batch.operations);
        if(operations.length>MAX_OPS*2) operations=mergeOps(trip,operations.slice(0,MAX_OPS),operations.slice(MAX_OPS));
      }
      // Deduplicate repeated but identical records even across adjacent concurrent batches.
      if(operations.length>MAX_OPS) return mergeOps(trip,operations.slice(0,MAX_OPS),operations.slice(MAX_OPS));
      return mergeOps(trip,operations);
    }
    function append(incoming) {
      const current=read(), merged=mergeOps(trip,current,incoming);
      const known=new Set(current.map(o=>o.id));
      const fresh=merged.filter(o=>!known.has(o.id));
      if(fresh.length){
        // No success message unless the write itself succeeds.
        storage.setItem(prefix+randomId(),JSON.stringify({schema:"travel-budget-batch",version:VERSION,tripId:trip.id,currency:trip.currency,operations:fresh}));
      }
      return read();
    }
    return Object.freeze({prefix, read, append,
      previewBackup: input=>previewBackup(input,trip,read()),
      mergeBackup: input=>append(parseBackup(input,trip).operations),
      exportBackup: ()=>exportBackup(trip,read())});
  }

  return Object.freeze({VERSION,MAX_NOTE,CATEGORIES,currencyDigits,parseMinor,minorInput,formatMoney,dates,today,dayForInput,
    validateOp,mergeOps,op,summarize,exchangeRate,exportBackup,parseBackup,previewBackup,createLocalStore});
});
