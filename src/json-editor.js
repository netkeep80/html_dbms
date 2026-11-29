/* Единый доверенный JSON renderer/controller #60. Без физических полномочий. */
function createJsonEditor(db,$,element,host){
 'use strict';
 let ctx=null,view=null,root=null,selected=null,history=null,draft=null,mode='data',source='data',generation=0,working=false,clipboard=null,branch=null,offset=0,events=null,query='',matches=null,anchor=null,selectedEvent=null,textEdit=null;
 let known=new Set(),pageNodes=[],documentNodes=[],trail=[];
 const panel=$('json-editor'),tree=$('ed-tree'),docs=$('ed-documents'),props=$('ed-properties'),message=$('ed-message');
 const container=t=>t==='array'||t==='object';
 const add=(parent,tag,text,id)=>{const e=element(tag);if(id)e.id=id;if(text!==null)e.textContent=text;parent.appendChild(e);return e;};
 const button=(parent,text,fn,id)=>{const b=add(parent,'button',text,id),g=generation,v=view;b.onclick=()=>{if(b.isConnected&&!b.disabled&&g===generation&&v===view)action(fn);};return b;};
 const fail=e=>{message.textContent=(e.code?e.code+': ':'')+e.message;host.error(e);};
 function check(g=generation){if(g!==generation||!ctx)throw Object.assign(Error('Контекст редактора изменился'),{code:'STALE_TRANSACTION'});host.guard(ctx);}
 async function action(fn){if(working)return;working=true;const g=generation;try{check(g);await fn();}catch(e){if(g===generation)fail(e);}finally{if(g===generation){working=false;if(!panel.hidden&&!panel.inert&&!panel.contains(panel.ownerDocument.activeElement))$('ed-close').focus();}}}
 function clearDom(){tree.replaceChildren();docs.replaceChildren();props.replaceChildren();$('patch-text').value='';$('ed-search').value='';$('ed-pointer').value='';$('ed-location').textContent='';message.textContent='';}
 function releaseView(){textEdit=null;tree.inert=false;docs.inert=false;tree.replaceChildren();props.replaceChildren();if(view)db.endView(view);view=null;root=null;selected=null;branch=null;matches=null;offset=0;known.clear();pageNodes=[];documentNodes=[];trail=[];}
 function release(){releaseView();if(history)db.endHistory(history);history=null;events=null;anchor=null;selectedEvent=null;if(draft)db.discardDraft(draft);draft=null;clipboard=null;query='';}
 function reset(){generation++;working=false;release();ctx=null;clearDom();panel.hidden=true;panel.inert=false;host.visible(false);}
 function dirty(){return draft!==null&&(db.draftInfo(draft).operations>0||$('patch-text').value.length!==0||textEdit!==null);}
 function allowDiscard(){return !dirty()||confirm('Отбросить несохранённый черновик? Отмена сохранит черновик.');}
 function close(){if(!allowDiscard())return false;reset();host.focus();return true;}
 function path(node){return db.nodePointer(view,node);}
 function nav(parent,prev,next,read){
  const row=add(parent,'div',null);row.className='row';
  // button() rejects disabled or detached controls before invoking their actions.
  const p=button(row,'←',()=>read(prev));p.disabled=prev===null;
  const n=button(row,'→',()=>read(next));n.disabled=next===null;
 }
 function info(node,detail=false){return db.nodeInfo(view,node,detail);}
 function describe(node){const n=info(node);return (n.key?JSON.stringify(n.key.text)+(n.key.truncated?'…':''):'Корень')+' · '+n.type+(container(n.type)?'':': '+n.summary.text+(n.summary.truncated?'…':''));}
 function renderControls(){
  const writable=mode==='data'&&!!ctx.head;
  $('ed-edit').disabled=!writable||!!draft;
  $('ed-apply').disabled=!draft||textEdit!==null||db.draftInfo(draft).operations===0;
  $('ed-discard').disabled=!draft;
  $('ed-actions').hidden=!draft;
  $('ed-genesis').hidden=mode!=='data'||!host.canCreate();
  $('ed-raw').hidden=!!textEdit||(!draft&&$('ed-genesis').hidden);
  tree.inert=!!textEdit;docs.inert=!!textEdit;
  $('ed-find').disabled=!view||!!textEdit;$('ed-read').disabled=!writable||!view||!!textEdit;$('ed-stop').disabled=!view||!!textEdit;
  $('ed-export').disabled=!writable||!!draft||!selected;
  $('ed-mode').value=mode;
  $('ed-location').textContent=(ctx.head||'Нет выбранного IDH')+' · '+(draft?'Черновик: '+db.draftInfo(draft).operations+' операций':'Только чтение');
 }
 function renew(pointer='',removed=false){
  docs.replaceChildren();releaseView();const r=db.beginView(ctx.store,ctx.head,draft);view=r.view;root=r.root;source=r.source;known.add(root);selected=root;
  let failure=null;
  // RFC6901 separators are literal slashes; escaped token slashes are ~1.
  // After a successful append, try the nearest surviving ancestor, at most 32.
  while(pointer!==''){
   try{selected=db.resolvePointer(view,pointer);break;}
   catch(e){if(!removed||e.code!=='INVALID_POINTER'){failure=e;break;}pointer=pointer.slice(0,pointer.lastIndexOf('/'));}
  }
  known.add(selected);branch=container(info(selected).type)?selected:root;trail=branch===root?[]:[root];offset=0;draw();
  // A rejected pointer keeps a usable root view. A removed draft selection
  // is expected after a successful append and needs no error notice.
  if(failure)throw failure;
 }
 function select(node){selected=node;drawProperties();prune();}
 function exactText(node,field='value'){
  const pre=add(props,'pre','', 'value');pre.className='diagnostic';let page;
  const row=add(props,'div',null);row.className='row';
  const prev=button(row,'← Фрагмент',()=>render(page.previous),'ed-text-prev'),next=button(row,'Фрагмент →',()=>render(page.next),'ed-text-next');
  const label=add(row,'span','');
  function render(at){page=db.viewTextPage(view,node,field,at);pre.textContent=page.text;prev.disabled=page.offset===0;next.disabled=page.next===null;label.textContent='Позиция '+page.offset+(page.next===null?' · конец':' · продолжение');}
  render(0);
 }
 function drawProperties(){
  // All property rendering entry points hold a selected node after cancelling search.
  props.replaceChildren();
  const n=info(selected,true);add(props,'h3','Свойства');add(props,'p',n.type+' · '+n.count);
  const short=db.nodePointer(view,selected,true);
  add(props,'p',(source==='data'?'JSON Pointer: ':'Путь представления: ')+(short||'(корень)'));
  button(props,'Копировать путь',async()=>{const p=path(selected);try{await navigator.clipboard.writeText(p);}catch{prompt('Точный путь',p);}});
  if(n.key?.truncated)button(props,'Точный ключ',()=>{props.replaceChildren();exactText(selected,'key');});
  button(props,'Точный JSON',()=>{props.replaceChildren();exactText(selected);button(props,'К свойствам',drawProperties);},'ed-exact');
  if(draft&&source==='data'){
   button(props,'Изменить JSON / тип',editText,'ed-edit-value');
   if(container(n.type))button(props,'Добавить',()=>{const raw=prompt('Строгий JSON нового значения','null');if(raw===null)return;const key=prompt(n.type==='array'?'Индекс или -':'Имя поля',n.type==='array'?'-':'');if(key===null)return;addValue(path(selected)+'/'+db.escapePtr(key),raw,n.type==='object');});
   if(n.depth!==0){
    button(props,'Удалить',()=>{if(confirm('Удалить выбранный узел из черновика?')){const p=path(selected);db.admitDraftInput(draft,6*p.length+128);append(JSON.stringify([{op:'remove',path:p}]));}});
    button(props,'Переименовать / переместить',()=>moveNode(path(selected)));
   }
   button(props,'Копировать поддерево',()=>{clipboard=null;db.clearDraftClipboard(draft);clipboard=db.viewReadText(view,selected,true);message.textContent='Поддерево скопировано локально.';});
   button(props,'Вставить поддерево',()=>{if(clipboard===null)throw Error('Буфер пуст');const destination=prompt('JSON Pointer назначения',path(selected));if(destination!==null){const slash=destination.lastIndexOf('/');if(slash<0)throw Error('Вставка требует путь дочернего узла');const p=db.resolvePointer(view,destination.slice(0,slash)),t=info(p).type;db.releaseNode(view,p);addValue(destination,clipboard,t==='object');}});
  }
  renderControls();
 }
 function editText(){
  if($('patch-text').value.length&&!confirm('Отбросить не добавленный в draft текст Patch?'))return;
  const n=info(selected),raw=db.viewReadText(view,selected);
  $('patch-text').value='';props.replaceChildren();
  const type=add(props,'select',null,'ed-type');
  const defaults={null:'null',boolean:'false',number:'0',string:'""',array:'[]',object:'{}'};
  for(const name of Object.keys(defaults)){const o=add(type,'option',name);o.value=name;}
  type.value=n.type;const area=add(props,'textarea',null,'ed-value-text');area.rows=12;area.maxLength=8388608;area.spellcheck=false;area.value=raw;textEdit=area;
  type.onchange=()=>{if(textEdit===area&&type.isConnected)area.value=defaults[type.value];};
  button(props,'Добавить изменение в draft',()=>appendValue('replace',path(selected),area.value),'ed-value-append');
  button(props,'Отмена изменения',()=>{textEdit=null;drawProperties();});
  renderControls();area.focus();
 }
 function appendValue(op,p,raw){
  db.admitDraftInput(draft,6*p.length+raw.length+128);
  append('[{"op":'+JSON.stringify(op)+',"path":'+JSON.stringify(p)+',"value":'+raw+'}]');
 }
 function moveNode(pointer){
  const parent=pointer.slice(0,pointer.lastIndexOf('/')),p=db.resolvePointer(view,parent),n=info(p);db.releaseNode(view,p);
  const key=prompt(n.type==='array'?'Итоговый индекс после удаления':'Новое имя поля');if(key===null)return;
  const dest=parent+'/'+db.escapePtr(key);if(dest===pointer)return;
  db.admitDraftInput(draft,6*(pointer.length+dest.length)+128);
  if(n.type==='object'&&exists(dest)&&!confirm('Поле существует. Заменить?'))return;
  append(JSON.stringify([{op:'move',from:pointer,path:dest}]));
 }
 function exists(pointer){try{const n=db.resolvePointer(view,pointer);db.releaseNode(view,n);return true;}catch(e){if(e.code==='INVALID_POINTER')return false;throw e;}}
 function addValue(pointer,raw,conflict){if(conflict&&exists(pointer)&&!confirm('Поле существует. Заменить?'))return;appendValue('add',pointer,raw);}
 function append(raw){
  if(!draft)throw Error('Сначала включите редактирование');
  check();if(view&&matches){db.cancelRead(view);matches=null;drawTree();drawProperties();}
  // The draft reserves its view before creation and every successful append.
  const old=path(selected);db.appendDraft(draft,raw);
  // Старый view аннулирован ядром. Не удерживаем closures/DOM старого дерева.
  tree.replaceChildren();docs.replaceChildren();props.replaceChildren();$('patch-text').value='';textEdit=null;tree.inert=false;docs.inert=false;view=null;root=null;branch=null;selected=null;matches=null;known.clear();pageNodes=[];documentNodes=[];trail=[];
  renew(old,true);
 }
 function row(parent,node,expand){
  const r=add(parent,'div',null);r.className='ed-row';
  button(r,describe(node),()=>select(node));
  if(expand&&container(info(node).type))button(r,'▸',()=>browse(node,0));
 }
 function prune(){
  const keep=new Set([root,branch,selected,...trail,...pageNodes,...documentNodes]);
  for(const n of known)if(!keep.has(n)){db.releaseNode(view,n);known.delete(n);}
 }
 function leaveSearch(){
  if(matches){db.cancelRead(view);matches=null;message.textContent='Поиск отменён';}
 }
 function browse(node,at){
  leaveSearch();
  if(node!==branch){
   if(node===root)trail=[];
   else if(trail.includes(node))trail=trail.slice(0,trail.indexOf(node));
   else if(pageNodes.includes(node))trail.push(branch);
   else trail=[root];
  }
  branch=node;offset=at;selected=node;drawTree();drawProperties();prune();
 }
 function drawTree(){
  tree.replaceChildren();pageNodes=[];prune();
  add(tree,'h3','Дерево JSON');
  for(const n of trail)button(tree,'↳ '+describe(n),()=>browse(n,0));
  row(tree,branch,false);
  const n=info(branch);
  if(container(n.type)){
   const p=db.children(view,branch,offset);pageNodes=p.items;
   for(const child of p.items){known.add(child);row(tree,child,true);}
   nav(tree,offset===0?null:p.previous,p.next,x=>browse(branch,x));
  }
  if(branch!==root)button(tree,'К корню',()=>browse(root,0));
 }
 function drawDocuments(at=0){
  if(matches){leaveSearch();drawTree();drawProperties();}
  docs.replaceChildren();documentNodes=[];prune();
  add(docs,'h3','Документы');button(docs,'Вся БД',()=>browse(root,0));
  const p=db.children(view,root,at);documentNodes=p.items;
  for(const n of p.items){known.add(n);button(docs,describe(n),()=>browse(n,0));}
  nav(docs,at===0?null:p.previous,p.next,drawDocuments);
 }
 function draw(){if(source==='data')drawDocuments();drawTree();drawProperties();renderControls();}
 async function historyMode(){
  const g=generation;
  if(!ctx.head){const d=db.beginDiagnostic(ctx.store,host.diagnosis());view=d.view;root=d.root;source=d.source;branch=root;selected=root;known.add(root);draw();return;}
  const h=await db.historyOpen(ctx.store,ctx.head,{guard:()=>check(g)});check(g);
  if(!h.history){message.textContent=h.report.status+': '+h.report.code;const d=db.beginDiagnostic(ctx.store,h.report);view=d.view;root=d.root;source=d.source;branch=root;selected=root;known.add(root);draw();return;}
  history=h.history;anchor=ctx.head;events=db.historyPage(history,Math.floor((h.count-1)/64)*64);await selectEvent(events.items.at(-1));
 }
 async function selectEvent(event){
  releaseView();docs.replaceChildren();selectedEvent=event;const g=generation;
  const r=await db.historyEvent(history,event.ordinal,mode,{guard:()=>check(g)});check(g);
  if(r.detailStatus!=='complete'){message.textContent='Детализация: '+r.detailStatus+'; '+(r.size?r.code+': payload '+r.size.payloadBytes+' Б, M '+r.size.messageBytes+' Б, nodes '+r.size.nodes:'replay '+r.report.status+': '+r.report.code)+'; выбранная БД не изменена.';drawEvents();renderControls();return;}
  view=r.view;root=r.root;source=r.source;branch=root;selected=root;known.add(root);draw();drawEvents();
 }
 function drawEvents(){
  docs.replaceChildren();add(docs,'h3','События');
  for(const e of events.items)button(docs,e.ordinal+' · '+e.kind+' · '+(e.timestamp||'genesis'),()=>selectEvent(e));
  nav(docs,events.offset===0?null:events.previous,events.next,at=>{events=db.historyPage(history,at);drawEvents();});
  // drawEvents is entered only from a selected history event or its live pager.
  button(docs,'Открыть снимок всей БД',async()=>{const h=selectedEvent.head;reset();await host.open(h);});
  button(docs,'Снимок anchor',async()=>{const h=anchor;reset();await host.open(h);});
 }
 async function switchMode(next){
  if(!allowDiscard()){$('ed-mode').value=mode;return;}
  release();clearDom();mode=next;source=next;renderControls();
  if(mode==='data'&&ctx.head)renew();else if(mode!=='data')await historyMode();
  else message.textContent='Новая БД: введите JSON object или используйте genesis по умолчанию.';
 }
 async function open(c,initial){
  reset();ctx=c;mode=initial;source=initial;panel.hidden=false;host.visible(true);$('ed-close').focus();
  await action(()=>switchMode(initial));
 }
 function begin(){if(!confirm('Редактировать выбранный IDH? При исторической версии возможна отдельная перезапись successor.'))return;releaseView();draft=db.beginDraft(ctx.store,ctx.head);renew();}
 async function apply(){
  if(!confirm('Применить черновик? Отмена последующего preview завершит его без записи.'))return;
  check();const c=ctx,P=db.takeDraft(draft),g=generation;draft=null;view=null;release();clearDom();panel.inert=true;
  try{await host.apply(P,c);}finally{if(g===generation){panel.inert=false;ctx=host.context();mode='data';source='data';if(ctx.field!==ctx.head)reset();else renew();}}
 }
 async function search(more=false){
  const g=generation;if(!more)query=$('ed-search').value;
  // Список предыдущих результатов не сохраняет значения, только opaque handles.
  let r;try{r=await db.searchView(view,query,more);}catch(e){if(g===generation&&e.code==='STALE_TRANSACTION'){drawTree();drawProperties();message.textContent='Поиск отменён';return;}throw e;}check(g);matches=r;tree.replaceChildren();props.replaceChildren();add(tree,'h3','Результаты поиска');
  for(const n of r.items)button(tree,describe(n),()=>{db.cancelRead(view,n);matches=null;known.add(n);trail=[root];selected=n;branch=n;offset=0;drawTree();drawProperties();});
  message.textContent=r.items.length+' результатов; '+(r.limited?'бюджет исчерпан':r.reachedEnd?'поиск завершён':'есть продолжение');
  if(!r.limited&&!r.reachedEnd)button(tree,'Следующие результаты',()=>search(true));
 }
 $('ed-close').onclick=()=>{if(!panel.inert)close();};
 $('ed-mode').onchange=()=>action(()=>switchMode($('ed-mode').value));
 $('ed-edit').onclick=()=>action(begin);$('ed-discard').onclick=()=>action(()=>switchMode('data'));
 $('ed-append').onclick=()=>action(()=>append($('patch-text').value));
 $('ed-apply').onclick=()=>action(apply);
 $('ed-find').onclick=()=>action(()=>search());
 $('ed-stop').onclick=()=>{if(view){db.cancelRead(view);matches=null;if(!working)action(()=>{drawTree();drawProperties();message.textContent='Поиск отменён';});}};
 $('ed-read').onclick=()=>action(()=>{if(source!=='data')throw Error('Только DB Pointer');renew($('ed-pointer').value);});
 $('ed-export').onclick=()=>action(async()=>{if(!draft&&source==='data'&&selected&&confirm('Экспортировать точный незашифрованный JSON?')){const p=path(selected),c=ctx;reset();await host.exportValue(p,c);}});
 $('ed-import').onclick=()=>{if(draft&&!working)$('json-file').click();};
 $('json-file').onchange=()=>action(async()=>{
  const file=$('json-file').files[0];try{if(!file)return;if(!draft)throw Error('Сначала включите редактирование');const g=generation;
   // RECORD and the current aggregate draft reserve, not the text-mode cap.
   // The 6*units transient bound covers file bytes plus decoded text; append
   // separately admits the eventual escaped pointer and Patch wrapper.
   db.admitDraftInput(draft,file.size);
   const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());check(g);
   const name=prompt('Имя логического документа',file.name.replace(/\.json$/i,''));if(name!==null)addValue('/'+db.escapePtr(name),raw,true);
  }finally{$('json-file').value='';}
 });
 $('ed-genesis').onclick=()=>action(async()=>{const raw=$('patch-text').value;reset();await host.create(raw);});
 $('ed-save').onclick=()=>action(async()=>{if(!allowDiscard())return;reset();await host.save();});
 panel.ownerDocument.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden&&!panel.inert){e.preventDefault();close();}});
 return {open,close,reset,isOpen:()=>!panel.hidden,dirty};
}
