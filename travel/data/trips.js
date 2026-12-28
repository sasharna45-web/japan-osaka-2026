/* Synthetic sample trips only. No real dates, reservations or expenses. */
(function(root){
  const trips=[
    {
      id:'sample-japan',title:'Япония · демо',subtitle:'Условные места и даты для знакомства с планировщиком',
      country:'Япония',currency:'JPY',timeZone:'Asia/Tokyo',budgetMinor:60000,softDailyMinor:15000,
      theme:{accent:'#ff453a'},hotel:'Учебный отель (не бронь)',taxi:'Покажите местный адрес из карточки, если он проверен.',
      planB:'Пример: заменить прогулку на отдых в отеле.',
      checklist:[{id:'passport',text:'Проверить документы'},{id:'adapter',text:'Взять зарядку и переходник'}],
      days:[
        {id:'jp-1',date:'2030-01-05',title:'Условное прибытие',city:'Токио',places:[
          {id:'jp-hotel-1',locationId:'sample-hotel',name:'Учебный отель',role:'hotel',minutes:45,travelMinutes:60},
          {id:'jp-park-1',locationId:'sample-park',name:'Учебный парк',localName:'サンプル公園',role:'visit',minutes:90,travelMinutes:20,note:'Это вымышленная запись, не рекомендация конкретного места.'},
          {id:'jp-food-1',name:'Ужин (пример)',role:'meal',minutes:60,travelMinutes:10,optional:true}]},
        {id:'jp-2',date:'2030-01-06',title:'Пример насыщенного дня',city:'Токио',places:[
          {id:'jp-museum',name:'Учебный музей',role:'visit',minutes:300,travelMinutes:60,time:'10:00',fixed:true,booking:'Пример фиксированного времени; реальной брони нет.'},
          {id:'jp-park-2',locationId:'sample-park',name:'Учебный парк',localName:'サンプル公園',role:'visit',minutes:180,travelMinutes:45},
          {id:'jp-hotel-2',locationId:'sample-hotel',name:'Учебный отель',role:'hotel',minutes:0}]}
      ]
    },
    {
      id:'sample-china',title:'Китай · демо',subtitle:'Проверка другого часового пояса, валюты и языка',
      country:'Китай',currency:'CNY',timeZone:'Asia/Shanghai',budgetMinor:300000,softDailyMinor:75000,
      theme:{accent:'#66a795'},hotel:'Условный отель (не бронь)',planB:'Заменить необязательный пункт на отдых.',
      checklist:[{id:'documents',text:'Проверить документы'}, {id:'offline',text:'Сохранить данные для работы без сети'}],
      days:[
        {id:'cn-1',date:'2030-01-05',title:'Условный первый день',city:'Шанхай',places:[
          {id:'cn-hotel-1',name:'Учебный отель',role:'hotel',minutes:45,travelMinutes:60},
          {id:'cn-park',name:'Прогулка (пример)',localName:'示例公园',role:'visit',minutes:120,travelMinutes:30,note:'Вымышленная запись для проверки локального текста.'}]},
        {id:'cn-2',date:'2030-01-06',title:'Пример смены города',city:'Ханчжоу',places:[
          {id:'cn-museum',name:'Условная экскурсия',role:'visit',minutes:150,travelMinutes:25},
          {id:'cn-rest',name:'Свободное время',role:'rest',minutes:90,travelMinutes:10,optional:true}]}
      ]
    }
  ];
  if(typeof module==='object'&&module.exports) module.exports=trips;
  else root.TRAVEL_TRIPS=trips;
})(typeof window==='object'?window:globalThis);

