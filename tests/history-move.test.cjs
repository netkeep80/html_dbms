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
 // Imported arbitrary patch extension cannot break native replay, but malformed
 // history-move metadata fails closed for navigation.
 await append([{op:'test',path:'/a/x~1~0',value:2,[marker]:{direction:'undo',target:'invalid'}}]);
 assert.equal((await db.verifyDatabase(s,h)).status,'complete');
 await assert.rejects(db.prepareHistoryMove(s,h,'undo'),{code:'INVALID_HISTORY_MOVE'});
 console.log('Native compensating history PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
