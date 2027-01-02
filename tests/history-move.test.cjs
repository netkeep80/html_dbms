'use strict';
const assert=require('node:assert/strict'),db=require('../src/core-node.cjs');
const marker='html-dbms:history-move';
(async()=>{
 const s=db.newStore(),start={a:{'x/~':1},arr:[1,2],entry:null};
 const h0=db.commit(s,(await db.genesis(s,start,{publish:true})).stage);
 const states=[start],ids=[h0];let h=h0;
 async function append(P){h=db.commit(s,(await db.preparePatch(s,h,P)).stage);ids.push(h);states.push(db.readState(s,h));return h;}
 async function move(direction,expected,target){
  const before=db.snapshot(s),count=db.storeInfo(s).count;
  const r=await db.prepareHistoryMove(s,h,direction);
  assert.equal(r.target,target);assert.equal(r.occupied,false);
  assert.deepEqual(db.snapshot(s),before);
  assert.equal(db.previewInfo(r.stage).occupied,false);
  h=db.commit(s,r.stage);
  assert.deepEqual(db.readState(s,h),expected);
  assert.equal(db.storeInfo(s).count,count+1);
  const after=db.snapshot(s);
  for(const [k,v] of Object.entries(before.records))assert.equal(after.records[k],v);
  assert.equal((await db.verifyDatabase(s,h)).status,'complete');
 }
 await assert.rejects(db.prepareHistoryMove(s,h,'undo'),{code:'NO_HISTORY_MOVE'});
 await assert.rejects(db.prepareHistoryMove(s,h,'wrong'),{code:'INVALID_HISTORY_MOVE'});
 await append([{op:'replace',path:'/a/x~1~0',value:2},{op:'add',path:'/a/__proto__',value:{nested:true}},{op:'move',from:'/arr/0',path:'/arr/1'}]);
 await append([{op:'remove',path:'/entry'},{op:'copy',from:'/a',path:'/other'}]);
 const before=db.snapshot(s),cancel=await db.prepareHistoryMove(s,h,'undo');
 db.cancel(cancel.stage);assert.deepEqual(db.snapshot(s),before);
 await move('undo',states[1],ids[1]);await move('undo',states[0],h0);
 await assert.rejects(db.prepareHistoryMove(s,h,'undo'),{code:'NO_HISTORY_MOVE'});
 await move('redo',states[1],ids[1]);await move('redo',states[2],ids[2]);
 await assert.rejects(db.prepareHistoryMove(s,h,'redo'),{code:'NO_HISTORY_MOVE'});
 await move('undo',states[1],ids[1]);
 const reopened=db.parseStore(JSON.stringify(db.snapshot(s)));
 assert.equal((await db.openDatabase(reopened,h)).status,'complete');
 const r=await db.prepareHistoryMove(reopened,h,'redo');assert.equal(r.target,ids[2]);db.cancel(r.stage);
 await append([{op:'test',path:'/a/x~1~0',value:2}]);
 await assert.rejects(db.prepareHistoryMove(s,h,'redo'),{code:'NO_HISTORY_MOVE'});
 await move('undo',states[1],ids[1]);await move('redo',states[3],ids[3]);
 // Strictly reject marker injection at the ordinary trusted-host boundary.
 assert.throws(()=>db.rejectHistoryMove([{op:'test',path:'',value:{},[marker]:{}}]),{code:'INVALID_PATCH'});
 db.rejectHistoryMove([{op:'test',path:'',value:{}}]);db.rejectHistoryMove(null);
 // An occupied physical successor must never be replaced, even with valid history.
 const tip=h;assert.equal((await db.openDatabase(s,ids[1])).status,'complete');
 const old=db.snapshot(s);
 await assert.rejects(db.prepareHistoryMove(s,ids[1],'undo'),{code:'SUCCESSOR_OCCUPIED'});
 assert.deepEqual(db.snapshot(s),old);
 assert.equal((await db.openDatabase(s,tip)).status,'complete');h=tip;
 let guarded=0;
 await assert.rejects(db.prepareHistoryMove(s,h,'undo',{guard:()=>{if(++guarded===4)throw Object.assign(Error('stale'),{code:'STALE_TRANSACTION'});}}),{code:'STALE_TRANSACTION'});
 assert.deepEqual(db.snapshot(s),old);
 const stale=await db.prepareHistoryMove(s,h,'undo');
 db.invalidate(s);
 assert.throws(()=>db.commit(s,stale.stage),{code:'STALE_TRANSACTION'});
 assert.deepEqual(db.snapshot(s),old);
 // Imported arbitrary patch extension cannot break native replay, but malformed
 // history-move metadata fails closed for navigation.
 await append([{op:'test',path:'/a/x~1~0',value:2,[marker]:{direction:'undo',target:'invalid'}}]);
 assert.equal((await db.verifyDatabase(s,h)).status,'complete');
 await assert.rejects(db.prepareHistoryMove(s,h,'undo'),{code:'INVALID_HISTORY_MOVE'});
 // Valid-looking imported metadata alone must not make an incorrect tail trusted.
 const bad=db.newStore(),b0=db.commit(bad,(await db.genesis(bad,{n:0},{publish:true})).stage);
 const b1=db.commit(bad,(await db.preparePatch(bad,b0,[{op:'replace',path:'/n',value:1}])).stage);
 const b2=db.commit(bad,(await db.preparePatch(bad,b1,[{op:'replace',path:'/n',value:2}])).stage);
 const b3=db.commit(bad,(await db.preparePatch(bad,b2,[{op:'replace',path:'/n',value:99,[marker]:{direction:'undo',target:b1}}])).stage);
 const badBefore=db.snapshot(bad);
 await assert.rejects(db.prepareHistoryMove(bad,b3,'redo'),{code:'INVALID_HISTORY_MOVE'});
 assert.deepEqual(db.snapshot(bad),badBefore);
 // G152 D02: a forged compensating event must not become trusted merely
 // because an ordinary event is appended afterwards.
 const b4=db.commit(bad,(await db.preparePatch(bad,b3,[{op:'replace',path:'/n',value:3}])).stage);
 const badCold=db.parseStore(JSON.stringify(db.snapshot(bad)));
 assert.equal((await db.openDatabase(badCold,b4)).status,'complete');
 assert.deepEqual(db.readState(badCold,b4),{n:3});
 const badInterior=db.snapshot(badCold);
 await assert.rejects(db.prepareHistoryMove(badCold,b4,'undo'),{code:'INVALID_HISTORY_MOVE'});
 assert.deepEqual(db.snapshot(badCold),badInterior);
 const order=db.newStore(),o0=db.commit(order,(await db.genesis(order,{z:1,a:2,nested:{b:3,a:4},arr:[1,2]})).stage);
 const o1=db.commit(order,(await db.preparePatch(order,o0,[{op:'replace',path:'/z',value:9}])).stage);
 const o2=db.commit(order,(await db.preparePatch(order,o1,[{op:'replace',path:'',value:{arr:[1,2],nested:{a:4,b:3},a:2,z:1},[marker]:{direction:'undo',target:o0}}])).stage);
 const o3=db.commit(order,(await db.prepareHistoryMove(order,o2,'redo')).stage);
 assert.deepEqual(db.readState(order,o3),{z:9,a:2,nested:{b:3,a:4},arr:[1,2]});


 const unknown=db.newStore(),u0=db.commit(unknown,(await db.genesis(unknown,{n:0})).stage);
 const u1=db.commit(unknown,(await db.preparePatch(unknown,u0,[{op:'test',path:'/n',value:0,[marker]:{direction:'else',target:u0}}])).stage);
 await assert.rejects(db.prepareHistoryMove(unknown,u1,'undo'),{code:'INVALID_HISTORY_MOVE'});
 db.rejectHistoryMove([null]);
 // An empty state and no-op must still be navigable without recording a snapshot.
 const empty=db.newStore(),e0=db.commit(empty,(await db.genesis(empty,{})).stage);
 const e1=db.commit(empty,(await db.preparePatch(empty,e0,[{op:'test',path:'',value:{}}])).stage);
 const e2=db.commit(empty,(await db.prepareHistoryMove(empty,e1,'undo')).stage);
 assert.deepEqual(db.readState(empty,e2),{});
 const e3=db.commit(empty,(await db.prepareHistoryMove(empty,e2,'redo')).stage);
 assert.deepEqual(db.readState(empty,e3),{});
 // Resource refusal before staging a diff with too many native operations.
 const wide=db.newStore(),data=Object.fromEntries(Array.from({length:10001},(_,i)=>['k'+i,i]));
 const w0=db.commit(wide,(await db.genesis(wide,data)).stage);
 const w1=db.commit(wide,(await db.preparePatch(wide,w0,[{op:'replace',path:'',value:{}}])).stage);
 const wbefore=db.snapshot(wide);
 await assert.rejects(db.prepareHistoryMove(wide,w1,'undo'),{code:'RESOURCE_LIMIT'});
 assert.deepEqual(db.snapshot(wide),wbefore);
 // Collection decisions are made against the immutable stage, never caller hints.
 const col=db.newStore(),key='/items/a~1~0',one={n:1},two={n:2},items={'a/~':one};
 const initial={items,items2:{},entry:{type:'application/javascript',source:'',editCollection:'items'}};
 let ch=db.commit(col,(await db.genesis(col,initial)).stage);
 assert.equal(db.entryInfo(col,ch).collection,'items');
 const test={op:'test',path:key,value:one},all={op:'test',path:'/items',value:items};
 const put={op:'replace',path:key,value:two},add={op:'add',path:'/items/__proto__',value:one};
 async function decision(ops,want=null,scope='items'){
  const {stage}=await db.preparePatch(col,ch,ops,{preview:true});
  assert.deepEqual(db.previewInfo(stage,scope).action,want);
  assert(!('action' in db.previewInfo(stage)));db.cancel(stage);
 }
 await decision([test,put],'write');await decision([all,add],'write');
 await decision([all,{op:'remove',path:key}],{remove:'a/~'});
 await decision([put]);await decision([put,put]);await decision([test,put,add]);
 await decision([test,put],null,'missing');
 await decision([all,{...add,path:key}]);await decision([all,{...add,value:0}]);
 await decision([test,{...put,value:0}]);await decision([all,put]);
 await decision([all,{...add,path:'/items2/x'}]);await decision([all,{...put,path:'/items'}]);
 await decision([test,{...put,path:key+'/n'}]);await decision([all,{...add,path:'/items/'+'x'.repeat(1024)}]);
 await decision([all,{op:'copy',from:key,path:'/items/b'}]);
 await decision([all,{op:'move',from:'/items2',path:'/items/b'}]);
 await decision([test,{op:'remove',path:key}]);await decision([all,{...put,path:'/entry'}]);
 await decision([all,{...put,path:'',value:{}}]);
 for(const ops of [[test,put],[{...add,path:'/items2/y'}]]){
  ch=db.commit(col,(await db.preparePatch(col,ch,ops)).stage);
  const {stage}=await db.prepareHistoryMove(col,ch,'undo');
  assert.equal(db.previewInfo(stage,'items').action,ops.length===2?'history':null);db.cancel(stage);
 }
 // F04. Derive a single record from the proved transition. No hint
 // supplied by the app, no ambiguity between prefix keys and descendants.
 async function checkMove(before,ops,expected,recordKey){
  const s=db.newStore(),h=db.commit(s,(await db.genesis(s,{items:before,other:{}})).stage);
  const end=db.commit(s,(await db.preparePatch(s,h,ops)).stage);
  const prior=db.snapshot(s),u=await db.prepareHistoryMove(s,end,'undo');
  const view=db.previewInfo(u.stage,'items');
  assert.deepEqual(view.action,expected);
  assert.equal(view.recordKey,recordKey);
  db.cancel(u.stage);assert.deepEqual(db.snapshot(s),prior);
 }
 await checkMove({},[add],{remove:'__proto__'},'__proto__');
 await checkMove({},[{...add,path:key}],{remove:'a/~'},'a/~');
 await checkMove({},[{...add,path:'/items/'}],{remove:''},'');
 await checkMove(items,[{op:'remove',path:key}],'history','a/~');
 await checkMove(items,[{...put,value:{n:2,x:3}}],'history','a/~');
 await checkMove(items,[{...add,path:key+'x'},put],null);
 await checkMove({},[{...add,path:'/items/'+'a'.repeat(1025)}],null);
 await checkMove({},[{op:'replace',path:'',value:{items:{},other:{},k:3}}],null);
 console.log('F04 authenticated collection identity, removal, restore, escaped and mixed targets PASS');
 console.log('Collection stage scope, escaped keys, occupied add, mixed writes and compensation PASS');
 console.log('Native compensating history PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
