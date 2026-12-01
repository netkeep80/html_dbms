const ptr=s=>s.replace(/~/g,'~0').replace(/\//g,'~1');
/* HTML_DBMS/4 Demo Cash — data in independent JSON chains, views are computed. */
export const SOURCE_CATALOGS = Object.freeze([
 ['entityTypes','Типы Сущностей'],['other','Прочие'],['transactionTypes','Типы Транзакций'],
 ['participants','Участники'],['suppliers','Поставщики'],['buyers','Покупатели'],
 ['agencies','Госструктуры'],['tenants','Арендаторы'],['funds','Фонды'],['service','Служебный']
]);
export const TYPE_DOCUMENTS=Object.freeze({'Участник':'participants','Поставщик':'suppliers','Покупатель':'buyers','Госструктура':'agencies','Арендатор':'tenants','Фонд':'funds','Прочее':'other'});
export const REPORTS=[
 {tab:'Операции(ТипСущности)',selectorAlias:'entityTypes',mode:'entityType',default:'Фонд'},
 {tab:'Операции(Фонд)',selectorAlias:'funds',mode:'entity',default:'Фонд_F011'},
 {tab:'Операции(Участник)',selectorAlias:'participants',mode:'entity',default:'Участник_A003'},
 {tab:'Операции(Поставщик)',selectorAlias:'suppliers',mode:'entity',default:'Поставщик_B012'},
 {tab:'Операции(Госструктуры)',selectorAlias:'agencies',mode:'entity',default:'Организация_C001'},
 {tab:'Участники(Фонд)',selectorAlias:'funds',mode:'participants',default:'Фонд_F002'}
];
export const norm=x=>String(x??'').trim().toLocaleLowerCase('ru-RU');
export const dateFromExcel=n=>new Date(Date.UTC(1899,11,30)+Number(n)*86400000).toISOString().slice(0,10);
export const dateToExcel=iso=>Math.round((Date.parse(iso+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000);
export function idByLabel(doc,label){return (doc?.order||[]).find(id=>norm(doc.entries[id].name)===norm(label))||null;}
export const labelById=(doc,id)=>doc?.entries?.[id]?.name??'⚠ '+String(id);
export const entityAlias=(docs,typeId)=>docs.entityTypes?.entries?.[typeId]?.documentAlias||TYPE_DOCUMENTS[docs.entityTypes?.entries?.[typeId]?.name];
export function validateReferences(rows,documents){
 const errors=[];
 for(const [index,r] of rows.entries()){
  for(const [field,alias] of [['toTypeId','entityTypes'],['fromTypeId','entityTypes'],['typeId','transactionTypes']]){
   if(!documents[alias]?.entries?.[r[field]])errors.push(`Строка ${index}: ${field}=${r[field]}`);
  }
  for(const side of ['to','from']){
   const ty=documents.entityTypes?.entries?.[r[side+'TypeId']]?.name;
   const alias=entityAlias(documents,r[side+'TypeId']);
   if(!alias||!documents[alias]?.entries?.[r[side+'Id']])errors.push(`Строка ${index}: ${side}Id=${r[side+'Id']}`);
  }
 }
 return errors;
}

export const MAX_MINOR=BigInt(Number.MAX_SAFE_INTEGER);
export function parseMinor(text){
 if(typeof text!=='string')throw Error('Сумма должна быть десятичной строкой');
 const m=/^(-?)(\d+)(?:[.,](\d{1,2}))?$/.exec(text.trim());
 if(!m)throw Error('Некорректная сумма: укажите рубли и не более двух знаков копеек');
 const whole=m[2].replace(/^0+(?=\d)/,'');
 if(whole.length>14)throw Error('Сумма вне допустимого диапазона');
 const n=BigInt(whole)*100n+BigInt((m[3]||'').padEnd(2,'0'));
 if(n>MAX_MINOR)throw Error('Сумма вне допустимого диапазона');
 return Number(m[1]? -n:n);
}
export function minorAmount(row){
 if(!row||Object.hasOwn(row,'amount')||!Object.hasOwn(row,'amountMinor')||!Number.isSafeInteger(row.amountMinor)||Object.is(row.amountMinor,-0))throw Error('Некорректная денежная запись: требуется целое количество копеек');
 return BigInt(row.amountMinor);
}
export function validateMoneyRows(rows){
 if(!Array.isArray(rows))throw Error('Некорректный журнал');
 for(const [i,row] of rows.entries()){
  try{minorAmount(row);}catch{throw Error('Некорректная денежная запись: строка '+(i+1));}
 }
}
export function formatMinor(value){
 if(typeof value!=='bigint')throw Error('Для форматирования суммы требуется BigInt');
 const n=value<0n?-value:value;
 const whole=(n/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0');
 return (value<0n?'-':'')+whole+','+(n%100n).toString().padStart(2,'0')+' ₽';
}
// Ungrouped search alias preserves the former decimal-number text search as well as exact display.
export function decimalMinor(value){
 const n=value<0n?-value:value,fraction=(n%100n).toString().padStart(2,'0').replace(/0+$/,'');
 return (value<0n?'-':'')+(n/100n).toString()+(fraction?'.'+fraction:'');
}
export function calculateLedger(rows,fund){
 validateMoneyRows(rows);
 let incoming=0n,outgoing=0n;
 for(const row of rows){const amount=minorAmount(row);if(row.toTypeId===fund)incoming+=amount;if(row.fromTypeId===fund)outgoing+=amount;}
 return {incoming,outgoing,balance:incoming-outgoing};
}

/** Exact financial views: all catalog categories, stable IDs, inclusive period and DD. */
export function calculateReport(rows,report,selectorId,categoryIds,period,documents){
 validateMoneyRows(rows);
 if(!['entityType','entity','participants'].includes(report.mode))throw Error('Неизвестный режим отчёта');
 const participants=report.mode==='participants';
 const participantId=(documents.entityTypes?.order||[]).find(id=>entityAlias(documents,id)==='participants')||idByLabel(documents.entityTypes,'Участник');
 const catalog=documents[participants?'participants':'transactionTypes'];
 const expected=new Set(catalog.order),selected=new Set(categoryIds);
 if(expected.size!==catalog.order.length||selected.size!==categoryIds.length||expected.size!==selected.size||categoryIds.some(id=>!expected.has(id)))throw Error('Неполный или повторяющийся набор категорий');
 const data=categoryIds.map(id=>({id,incoming:0n,outgoing:0n,balance:0n}));
 const byId=new Map(data.map(r=>[r.id,r])),types=new Set(documents.transactionTypes.order);
 const add=(id,key,n)=>{const cell=byId.get(id);if(!cell)throw Error('Категория операции отсутствует в отчёте');cell[key]+=n;};
 for(const row of rows){
  if(!types.has(row.typeId))throw Error('Тип операции отсутствует в порядке справочника');
  if(row.date<period.fromSerial||row.date>period.toSerial||norm(row.dd)!=='да')continue;
  const n=minorAmount(row);
  if(participants){
   if(row.toId===selectorId&&row.fromTypeId===participantId)add(row.fromId,'incoming',n);
   if(row.fromId===selectorId&&row.toTypeId===participantId)add(row.toId,'outgoing',n);
  }else if(report.mode==='entityType'){
   if(row.toTypeId===selectorId)add(row.typeId,'incoming',n);
   if(row.fromTypeId===selectorId)add(row.typeId,'outgoing',n);
  }else{
   if(row.toId===selectorId)add(row.typeId,'incoming',n);
   if(row.fromId===selectorId)add(row.typeId,'outgoing',n);
  }
 }
 let incoming=0n,outgoing=0n;
 for(const cell of data){cell.balance=cell.incoming-cell.outgoing;incoming+=cell.incoming;outgoing+=cell.outgoing;}
 return {rows:data,incoming,outgoing,balance:incoming-outgoing};
}
export function describeTransaction(row,docs){
 const toType=labelById(docs.entityTypes,row.toTypeId),fromType=labelById(docs.entityTypes,row.fromTypeId);
 return {...row,toType,to:labelById(docs[entityAlias(docs,row.toTypeId)],row.toId),type:labelById(docs.transactionTypes,row.typeId),fromType,from:labelById(docs[entityAlias(docs,row.fromTypeId)],row.fromId)};
}
export async function main(db,mount){
 const style=document.createElement('style');style.textContent=`
 :root{font:14px/1.45 system-ui,Segoe UI,sans-serif;color:#20344b;background:#e3edf6;color-scheme:light}
 *{box-sizing:border-box}body{margin:0;background:#dce9f4;color:#20344b}
 button,select,input,textarea{font:inherit;max-width:100%;border:1px solid #91a9bf;background:white;color:#172b3d;border-radius:4px;padding:6px 9px}
 button{cursor:pointer}button:hover{background:#e1edf8}button.active{background:#286993;border-color:#286993;color:white}
 button.primary{background:#177365;border-color:#177365;color:#fff}button.primary:hover{background:#0c594e}
 button:disabled{opacity:.55;cursor:not-allowed}.cash-wrap{width:100%;max-width:none;margin:0;padding:8px 12px}
 .banner{display:flex;align-items:center;justify-content:space-between;gap:15px;background:#f5f9fc;border:1px solid #9bb4c8;padding:10px 13px;border-radius:6px}
 h1{margin:0;font-size:19px}h2{font-size:16px}.meta{color:#587086;font-size:12px}
 .tabs{display:flex;flex-wrap:wrap;gap:5px;margin:10px 0}.tabs button{font-size:12px;padding:6px 8px}
 .sheet{border:1px solid #aac0d2;background:#eef4fa;border-radius:7px;padding:10px;min-height:350px}
 .controls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:7px 0}.controls label{font-size:12px;display:flex;align-items:center;gap:6px}
 .gridbox{overflow-x:auto;overflow-y:visible;border:1px solid #adbdc9;background:#fff;max-height:none}
 table{border-collapse:collapse}.ledger{width:max-content;min-width:100%;font-size:12px}
 .ledger th{background:#d8e7f4;border:1px solid #a8bfd2;padding:7px;white-space:nowrap;position:sticky;top:0;z-index:1}
 .ledger td{border:1px solid #d4e0e9;padding:6px;white-space:nowrap;max-width:360px;overflow:hidden;text-overflow:ellipsis}
 .ledger tbody tr:nth-child(even){background:#f5f9fc}.ledger tbody tr:hover{background:#e7f4ff}
 .num{text-align:right;font-variant-numeric:tabular-nums}
 .summary{display:flex;flex-wrap:wrap;gap:10px;padding:7px 0}.metric{background:#fff;border:1px solid #a3bccc;border-radius:6px;padding:7px 11px;min-width:145px}.metric strong{display:block;font-size:17px}
 .report{width:100%;margin:8px 0}.report table{width:100%;background:#f2f2f2}
 .report th,.report td{border:1px solid #7f8a91;padding:5px 9px}.report .label-col{background:#eee;text-align:left;font-weight:600}
 .report .income{background:#c8eecf;color:#0c621e;text-align:right}.report .expense{background:#ffdade;color:#901c2c;text-align:right}
 .report .balance{background:#f4f4f4;text-align:right}.report .total td{font-weight:800;border:2px solid #2c343b}
 .form{background:#f8fcff;border:1px solid #9db9ce;border-radius:5px;padding:13px;margin:10px 0}
 .form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:10px}.form-grid label{display:flex;flex-direction:column;gap:4px;font-size:12px}.form-grid input,.form-grid select{width:100%}
 .form textarea{width:100%;min-height:68px}.pager{display:flex;justify-content:space-between;gap:7px;flex-wrap:wrap;padding:10px 0}
 .dict-nav{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:9px}.histogram{margin:12px 0 22px;background:#fff;border:1px solid #b3c8d8;padding:12px;border-radius:6px}.histogram h3{margin:0 0 10px;font-size:14px}.histogram svg{width:100%;display:block;overflow:visible}.dict-actions{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.dict-edit{display:inline-flex;gap:4px;align-items:center}.dict-edit button{padding:4px 8px}.form-error{color:#9b1126}.error{color:#a61728}.good{color:#17683b}.view-note{font-size:12px;color:#5e7081;margin:9px 0}
 `;document.head.appendChild(style);
 mount.innerHTML=`<div class="cash-wrap"><div class="banner"><div><h1>Касса · HTML DBMS</h1><span class="meta">Данные — независимые JSON-документы; отчёты — вычисляемые view</span></div><span class="meta" id="cash-count">Загрузка…</span></div><nav id="cash-tabs" class="tabs"></nav><section id="cash-content" class="sheet"></section><p id="cash-msg" class="meta" role="status"></p></div>`;
 const $=id=>document.getElementById(id);
 let tx=await db.read('/transactions'),docs={},catalogList=SOURCE_CATALOGS.map(x=>[...x]);const root=await db.read('');for(const [alias] of catalogList)docs[alias]=Object.hasOwn(root,alias)?await db.read('/'+ptr(alias)):null;
 for(const alias of Object.keys(root)){if(alias==='transactions'||docs[alias]||catalogList.some(x=>x[0]===alias))continue;const extra=await db.read('/'+ptr(alias));if(extra&&Array.isArray(extra.order)&&extra.entries&&typeof extra.entries==='object'){docs[alias]=extra;catalogList.push([alias,extra.sourceSheet||alias]);}}
 validateMoneyRows(tx.rows);
 const refs=validateReferences(tx.rows,docs);if(refs.length)throw Error('Ошибка ссылок: '+refs.slice(0,3).join('; '));
 let tab='Транзакции',dictionaryTab='funds',showCreate=false,dictForm=null,editingId=null;
 let from=tx.period.fromSerial,to=tx.period.toSerial,mode='По периоду',search='';
 const chosen={};for(const r of REPORTS)chosen[r.tab]=idByLabel(docs[r.selectorAlias],r.default);
 const el=(type,text,cls)=>{const node=document.createElement(type);if(text!==undefined)node.textContent=String(text);if(cls)node.className=cls;return node;};
 const btn=(text,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',()=>Promise.resolve(fn()).catch(e=>message(e.message,true)));return b;};
 const line=(text,control)=>{const l=el('label',text);l.appendChild(control);return l;};
 function dropdown(doc,selected,onchange){const s=el('select');for(const id of doc.order){const e=el('option',doc.entries[id].name);e.value=id;s.appendChild(e);}if(selected&&doc.entries[selected])s.value=selected;s.addEventListener('change',()=>onchange(s.value));return s;}
 function choose(values,selected,onchange){const s=el('select');for(const x of values){const o=el('option',x);o.value=x;s.appendChild(o);}s.value=selected;s.addEventListener('change',()=>onchange(s.value));return s;}
 const td=(tr,x,cl)=>{const cell=el('td',x,cl);tr.appendChild(cell);};const th=(tr,x,cl)=>{const cell=el('th',x,cl);tr.appendChild(cell);};
 const money=formatMinor;
 const message=(s,bad=false)=>{$('cash-msg').textContent=s;$('cash-msg').className=bad?'error':'good';};
 // The entry iframe deliberately has sandbox=allow-scripts WITHOUT allow-forms.
 // The browser blocks native form submit even when submit handlers call preventDefault.
 // Use explicit buttons and click events: never weaken the sandbox for CRUD.
 function bindWriteAction(panel,button,action){
  button.type='button';
  const feedback=el('p',undefined,'form-error');feedback.setAttribute('role','alert');panel.appendChild(feedback);
  button.addEventListener('click',async()=>{
   if(button.disabled)return;
   button.disabled=true;feedback.textContent='';
   try{await action();}
   catch(error){feedback.textContent=error.message||String(error);message(feedback.textContent,true);}
   finally{button.disabled=false;}
  });
  panel.addEventListener('keydown',event=>{
   if(event.key==='Enter'&&event.target?.tagName==='INPUT'&&!event.isComposing){event.preventDefault();button.click();}
  });
 }

 const timeRange=()=>mode==='По периоду'?{fromSerial:from,toSerial:to}:{fromSerial:-Infinity,toSerial:to};
 function renderTabs(){const nav=$('cash-tabs');nav.replaceChildren();for(const name of ['Транзакции',...REPORTS.map(r=>r.tab),'Справочники'])nav.appendChild(btn(name,()=>{tab=name;dictForm=null;editingId=null;message('');return render();},name===tab?'active':''));}
 function controlPeriod(host,refresh){const div=el('div',undefined,'controls');div.appendChild(line('Режим',choose(['По периоду','Нарастающий'],mode,x=>{mode=x;refresh();})));
  for(const [name,value,set] of [['С',from,x=>from=x],['По',to,x=>to=x]]){const inp=el('input');inp.type='date';inp.value=dateFromExcel(value);inp.addEventListener('change',()=>{if(!inp.value)return;set(dateToExcel(inp.value));refresh();});div.appendChild(line(name,inp));}
  host.appendChild(div);
 }
 function renderMetrics(host,inc,out,balance,n){const area=el('div',undefined,'summary');for(const [name,value] of [['Поступления',money(inc)],['Расходы',money(out)],['Остаток',money(balance)],['Транзакций',n]]){const box=el('div',undefined,'metric');box.appendChild(el('span',name));box.appendChild(el('strong',value));area.appendChild(box);}host.appendChild(area);}
 function visibleTransaction(r){const v=describeTransaction(r,docs);return [v.n,dateFromExcel(v.date),v.toType,v.to,v.type,v.fromType,v.from,money(minorAmount(v)),v.note,v.dd];}
 function transactionForm(host){const box=el('section',undefined,'form');box.appendChild(el('h2','Добавить транзакцию'));const form=el('section'),grid=el('div',undefined,'form-grid');const fields={};
  const input=(key,title,type,value)=>{const i=el('input');i.type=type;i.name=key;i.value=value;if(type==='number')i.step='any';i.required=true;grid.appendChild(line(title,i));fields[key]=i;return i;};
  input('date','Дата','date',dateFromExcel(to));input('amount','Сумма, ₽','text','0').inputMode='decimal';
  const selectField=(key,title,doc,id,onchange)=>{const s=dropdown(doc,id,onchange||(()=>{}));s.name=key;s.required=true;grid.appendChild(line(title,s));fields[key]=s;return s;};
  const toType=selectField('toTypeId','Тип реципиента',docs.entityTypes,idByLabel(docs.entityTypes,'Фонд'));
  const toAlias=()=>entityAlias(docs,toType.value);
  const recipient=selectField('toId','Реципиент',docs[toAlias()],docs[toAlias()].order[0]);
  const transactionType=selectField('typeId','Тип операции',docs.transactionTypes,docs.transactionTypes.order[0]);
  const fromType=selectField('fromTypeId','Тип источника',docs.entityTypes,idByLabel(docs.entityTypes,'Участник'));
  const fromAlias=()=>entityAlias(docs,fromType.value);
  const source=selectField('fromId','Источник',docs[fromAlias()],docs[fromAlias()].order[0]);
  function reloadEntity(selectElement,alias){const doc=docs[alias];selectElement.replaceChildren(...doc.order.map(id=>{const e=el('option',doc.entries[id].name);e.value=id;return e;}));selectElement.selectedIndex=0;}
  toType.addEventListener('change',()=>reloadEntity(recipient,toAlias()));fromType.addEventListener('change',()=>reloadEntity(source,fromAlias()));
  selectField('dd','ДД',{order:['Да','Нет'],entries:{'Да':{name:'Да'},'Нет':{name:'Нет'}}},'Да');
  form.appendChild(grid);const note=el('textarea');note.placeholder='Текстовое значение (примечание)';form.appendChild(line('Примечание',note));
  const buttons=el('div',undefined,'controls');const submit=el('button','Записать транзакцию','primary');submit.type='button';buttons.appendChild(submit);buttons.appendChild(btn('Отмена',()=>{showCreate=false;return render();}));form.appendChild(buttons);
  bindWriteAction(form,submit,async()=>{

    validateMoneyRows(tx.rows);
    const amountMinor=parseMinor(fields.amount.value);
    const row={excelRow:null,n:Math.max(0,...tx.rows.map(r=>Number(r.n)||0))+1,date:dateToExcel(fields.date.value),toTypeId:fields.toTypeId.value,toId:fields.toId.value,typeId:fields.typeId.value,fromTypeId:fields.fromTypeId.value,fromId:fields.fromId.value,amountMinor,note:note.value,dd:fields.dd.value};
    const errors=validateReferences([row],docs);if(errors.length)throw Error(errors[0]);
    await db.patch([{op:'add',path:'/transactions/rows/-',value:row}]);tx=await db.read('/transactions');validateMoneyRows(tx.rows);showCreate=false;await render();message('Транзакция добавлена. Сохраните HTML кнопкой в системной панели.');
  });box.appendChild(form);host.appendChild(box);
 }
 // A control change must not remove the target of an in-progress pointer gesture.
 function renderTransactions(host){const results=el('div'),refresh=()=>{validateMoneyRows(tx.rows);results.replaceChildren();renderTransactionResults(results);};controlPeriod(host,refresh);const ctrl=el('div',undefined,'controls');const q=el('input');q.placeholder='Поиск в транзакциях';q.value=search;q.style.width='300px';q.addEventListener('change',()=>{search=q.value;refresh();});ctrl.appendChild(q);
  ctrl.appendChild(btn(showCreate?'Скрыть форму':'+ Транзакция',()=>{showCreate=!showCreate;return render();},'primary'));host.appendChild(ctrl);if(showCreate)transactionForm(host);host.appendChild(results);refresh();
 }
 function renderTransactionResults(host){
  const period=timeRange(),needle=norm(search);
  const filtered=tx.rows.filter(r=>{if(r.date<period.fromSerial||r.date>period.toSerial)return false;if(!needle)return true;return norm([...visibleTransaction(r),decimalMinor(minorAmount(r))].join(' ')).includes(needle);});
  const fund=idByLabel(docs.entityTypes,'Фонд'), totals=calculateLedger(filtered,fund);
  renderMetrics(host,totals.incoming,totals.outgoing,totals.balance,filtered.length);
  const pane=el('div',undefined,'gridbox'),table=el('table',undefined,'ledger'),head=el('thead'),hr=el('tr');
  for(const name of tx.headers.slice(0,10))th(hr,name);head.appendChild(hr);table.appendChild(head);const body=el('tbody');
  for(const r of filtered){const tr=el('tr');visibleTransaction(r).forEach((v,i)=>td(tr,v??'',i===7?'num':''));body.appendChild(tr);}table.appendChild(body);pane.appendChild(table);host.appendChild(pane);
  host.appendChild(el('p',`Отображаются все ${filtered.length.toLocaleString('ru-RU')} транзакций без пагинации.`, 'view-note'));
 }
 function renderHistogram(host,report,totals,catalog){
  const plot=el('section',undefined,'histogram');plot.appendChild(el('h3','Гистограмма · остатки по категориям'));
  const rows=totals.rows, w=1180,left=320,right=120,top=26,step=29,h=top+Math.max(1,rows.length)*step+28;
  const svgns='http://www.w3.org/2000/svg',svg=document.createElementNS(svgns,'svg');
  svg.setAttribute('viewBox',`0 0 ${w} ${h}`);svg.setAttribute('role','img');
  svg.setAttribute('aria-label',`Гистограмма остатков ${report.tab}`);
  const ns=(tag,attrs={},text)=>{const n=document.createElementNS(svgns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=String(text);svg.appendChild(n);return n;};
  const inner=w-left-right;
  let neg=0n,pos=0n;for(const r of rows){if(r.balance>pos)pos=r.balance;if(-r.balance>neg)neg=-r.balance;}
  const span=neg+pos||1n, pixels=n=>Number(n*1000000n/span)/1000000*inner,zero=left+pixels(neg);
  ns('line',{x1:zero,y1:top-5,x2:zero,y2:h-17,stroke:'#597588','stroke-width':1.3});
  rows.forEach((r,i)=>{const y=top+i*step,value=r.balance;
   if(i%2===0)ns('rect',{x:0,y:y-7,width:w,height:step,fill:'#f5f9fc'});
   ns('text',{x:8,y:y+12,fill:'#263f56','font-size':12},labelById(catalog,r.id).slice(0,43));
   const width=pixels(value<0n?-value:value);
   const bar=ns('rect',{x:value<0?zero-width:zero,y:y-1,width:Math.max(width,value?0.7:0),height:17,fill:value<0?'#e88693':'#53b37c',rx:2});
   const tip=document.createElementNS(svgns,'title');tip.textContent=labelById(catalog,r.id)+': '+money(value);bar.appendChild(tip);
   ns('text',{x:value<0?Math.max(left-8,zero-width-7):Math.min(w-5,zero+width+7),y:y+12,'text-anchor':value<0?'end':'start',fill:'#1b3649','font-size':11},money(value));
  });
  ns('text',{x:left,y:15,fill:'#567185','font-size':12},'← отрицательный остаток');
  ns('text',{x:w-right,y:15,'text-anchor':'end',fill:'#567185','font-size':12},'положительный остаток →');
  plot.appendChild(svg);host.appendChild(plot);
 }
 function renderReport(host,report){
  const unavailable=text=>{host.appendChild(el('p',text,'error'));throw Error(text);};
  for(const alias of [report.selectorAlias,'entityTypes','transactionTypes',report.mode==='participants'?'participants':'transactionTypes'])if(!docs[alias])unavailable('Справочник не найден: '+alias);
  const selectorDoc=docs[report.selectorAlias],results=el('div'),refresh=()=>{validateMoneyRows(tx.rows);results.replaceChildren();renderReportResults(results,report,selectorDoc);};
  const control=el('div',undefined,'controls'),selector=dropdown(selectorDoc,chosen[report.tab],id=>{chosen[report.tab]=id;refresh();});control.appendChild(line('Субъект',selector));host.appendChild(control);
  if(!selectorDoc.order.length)unavailable('Справочник пуст: '+report.selectorAlias);
  chosen[report.tab]=selector.value;controlPeriod(host,refresh);host.appendChild(results);refresh();
 }
 function renderReportResults(host,report,selectorDoc){
  const catDoc=report.mode==='participants'?docs.participants:docs.transactionTypes;
  const totals=calculateReport(tx.rows,report,chosen[report.tab],catDoc.order,timeRange(),docs);
  const area=el('div',undefined,'report');area.appendChild(el('h2',report.tab+' · '+labelById(selectorDoc,chosen[report.tab])));
  const t=el('table'),h=el('thead'),hr=el('tr');for(const [n,c] of [['Категория','label-col'],['Поступления','income'],['Расходы','expense'],['Остаток','balance']])th(hr,n,c);h.appendChild(hr);t.appendChild(h);const body=el('tbody'),tr=el('tr',undefined,'total');
  for(const [v,c] of [['ИТОГО','label-col'],[money(totals.incoming),'income'],[money(totals.outgoing),'expense'],[money(totals.balance),'balance']])td(tr,v,c);body.appendChild(tr);
  for(const r of totals.rows){const row=el('tr');td(row,labelById(catDoc,r.id),'label-col');td(row,money(r.incoming),'income');td(row,money(r.outgoing),'expense');td(row,money(r.balance),'balance');body.appendChild(row);}t.appendChild(body);area.appendChild(t);host.appendChild(area);renderHistogram(host,report,totals,catDoc);
  host.appendChild(el('p',report.mode==='participants'?'View: суммы взносов участников по выбранному фонду и периоду.':'View: пересчёт из транзакций по ID источников, реципиентов и категорий. Итоги включают все категории; ДД = Да.','view-note'));
 }
 function selectDictionaryForm(host){
  const form=el('section',undefined,'form'),grid=el('div',undefined,'form-grid');
  form.appendChild(el('h2','Новый JSON-справочник'));
  const alias=el('input');alias.name='alias';alias.placeholder='например: projects';alias.required=true;grid.appendChild(line('ID документа (латиница)',alias));
  const title=el('input');title.name='title';title.placeholder='Название справочника';title.required=true;grid.appendChild(line('Название',title));
  form.appendChild(grid);const buttons=el('div',undefined,'dict-actions'),save=el('button','Создать справочник','primary');save.type='button';buttons.appendChild(save);buttons.appendChild(btn('Отмена',()=>{dictForm=null;return render();}));form.appendChild(buttons);
  bindWriteAction(form,save,async()=>{
   const name=alias.value.trim(),label=title.value.trim();
   if(!/^[a-z][A-Za-z0-9_-]*$/.test(name))throw Error('ID справочника: латинские буквы, цифры, _ или -, первый символ — буква');
   if(!label)throw Error('Укажите название справочника');
   if(name==='transactions'||docs[name]||Object.hasOwn(await db.read(''),name))throw Error('ID справочника уже существует');
   const state={sourceSheet:label,alias:name,entries:{},order:[]};
   await db.patch([{op:'add',path:'/'+ptr(name),value:state}]);docs[name]=await db.read('/'+ptr(name));catalogList.push([name,label]);dictionaryTab=name;dictForm=null;await render();message('Справочник «'+label+'» создан. Сохраните HTML.');
  });
  host.appendChild(form);
 }
 function dictionaryRowForm(host,document,id=null){
  const original=id?document.entries[id]:null,form=el('section',undefined,'form'),grid=el('div',undefined,'form-grid');
  form.appendChild(el('h2',id?'Изменение записи '+id:'Новая запись справочника'));
  const name=el('input');name.name='name';name.value=original?.name||'';name.required=true;grid.appendChild(line('Название',name));
  const extra=el('textarea');extra.name='extra';extra.value=JSON.stringify(original?.extra||[]);grid.appendChild(line('Дополнительные поля (JSON-массив)',extra));
  let assoc=null;if(dictionaryTab==='entityTypes'){
   assoc=el('select');assoc.name='documentAlias';const none=el('option','Без связи с документом');none.value='';assoc.appendChild(none);
   for(const [alias,title] of catalogList.filter(([key])=>key!=='entityTypes'&&key!=='transactionTypes'&&key!=='service')){const opt=el('option',title+' ('+alias+')');opt.value=alias;assoc.appendChild(opt);}
   assoc.value=original?.documentAlias||TYPE_DOCUMENTS[original?.name]||'';grid.appendChild(line('Справочник типа сущности',assoc));
  }
  form.appendChild(grid);const buttons=el('div',undefined,'dict-actions'),save=el('button',id?'Сохранить изменения':'Добавить запись','primary');save.type='button';buttons.appendChild(save);buttons.appendChild(btn('Отмена',()=>{dictForm=null;editingId=null;return render();}));form.appendChild(buttons);
  bindWriteAction(form,save,async()=>{
   const label=name.value.trim();if(!label)throw Error('Название не может быть пустым');
   if(document.order.some(key=>key!==id&&norm(document.entries[key].name)===norm(label)))throw Error('В справочнике уже есть запись с таким названием');
   let fields;try{fields=parseJson(extra.value||'[]');}catch{throw Error('Дополнительные поля должны быть корректным JSON-массивом');}
   if(!Array.isArray(fields))throw Error('Дополнительные поля должны быть JSON-массивом');
   const assocAlias=assoc?.value||null;const path=key=>'/entries/'+key.replace(/~/g,'~0').replace(/\//g,'~1');
   let ops,newId=id;
   if(id){
    const updated={...original,name:label,extra:fields};
    if(assoc){if(assocAlias)updated.documentAlias=assocAlias;else delete updated.documentAlias;}
    ops=[{op:'replace',path:path(id),value:updated}];
   }else{
    let n=1;do{newId=dictionaryTab+'-'+String(n++).padStart(4,'0');}while(document.entries[newId]);
    const record={id:newId,name:label,extra:fields};if(assocAlias)record.documentAlias=assocAlias;
    ops=[{op:'add',path:path(newId),value:record},{op:'add',path:'/order/-',value:newId}];
   }
   await db.patch(ops.map(o=>({...o,path:'/'+ptr(dictionaryTab)+o.path,...(Object.hasOwn(o,'from')?{from:'/'+ptr(dictionaryTab)+o.from}:{})})));docs[dictionaryTab]=await db.read('/'+ptr(dictionaryTab));dictForm=null;editingId=null;
   await render();message((id?'Изменена':'Добавлена')+' запись '+newId+' · сохраните HTML.');
  });
  host.appendChild(form);
 }
 function renderDictionaries(host){
  const nav=el('nav',undefined,'dict-nav');for(const [alias,title] of catalogList)nav.appendChild(btn(title,()=>{dictionaryTab=alias;dictForm=null;editingId=null;message('');return render();},dictionaryTab===alias?'active':''));host.appendChild(nav);
  const actions=el('div',undefined,'dict-actions');actions.appendChild(btn('+ Справочник',()=>{dictForm=dictForm==='new-dictionary'?null:'new-dictionary';editingId=null;return render();},'primary'));
  actions.appendChild(btn('+ Запись',()=>{dictForm=dictForm==='new-entry'?null:'new-entry';editingId=null;return render();},'primary'));host.appendChild(actions);
  if(dictForm==='new-dictionary')selectDictionaryForm(host);
  const document=docs[dictionaryTab];if(!document){host.appendChild(el('p','Справочник не найден','error'));message('Справочник не найден: '+dictionaryTab,true);return;}
  if(dictForm==='new-entry'||dictForm==='edit')dictionaryRowForm(host,document,editingId);
  host.appendChild(el('h2',(document.sourceSheet||dictionaryTab)+' · '+document.order.length+' записей'));
  const pane=el('div',undefined,'gridbox'),t=el('table',undefined,'ledger'),h=el('thead'),tr=el('tr');
  for(const col of ['ID','Название','Дополнительные сведения','Действие'])th(tr,col);
  h.appendChild(tr);t.appendChild(h);const body=el('tbody');
  for(const id of document.order){const row=document.entries[id],r=el('tr');for(const v of [id,row.name,(row.extra||[]).filter(v=>v!==null&&v!=='').join(' · ')])td(r,v);
   const cell=el('td');cell.appendChild(btn('Изменить',()=>{dictForm='edit';editingId=id;return render();}));r.appendChild(cell);body.appendChild(r);}
  t.appendChild(body);pane.appendChild(t);host.appendChild(pane);
 }

 async function render(){validateMoneyRows(tx.rows);renderTabs();$('cash-count').textContent=`${tx.rows.length.toLocaleString('ru-RU')} операций · ${catalogList.length} справочников · 6 views`;
  const content=$('cash-content');content.replaceChildren();if(tab==='Транзакции')renderTransactions(content);else if(tab==='Справочники')renderDictionaries(content);else renderReport(content,REPORTS.find(r=>r.tab===tab));
 }
 await render();message('Данные восстановлены из JSON-цепочек. Справочные значения связаны по ID.');
}
