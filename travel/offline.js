'use strict';
(()=>{
  const files=['index.html','app.js','styles.css','core.js','data/trips.js','budget.html','budget.css','budget.js','budget-model.js','offline.js','icon.svg','manifest.webmanifest'];
  const version='1.0.0';
  const state=(status,message)=>{
    window.travelPwaState={status,message};
    window.dispatchEvent(new CustomEvent('travel:pwa',{detail:window.travelPwaState}));
  };
  if(!('serviceWorker' in navigator)||!window.isSecureContext){state('unavailable','Офлайн-копия доступна при открытии через HTTPS или localhost.');return;}
  state('preparing','Готовим офлайн-копию…');
  navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(reg=>{
    let busy=false;
    async function verify(){
      const ours=reg.active&&navigator.serviceWorker.controller?.scriptURL===reg.active.scriptURL;
      if(reg.waiting && ours){state('refresh','Есть обновление. Закройте вкладки путеводителя и откройте снова.');return;}
      if(!ours){
        if(reg.active){state('refresh','Офлайн-копия готова. Откройте путеводитель повторно.');return;}
        if(reg.installing?.state==='redundant'){state('unavailable','Не удалось сохранить офлайн-копию. Повторите при стабильной сети.');return;}
        state('preparing','Готовим офлайн-копию…');return;
      }
      if(busy)return;
      busy=true;
      try{
        const scope=new URL(reg.scope);
        const key='travel-v2-shell:'+encodeURIComponent(scope.href)+':'+version;
        const urls=files.map(f=>new URL(f,scope).href);
        const cache=await caches.open(key);
        const complete=async()=> (await Promise.all(urls.map(url=>cache.match(url)))).every(Boolean);
        if(!await complete()){
          if(!navigator.onLine){state('unavailable','Офлайн-файлы не полностью сохранены. Подключитесь к сети, чтобы восстановить копию.');return;}
          state('preparing','Восстанавливаем офлайн-копию…');
          // Only the new template's own cache. Never clear another project.
          await cache.addAll(urls.map(url=>new Request(url,{cache:'reload',credentials:'same-origin'})));
          if(!await complete())throw new Error('incomplete cache');
        }
        state('ready','Путеводитель сохранён для работы без сети.');
      }catch{state('unavailable','Не удалось подтвердить офлайн-копию. Данные и резервные файлы поездки остаются на устройстве.');}
      finally{busy=false;}
    }
    function watch(){reg.installing?.addEventListener('statechange',()=>{setTimeout(verify,0);});verify();}
    reg.addEventListener('updatefound',watch);
    navigator.serviceWorker.addEventListener('controllerchange',verify);
    window.addEventListener('focus',verify);
    window.addEventListener('online',verify);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')verify();});
    watch();navigator.serviceWorker.ready.then(verify).catch(()=>{});
  }).catch(()=>state('unavailable','Не удалось сохранить офлайн-копию. Данные бюджета остаются на устройстве.'));
})();
