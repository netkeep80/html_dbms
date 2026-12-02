/* Доверенная системная оболочка /5. Приложение никогда не получает store или proof. */
(function(){
'use strict';
/* JSON_EDITOR */
const db=HTML_DBMS,$=id=>document.getElementById(id);
const XHTML_NS='http://www.w3.org/1999/xhtml',XML_CONTAINER=/\b(?:xml|xhtml\+xml)\b/i.test(document.contentType||'');
const makeElement=tag=>XML_CONTAINER?document.createElementNS(XHTML_NS,tag):document.createElement(tag);
const SANDBOX_DOCUMENT='/* SANDBOX_DOCUMENT */';
let store,head=null,epoch=0,session=null,frame=null,listener=null,busy=false,pendingRpc=0,exportTemplate,templateBytes=0,compactTemplateBytes=0,compactTemplateNodes=0,pendingCompact=null,pendingPreview=null,lastReport={status:'unselected',head:null};
const MAX_CONTAINER_BYTES=db.LIMITS.containerBytes;
function checkSize(n){if(n>MAX_CONTAINER_BYTES||3*n+db.LIMITS.proofBytes+16*db.LIMITS.proofNodes>db.LIMITS.temporaryBytes)throw Object.assign(Error('Размер контейнера'),{code:'RESOURCE_LIMIT'});}
function notice(t,bad=false){$('status').textContent=t;$('status').className='notice '+(bad?'error':'good');}
function err(e){notice((e.code?e.code+': ':'')+e.message,true);}
function context(){return {store,head,epoch,session,rev:store?db.revision(store):null,field:$('head').value,hash:location.hash};}
function current(c){return c.store===store&&c.epoch===epoch&&c.session===session&&c.head===head&&c.rev===db.revision(store)&&c.field===$('head').value&&c.hash===location.hash;}
function guard(c){if(!current(c))throw Object.assign(Error('Контекст операции изменился'),{code:'STALE_TRANSACTION'});}
async function run(fn){if(busy)return;busy=true;const startEpoch=epoch;try{await fn();}catch(e){if(e.code!=='STALE_TRANSACTION'||startEpoch===epoch)err(e);}finally{busy=false;}}
function needHead(){if(!head||$('head').value!==head)throw Error('Откройте выбранный IDH');return head;}
function report(v){lastReport=v;$('validation-report').textContent=JSON.stringify(v,null,2);}
function update(){const i=db.storeInfo(store);$('store-summary').textContent=i.count+' сообщений · '+i.bytes+' Б · '+(i.head?'опубликована':'не опубликована');$('current-root').textContent=head||'Не открыта';$('head').value=head||'';}
function stopApp(){
 abortCompact();abortPreview();
 if(listener){window.removeEventListener('message',listener);listener=null;}
 if(session){session.port.close();session=null;}if(frame){frame.remove();frame=null;}
}
function clear(){editor.reset();epoch++;stopApp();if(store)db.invalidate(store,true);head=null;lastReport={status:'unselected',head:null};$('current-root').textContent='Не открыта';$('validation-report').textContent='Проверка ещё не выполнялась';$('entry-area').replaceChildren();}
function fragment(){if(!location.hash)return null;const m=/^#head=([A-Za-z0-9_-]{64})$/.exec(location.hash);if(!m)throw Error('Некорректный IDH в URL');return m[1];}
function syncUrl(){if(location.hash){const u=new URL(location.href);u.hash=head?'head='+head:'';history.replaceState(null,'',u.href);}}
function renderEntry(){
 stopApp();const host=$('entry-area');host.replaceChildren();if(!head)return;
 const {available}=db.entryInfo(store,head),p=makeElement('p');p.textContent=available?'Приложение доступно. Запуск только явно, в sandbox.':'Entry отсутствует или является обычным JSON-значением.';host.appendChild(p);
 if(available){
  const button=makeElement('button');button.textContent='Запустить приложение';button.id='launch-entry';host.appendChild(button);
  button.onclick=()=>{try{if(pendingCompact||editor.isOpen())return;needHead();if(confirm('Запустить JavaScript приложения в изолированном iframe? Доступ ко всей открытой БД.'))launch(db.entryLaunch(store,head));}catch(e){err(e);}};
 }
}
async function open(h){
 const compact=pendingCompact;clear();$('head').value=h||'';if(!h){update();notice('Пустой или приватный контейнер. Укажите IDH.');return;}
 if(compact){const waiting=context();await compact.done;if(!current(waiting))return;}
 const c=context();let v;try{v=await db.openDatabase(store,h);}catch(e){if(!current(c))return;throw e;}if(!current(c))return;report(v);
 if(v.status!=='complete'){notice(v.status+': '+v.code,true);return;}
 head=h;update();syncUrl();renderEntry();notice('БД проверена и открыта.');
}
async function openInitial(){let h;try{h=fragment()||db.storeInfo(store).head;}catch(e){clear();update();throw e;}await open(h);}
// Системный DOM, не iframe. Одновременно отображается одна операция;
// каждый JSON-фрагмент читается из того же opaque stage, по 4096 UTF-16.
function appendText(parent,tag,text,id){
 const e=makeElement(tag);if(id)e.id=id;e.textContent=text;parent.appendChild(e);return e;
}
function jsonView(parent,label,read,id,collapse){
 const details=makeElement('details');details.setAttribute('open','open');parent.appendChild(details);
 appendText(details,'summary',label);
 const pre=appendText(details,'pre','','tx-'+id);pre.className='diagnostic';
 const row=makeElement('div');row.className='row';details.appendChild(row);
 const status=appendText(row,'span','');status.className='meta';
 const prev=appendText(row,'button','← Фрагмент','tx-'+id+'-prev'),next=appendText(row,'button','Фрагмент →','tx-'+id+'-next');
 let offset=0,nextOffset=null,previousOffset=0;
 function render(){
  const v=read(offset);pre.textContent=v.present?v.text:'(значение отсутствует)';
  offset=v.offset;nextOffset=v.next;previousOffset=v.previous;status.textContent=v.present?(v.offset||v.next!==null?'Ограниченный просмотр: позиция '+v.offset+'; '+(v.next!==null?'есть продолжение':'конец JSON'):'Полное JSON-значение'):'Отсутствует (не null)';
  prev.disabled=offset===0;next.disabled=v.next===null;
 }
 prev.onclick=()=>{try{offset=previousOffset;render();}catch(e){abortPreview(e);}};
 next.onclick=()=>{try{if(nextOffset!==null){offset=nextOffset;render();}}catch(e){abortPreview(e);}};
 // Закрытое представление не означает пропущенные данные: первый фрагмент
 // уже точен, а summary явно сообщает о доступных деталях.
 render();if(nextOffset!==null){details.removeAttribute('open');details.firstChild.textContent=label+' (свёрнуто/сокращено; открыть детали)';}else if(collapse==='always')details.removeAttribute('open');
 return details;
}
function abortPreview(e){if(pendingPreview)pendingPreview.finish(false,e);}
function trustedPreview(stage,ctx){
 guard(ctx);const info=db.previewInfo(stage);
 // run/RPC удерживают busy до завершения edit; конкурентного preview нет.
 return new Promise((resolve,reject)=>{
  const box=makeElement('section');box.id='tx-preview';box.className='pane';box.setAttribute('role','dialog');box.setAttribute('aria-labelledby','tx-title');
  const finish=(ok,e)=>{
   // Отложенный обработчик старого окна не может закрыть новое окно.
   if(pendingPreview?.stage!==stage)return;pendingPreview=null;box.remove();
   if(!ok)db.cancel(stage);if(e)reject(e);else resolve(ok);
  };
  pendingPreview={stage,finish};
  try{
   appendText(box,'h2','Точный предпросмотр атомарной транзакции','tx-title');
   appendText(box,'button','Помощь','tx-help').onclick=toggleHelp;
   appendText(box,'p','Исходный IDH: '+info.sourceHead,'tx-source');
   appendText(box,'p','IDH кандидата: '+info.head,'tx-candidate');
   appendText(box,'p','Физическое хранилище: '+info.beforeBytes+' → '+info.afterBytes+' Б (Δ '+(info.deltaBytes>=0?'+':'')+info.deltaBytes+' Б)','tx-size');
   appendText(box,'p','Successor: '+info.slot+' — '+(info.occupied?'ЗАНЯТ; потребуется отдельное подтверждение перезаписи':'свободен'),'tx-occupied');
   appendText(box,'p','Замена корня: '+(info.rootReplacement?'ДА':'нет')+'; entry затронут: '+(info.entryTouched?'ДА':'нет')+'; итоговое изменение entry: '+(info.entryChanged?'ДА':'нет')+'; удаление/замена прежних данных: '+(info.deletion?'ДА':'нет'),'tx-flags');
   appendText(box,'p','Операции показаны в исходном порядке. old/new — значения по фактическому указателю до и после каждой фазы. У move сначала удаление, затем вставка; индексы массива относятся к данной фазе.');
   const nav=makeElement('div');nav.className='row';box.appendChild(nav);
   const prev=appendText(nav,'button','← Операция','tx-prev'),ordinal=appendText(nav,'span','','tx-ordinal'),next=appendText(nav,'button','Операция →','tx-next');
   const jump=makeElement('input');jump.type='number';jump.min='1';jump.max=String(info.operations);jump.id='tx-jump';jump.setAttribute('aria-label','Номер операции');nav.appendChild(jump);
   const go=appendText(nav,'button','Показать','tx-go'),body=makeElement('div');box.appendChild(body);
   let i=0;
   const view=(label,field,id,collapse=false,effect=0)=>jsonView(body,label,offset=>db.previewText(stage,i,field,offset,effect),id,collapse);
   function draw(){
    guard(ctx);const op=db.previewOperation(stage,i);body.replaceChildren();ordinal.textContent=(i+1)+' / '+info.operations;jump.value=String(i+1);prev.disabled=i===0;next.disabled=i===info.operations-1;
    appendText(body,'h2',op.op,'tx-op');view('path (точный JSON Pointer)','path','path');
    if(op.hasFrom)view('from (точный JSON Pointer)','from','from');
    if(op.root)appendText(body,'p','Логические документы: весь корень');
    else view('Логический документ назначения','document','document');
    if(op.hasFrom){if(op.sourceRoot)appendText(body,'p','Источник: весь корень');else view('Логический документ источника','sourceDocument','source-document');}
    for(let j=0;j<op.effects.length;j++){
     const e=op.effects[j],a=e.array;
     appendText(body,'p',(j+1)+'. '+e.role+' / '+e.kind+(a?' — индекс '+a.index+', длина массива '+a.before+' → '+a.after+(e.kind==='insert'?' (сдвиг вправо)':e.kind==='remove'?' (сдвиг влево)':''):''));
     view('old','old','old-'+j,false,j);view('new','new','new-'+j,false,j);
    }
    view('Полная операция (включая дополнительные поля)','operation','operation','always');
   }
   const safeDraw=()=>{try{draw();}catch(e){finish(false,e);}};
   prev.onclick=()=>{if(i>0){i--;safeDraw();}};next.onclick=()=>{if(i+1<info.operations){i++;safeDraw();}};
   go.onclick=()=>{const n=Number(jump.value);if(Number.isSafeInteger(n)&&n>=1&&n<=info.operations){i=n-1;safeDraw();}};
   draw();
   const actions=makeElement('div');actions.className='row';box.appendChild(actions);
   const yes=appendText(actions,'button','Подтвердить именно эту транзакцию','tx-confirm'),no=appendText(actions,'button','Отмена','tx-cancel');yes.className='primary';
   yes.onclick=()=>{try{guard(ctx);db.previewInfo(stage);finish(true);}catch(e){finish(false,e);}};
   no.onclick=()=>finish(false);
   if(editor.isOpen())document.body.appendChild(box);else document.querySelector('main').insertBefore(box,$('status').nextSibling);box.scrollIntoView({block:'start'});no.focus();
  }catch(e){finish(false,e);}
 });
}
async function edit(ops,ctx){
 needHead();guard(ctx);
 const prepared=db.preparePatch(ctx.store,ctx.head,ops,{preview:true});ops=null;
 const res=await prepared;
 let committed=false,changed=false;
 try{
  guard(ctx);checkSize(templateBytes+res.storeBytes);
  const info=db.previewInfo(res.stage);changed=info.entryChanged;
  if(!await trustedPreview(res.stage,ctx)){guard(ctx);throw Error('Отменено');}
  guard(ctx);db.previewInfo(res.stage);
  const overwrite=info.occupied;if(overwrite&&!confirm('ВНИМАНИЕ: successor '+info.slot+' занят. Перезапись может разрушить последующую историю всей БД и словаря. Подтвердить физическую перезапись?'))throw Error('Перезапись отменена');
  guard(ctx);head=db.commit(ctx.store,res.stage,{overwrite});committed=true;
 }finally{if(!committed)db.cancel(res.stage);}
 // Commit уже завершён. Ошибки отображения не изменяют результат RPC.
 try{update();syncUrl();notice('Записано. Сохраните контейнер.');}catch(e){notice('Записано; ошибка отображения: '+e.message,true);}
 return {head,changed};
}
async function create(raw=''){
 if(db.storeInfo(store).count)throw Error('Genesis только в новом пустом контейнере. Откройте чистый HTML/XML.');
 const c=context(),value=db.parseJson(raw.trim()?raw:'{"entry":null}');
 if(!confirm('Создать новую БД из JSON object?'))return;
 const res=await db.genesis(store,value,{publish:true});let ok=false;try{guard(c);checkSize(templateBytes+res.storeBytes);head=db.commit(store,res.stage);ok=true;}finally{if(!ok)db.cancel(res.stage);}
 update();syncUrl();renderEntry();notice('Genesis создан.');
}
function launch(entry){
 epoch++;db.invalidate(store);stopApp();$('entry-area').replaceChildren();const f=makeElement('iframe');f.title='Изолированное приложение';f.setAttribute('sandbox','allow-scripts');frame=f;let loads=0;
 const revoke=()=>{if(frame===f){epoch++;db.invalidate(store);stopApp();renderEntry();}};
 f.addEventListener('load',()=>{if(++loads>1)revoke();});
 listener=e=>{
  if(frame!==f||e.source!==f.contentWindow||e.data?.kind!=='html-dbms-ready'||e.ports.length!==1)return;
  window.removeEventListener('message',listener);listener=null;
  const port=e.ports[0],s={port,epoch};session=s;
  port.onmessage=async event=>{
   if(session!==s||s.epoch!==epoch)return;const m=event.data;
   if(m?.kind==='html-dbms-ack'&&s.closing===m.id){revoke();return;}
   if(m?.kind==='html-dbms-revoke'){revoke();return;}
   if(m?.kind==='html-dbms-error'){notice('entry: '+m.error,true);return;}
   if(m?.kind!=='html-dbms-rpc'||s.closing!==undefined)return;
   const reply=(ok,value)=>{if(session===s)port.postMessage({kind:'html-dbms-reply',id:m.id,ok,...(ok?{value}:{error:value})});};
   if(pendingRpc>=8){reply(false,'RESOURCE_LIMIT: RPC concurrency');return;}
   pendingRpc++;let writing=false,committedChange=false;
   try{
    needHead();const c=context(),p=m.payload||{};db.assertJson(p);
    if(m.method==='read'){if(typeof p.pointer!=='string')throw Error('Pointer required');reply(true,db.readState(store,head,p.pointer));}
    else if(m.method==='getHead')reply(true,head);
    else if(m.method==='patch'){
     if(busy)throw Error('Запись уже выполняется');busy=true;writing=true;
     const result=await edit(p.operations,c);
     // Перед отзывом сессии доставляем положительный ответ о состоявшемся commit.
     if(result.changed)s.closing=m.id;
     reply(true,{head:result.head});committedChange=result.changed;
    }else throw Error('Неизвестный RPC');
   }catch(e){reply(false,(e.code?e.code+': ':'')+e.message);}
   finally{pendingRpc--;if(writing)busy=false;if(committedChange&&session===s){setTimeout(()=>{if(session===s)revoke();},1000);}}
  };
  port.postMessage({kind:'html-dbms-start',source:entry.source,exportName:entry.export});
 };
 window.addEventListener('message',listener);f.srcdoc=SANDBOX_DOCUMENT;$('entry-area').appendChild(f);
}
async function containerText(file){checkSize(file.size);return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}
function readStoreFromDocument(raw){
 // XML declarations/entities/processing instructions могут иметь внешние эффекты.
 // Запрещаем их до парсинга, исключая буквальный текст внутри CDATA и комментариев.
 const xml=/^\s*(?:<\?xml\b|<html\b[^>]*\bxmlns\s*=)/i.test(raw);
 let scope;
 if(xml){
  const markup=raw.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g,'');
  if(/<!\s*(?:DOCTYPE|ENTITY)\b|<\?(?!xml\s)/i.test(markup))throw Error('Внешние XML декларации запрещены');
  const parsed=new DOMParser().parseFromString(raw,'application/xml');
  if(parsed.getElementsByTagName('parsererror').length||parsed.documentElement.localName!=='html'||parsed.documentElement.namespaceURI!==XHTML_NS)throw Error('Некорректный XML/XHTML контейнер');
  scope=parsed;
 }else{
  if(!/^\s*(?:<!doctype html\s*>|<html(?:\s|>))/i.test(raw))throw Error('Некорректный HTML контейнер');
  // Template отдельного HTML-документа инертен: не активирует custom elements, скрипты,
  // iframe и загрузку изображений. Это применимо и из XML-контейнера.
  const inert=document.implementation.createHTMLDocument(''),template=inert.createElement('template');
  template.innerHTML=raw;scope=template.content;
 }
 const nodes=[],pending=[scope];let templates=0;
 while(pending.length){const tree=pending.pop();for(const node of tree.querySelectorAll('[id="db-store"]')){nodes.push(node);if(nodes.length>1)throw Error('Не найден единственный валидный db-store');}for(const t of tree.querySelectorAll('template'))if(t.content){if(++templates>10000)throw Error('Слишком много вложенных template');pending.push(t.content);}}
 if(nodes.length!==1||nodes[0].localName!=='script'||nodes[0].namespaceURI!==XHTML_NS||nodes[0].getAttribute('type')!=='application/json'||nodes[0].hasAttribute('src')||nodes[0].children.length)throw Error('Не найден единственный валидный db-store');
 return db.parseStore(nodes[0].textContent);
}
// В HTML преобразуется чистый XHTML-шаблон, а не рабочий DOM.
function htmlSerialize(node){if(node.nodeType===3||node.nodeType===4)return node.textContent.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');if(node.nodeType===8)return '<!--'+node.data+'-->';if(node.nodeType!==1)return '';const tag=node.localName;const attrs=Array.from(node.attributes).filter(a=>a.name!=='xmlns').map(a=>' '+a.name+'="'+a.value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')+'"').join('');const start='<'+tag+attrs+'>';if(/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag))return start;const content=tag==='script'?node.textContent.replace(/<\/script/gi,'<\\/script'):tag==='style'?node.textContent:Array.from(node.childNodes).map(htmlSerialize).join('');return start+content+'</'+tag+'>';}
function exportDocument(data,asXML=XML_CONTAINER){
  const doc=exportTemplate.cloneNode(true);
  const storeNode=doc.querySelector('#db-store');
  // Сериализатор получает textContent физического хранилища в чистой копии;
  // iframe, вывод диагностики и расшифрованный DOM не попадают в файл.
  storeNode.textContent=JSON.stringify(data).replace(/</g,'\\u003c')
    .replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  if(asXML){
    const xml='<?xml version="1.0" encoding="UTF-8"?>\n'+new XMLSerializer().serializeToString(doc);
    // Повторный парсинг: некорректный XML не экспортируется.
    const parsed=new DOMParser().parseFromString(xml,'application/xml');
    if(parsed.getElementsByTagName('parsererror').length)throw Error('Экспорт XML некорректен');
    return xml;
  }
  return '<!doctype html>\n'+(XML_CONTAINER?htmlSerialize(doc):doc.outerHTML);
}

function save(site=false){
 if(editor.isOpen()&&!editor.close())return;
 checkSize(templateBytes+db.storeInfo(store).bytes);const data=db.snapshot(store);if(site)data.head=null;const output=exportDocument(data,XML_CONTAINER&&!site);checkSize(output.length);const blob=new Blob([output],{type:XML_CONTAINER&&!site?'application/xml':'text/html'});checkSize(blob.size);
 const url=URL.createObjectURL(blob),a=makeElement('a');a.href=url;a.download=site?'index.html':'html_dbms_5_saved.'+(XML_CONTAINER?'xml':'html');document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);notice('Сохранена новая автономная копия.');
}

function abortCompact(){if(pendingCompact)pendingCompact.abort();}
async function compactCopy(){
 needHead();
 if(editor.isOpen()&&!editor.close())return;
 if(frame){
  if(!confirm('Остановить приложение и отозвать его RPC-сессию?'))return;
  epoch++;db.invalidate(store);stopApp();renderEntry();
 }
 const ctx=context(),box=makeElement('section');box.id='compact-preview';box.className='pane';box.setAttribute('role','dialog');box.setAttribute('aria-labelledby','compact-title');
 appendText(box,'h2','Компактифицировать и сохранить копию','compact-title');
 appendText(box,'p','По умолчанию IDH не публикуется. Публикация открывает доступ ко всей БД. Непубликация не отзывает доступ у прежних держателей того же IDH.');
 const priv=appendText(box,'button','Приватная копия','compact-private'),pub=appendText(box,'button','Опубликовать IDH в копии','compact-public'),no=appendText(box,'button','Отмена','compact-cancel');
 let candidate=null,blob=null,url=null,cancelled=false,delivering=false,resolveChoice,resolveConfirm,settled;
 const choice=new Promise(resolve=>{resolveChoice=resolve;});
 const control={done:new Promise(resolve=>{settled=resolve;}),abort:()=>{if(delivering)return;cancelled=true;box.remove();resolveChoice(null);if(resolveConfirm)resolveConfirm(false);}};
 pendingCompact=control;
 const check=()=>{guard(ctx);if(cancelled||pendingCompact!==control)throw Object.assign(Error('Компактификация отменена'),{code:'STALE_TRANSACTION'});};
 try{
  priv.onclick=()=>resolveChoice(false);pub.onclick=()=>resolveChoice(true);no.onclick=control.abort;
  document.querySelector('main').insertBefore(box,$('status').nextSibling);priv.focus();
  const publish=await choice;if(publish===null)return;check();
  priv.remove();pub.remove();appendText(box,'p','Подготовка и проверка копии…','compact-progress');
  const res=await db.prepareCompact(ctx.store,ctx.head,{publish,guard:check});candidate=res.candidate;check();
  const data=db.compactExport(candidate,{format:XML_CONTAINER?'xml':'html',templateBytes:compactTemplateBytes,templateNodes:compactTemplateNodes});
  checkSize(data.expectedBytes);check();
  blob=new Blob([exportDocument(data.data)],{type:XML_CONTAINER?'application/xml':'text/html'});
  if(blob.size!==data.expectedBytes)throw Object.assign(Error('Размер компактной копии не совпадает'),{code:'COMPACTION_MISMATCH'});
  check();const i=db.compactInfo(candidate);
  $('compact-progress').remove();
  appendText(box,'p','Исходный IDH: '+i.sourceHead,'compact-source');
  appendText(box,'p','Новый IDH: '+i.head,'compact-head');
  appendText(box,'p','Публикация источника: '+(i.sourcePublication||'нет')+'; копии: '+(i.publication||'нет'),'compact-publication');
  appendText(box,'p','События выбранной истории: '+i.events+' → 1; не перенесено: '+(i.events-1)+'; физических записей: '+i.count+' → 1; полей корня: '+i.documents,'compact-count');
  const delta=i.deltaBytes,sign=(delta>=0?'+':'')+delta;
  appendText(box,'p','Store: '+i.beforeBytes+' → '+i.afterBytes+' Б (Δ '+sign+' Б)','compact-store-size');
  appendText(box,'p','Нормализованный экспорт текущего формата (не размер исходного файла): '+(compactTemplateBytes+i.beforeBytes)+' → '+blob.size+' Б (Δ '+sign+' Б)','compact-size');
  appendText(box,'p','История не переносится в копию. Исходная БД и файл остаются неизменными. Старые anchors в копии не гарантируются. Размер может увеличиться; IDH может совпасть.');
  appendText(box,'p','Сохраните новый IDH отдельно. Непубликация не отзывает доступ: если IDH совпадает, прежние держатели IDH сохраняют доступ к копии.','compact-access');
  appendText(box,'p',i.head===i.sourceHead?'IDH совпадает с выбранным исходным':'IDH отличается от выбранного исходного','compact-same');
  appendText(box,'button','Показать IDH для копирования','compact-copy-id').onclick=()=>{try{check();prompt('Сохраните IDH компактной копии',i.head);}catch(e){control.abort();}};
  const yes=appendText(box,'button','Скачать компактную копию','compact-confirm');yes.className='primary';
  const accepted=new Promise(resolve=>{resolveConfirm=resolve;yes.onclick=()=>resolve(true);});no.focus();
  if(!await accepted)return;check();db.finishCompact(candidate,blob.size);
  delivering=true;
  url=URL.createObjectURL(blob);const a=makeElement('a');a.href=url;a.download='html_dbms_5_compact.'+(XML_CONTAINER?'xml':'html');document.body.appendChild(a);
  try{a.click();}catch(e){a.remove();throw e;}
  try{a.remove();box.remove();notice('Загрузка компактной копии инициирована. Сохраните IDH: '+i.head);}catch(e){console.error('Compact download initiated',e);}
  await new Promise(resolve=>setTimeout(resolve,2000));
 }finally{
  try{if(url)URL.revokeObjectURL(url);}finally{
   blob=null;box.remove();if(candidate)db.cancelCompact(candidate);
   pendingCompact=null;settled();
  }
 }
}

function toggle(which){for(const n of ['info','validation']){const p=$(n+'-panel');p.hidden=n!==which||!p.hidden;}}
let helpTrigger=null;
function toggleHelp(e){
 const panel=$('help-panel');
 if(panel.hidden){helpTrigger=e.currentTarget;panel.hidden=false;$('help-close').focus();}
 else{panel.hidden=true;helpTrigger.focus();helpTrigger=null;}
}
async function init(){
 $('help-panel').hidden=true;
 const node=$('db-store');store=db.parseStore(node.textContent);node.textContent='';
 exportTemplate=document.documentElement.cloneNode(true);
 compactTemplateBytes=new Blob([exportDocument({},XML_CONTAINER)]).size-2;
 templateBytes=Math.max(compactTemplateBytes,new Blob([exportDocument({},false)]).size-2);
 compactTemplateNodes=1;const walker=document.createTreeWalker(exportTemplate,NodeFilter.SHOW_ALL);while(walker.nextNode())compactTemplateNodes++;
 checkSize(templateBytes+db.storeInfo(store).bytes);await openInitial();
}
function exportValue(pointer,c){
 guard(c);needHead();const text=db.readText(store,head,pointer,true),url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'})),a=makeElement('a');a.href=url;a.download='document.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function applyFromEditor(P,c){
 if(busy)throw Error('Запись уже выполняется');busy=true;
 try{const r=await edit(P,c);if(r.changed)renderEntry();}catch(e){if(e.code!=='STALE_TRANSACTION'||c.epoch===epoch)err(e);throw e;}finally{busy=false;}
}
const editor=createJsonEditor(db,$,makeElement,{
 guard,error:err,context,diagnosis:()=>lastReport,canCreate:()=>!!store&&db.storeInfo(store).count===0,
 visible:v=>{document.querySelector('header').inert=v;document.querySelector('main').inert=v;document.body.classList.toggle('editor-open',v);},
 focus:()=>$('editor-toggle').focus(),
 apply:applyFromEditor,open:h=>open(h),create:raw=>run(()=>create(raw)),save:()=>run(()=>save()),exportValue:(p,c)=>run(()=>exportValue(p,c))
});
async function openEditor(mode='data'){
 if(!store)throw Error('Контейнер не загружен');
 if(frame){
  if(!confirm('Остановить приложение и отозвать его RPC-сессию?'))return;
  epoch++;db.invalidate(store);stopApp();renderEntry();
 }
 await editor.open(context(),mode);
}
$('help-toggle').onclick=$('ed-help').onclick=$('help-close').onclick=toggleHelp;
$('editor-toggle').onclick=()=>run(()=>openEditor());
$('new-db').onclick=()=>run(()=>create());
$('open-head').onclick=()=>open($('head').value).catch(err);
$('head').addEventListener('input',()=>{editor.reset();epoch++;if(store)db.invalidate(store);stopApp();});
$('save').onclick=()=>run(save);
$('compact').onclick=()=>{if(!pendingRpc)run(compactCopy);};
$('publish-site').onclick=()=>run(()=>save(true));
$('import').onclick=()=>$('input-html').click();
$('input-html').onchange=()=>run(async()=>{const f=$('input-html').files[0];if(!f)return;const c=context();try{const raw=await containerText(f);guard(c);const candidate=readStoreFromDocument(raw);checkSize(templateBytes+db.storeInfo(candidate).bytes);clear();store=candidate;await openInitial();}finally{$('input-html').value='';}});
$('publish').onclick=()=>run(()=>{if(editor.isOpen()&&!editor.close())return;needHead();if(confirm('Опубликовать IDH (доступ ко всей БД и истории)?')){const i=db.storeInfo(store);checkSize(templateBytes+i.bytes+(i.head===null?62:0));db.publish(store,head);update();}});
$('hide-head').onclick=()=>run(()=>{if(editor.isOpen()&&!editor.close())return;if(confirm('Снять публикацию? Сохраните IDH.')){db.unpublish(store);update();}});
$('copy-head').onclick=()=>run(async()=>{needHead();try{await navigator.clipboard.writeText(head);}catch{prompt('IDH',head);}});
$('copy-link').onclick=()=>run(async()=>{needHead();const u=new URL(location.href);u.hash='head='+head;try{await navigator.clipboard.writeText(u.href);}catch{prompt('Ссылка',u.href);}});
async function verifySelected(opts={}){const c=context();try{const v=await db.verifyDatabase(store,$('head').value,{...opts,guard:()=>guard(c)});if(current(c))report(v);}catch(e){if(current(c))throw e;}}
$('verify').onclick=()=>run(()=>verifySelected());
$('verify-anchor').onclick=()=>run(()=>verifySelected({anchorHead:$('anchor').value}));
$('verify-file').onclick=()=>run(async()=>{const f=$('external').files[0];if(!f)throw Error('Выберите файл');const c=context(),other=readStoreFromDocument(await containerText(f));guard(c);try{const v=await db.verifyDatabase(other,$('head').value,{owner:store,guard:()=>guard(c)});if(current(c))report(v);}catch(e){if(current(c))throw e;}});
$('recover').onclick=()=>run(async()=>{const source=$('head').value,recovery=$('recovery-head').value,c=context();const diagnosis=await db.verifyDatabase(store,source,{guard:()=>guard(c)});guard(c);report(diagnosis);if(diagnosis.status!=='broken'||!diagnosis.authenticatedDescendants)throw Object.assign(Error('Нет доказанного повреждённого хвоста: '+(diagnosis.code||diagnosis.status)),{code:'RECOVERY_DENIED'});if(!confirm('Удалить только аутентифицированных потомков доказанной границы? Изменённый граничный слот и прочие недостижимые записи сохранятся.'))return;guard(c);const result=await db.recover(store,source,recovery,{confirm:true,guard:()=>guard(c)});await open(result.head);report(result);});
$('info-toggle').onclick=()=>toggle('info');
$('validation-toggle').onclick=()=>toggle('validation');
$('debug-toggle').onclick=()=>run(()=>openEditor('debug'));
window.addEventListener('hashchange',()=>{epoch++;stopApp();openInitial().catch(err);});
init().catch(err);
})();
