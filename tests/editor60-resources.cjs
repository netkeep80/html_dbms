'use strict';
// External resource witnesses: exact production Node core, real admission caps.
const db=require('../src/core-node.cjs'),assert=require('node:assert/strict'),cp=require('node:child_process');
const MiB=1024*1024,mode=process.argv[2],started=performance.now();
const reject=(fn,code)=>assert.throws(fn,e=>e.code===code);
async function make(S){
 const s=db.newStore(),g=await db.genesis(s,S);db.commit(s,g.stage);return {s,h:g.head};
}
const stats={mode};
async function draft(){
 const S={v:0}, {s,h}=await make(S),snapshot=db.snapshot(s),proof=db.proofInfo(s,h),rev=db.revision(s);
 const d=db.beginDraft(s,h),P=[],samples=[];
 const invalid='"'+'x'.repeat(MiB)+'"';
 const before=db.draftInfo(d);
 reject(()=>db.appendDraft(d,invalid),'INVALID_PATCH');
 assert.ok(db.draftInfo(d).work>before.work);
 assert.equal(db.draftInfo(d).operations,0);
 let bytes=2,prevWork=db.draftInfo(d).work,view,root;
 for(let i=1;i<=10000;i++){
  const op={op:'replace',path:'/v',value:i},raw=JSON.stringify([op]),old=view;
  const start=performance.now(),info=db.appendDraft(d,raw);
  P.push(op);bytes+=Buffer.byteLength(raw)-2+Number(i>1);
  assert.equal(info.operations,i);assert.equal(info.bytes,bytes);
  assert.ok(info.work>prevWork);
  if(old)reject(()=>db.nodeInfo(old,root),'STALE_TRANSACTION');
  ({view,root}=db.beginView(s,h,d));
  // Independent expected result for every prefix of this replace sequence.
  assert.deepEqual(JSON.parse(db.viewReadText(view,root)),{v:i});
  assert.equal(db.revision(s),rev);
  if([1,10,100,1000,10000].includes(i))samples.push({i,work:info.work,deltaWork:info.work-prevWork,bytes,reserved:info.reserved,ms:performance.now()-start});
  prevWork=info.work;
 }
 const last=db.draftInfo(d);
 reject(()=>db.appendDraft(d,'[{"op":"replace","path":"/v","value":0}]'),'RESOURCE_LIMIT');
 assert.equal(db.draftInfo(d).operations,10000);assert.equal(db.draftInfo(d).bytes,last.bytes);
 assert.deepEqual(JSON.parse(db.viewReadText(view,root)),{v:10000});
 assert.deepEqual(db.takeDraft(d),P);reject(()=>db.draftInfo(d),'STALE_TRANSACTION');reject(()=>db.nodeInfo(view,root),'STALE_TRANSACTION');
 assert.deepEqual(db.snapshot(s),snapshot);assert.deepEqual(db.proofInfo(s,h),proof);
 const py="import json,sys;from importlib.machinery import SourceFileLoader;o=SourceFileLoader('o','tests/n3-oracle.py').load_module();x=json.load(sys.stdin);print(json.dumps(o.apply(x[0],x[1])))";
 const expected=JSON.parse(cp.execFileSync('python3',['-c',py],{input:JSON.stringify([S,P]),encoding:'utf8'}));
 assert.deepEqual(expected,{v:10000});stats.samples=samples;
 const d2=db.beginDraft(s,h),long='k'.repeat(16384)+'😀/~',path='/'+db.escapePtr(long);
 const q=[{op:'add',path,value:1}];
 db.appendDraft(d2,JSON.stringify(q));const read=db.beginView(s,h,d2),n=db.resolvePointer(read.view,path);
 assert.equal(db.nodePointer(read.view,n),path);assert.equal(JSON.parse(db.viewReadText(read.view,n)),1);
 const oldWork=db.draftInfo(d2).work;
 reject(()=>db.appendDraft(d2,JSON.stringify([{op:'remove',path:path+'missing'}])),'INVALID_POINTER');
 assert.ok(db.draftInfo(d2).work>oldWork);assert.equal(db.draftInfo(d2).operations,1);
 db.discardDraft(d2);reject(()=>db.nodeInfo(read.view,n),'STALE_TRANSACTION');
}
async function detail(){
 // Deterministic incompressible payload. Measured M must exceed detail cap
 // while the authenticated chain itself remains complete under replay limits.
 const bytes=Buffer.alloc(8*MiB);let seed=619;
 for(let i=0;i<bytes.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;bytes[i]=seed&255;}
 const text=bytes.toString('base64'),{s,h}=await make({text}),proof=db.proofInfo(s,h),rev=db.revision(s),before=db.snapshot(s);
 const hist=await db.historyOpen(s,h);assert.equal(hist.report.status,'complete');
 const r=await db.historyEvent(hist.history,0,'debug');
 assert.equal(r.report.status,'complete');assert.equal(r.detailStatus,'limited');assert.equal(r.code,'RESOURCE_LIMIT');
 assert.ok(r.size.payloadBytes+16*r.size.nodes+2048+8*r.size.messageBytes>db.EDITOR_LIMITS.detailBytes);
 assert.equal(r.view,undefined);db.endHistory(hist.history);
 assert.equal(db.readState(s,h,'/text'),text);assert.deepEqual(db.proofInfo(s,h),proof);assert.equal(db.revision(s),rev);assert.deepEqual(db.snapshot(s),before);
 stats.detail=r.size;stats.store=db.storeInfo(s);
}
async function search(){
 const text='x'.repeat(17*MiB),{s,h}=await make({text}),before=db.snapshot(s);
 const {view,root}=db.beginView(s,h),n=db.resolvePointer(view,'/text');
 reject(()=>db.viewReadText(view,n),'RESOURCE_LIMIT');
 const r=await db.searchView(view,'absent');
 assert.equal(r.limited,true);assert.equal(r.reachedEnd,false);assert.ok(r.bytes<=db.EDITOR_LIMITS.searchBytes);
 db.cancelRead(view);assert.equal(db.nodeInfo(view,n).summary.truncated,true);
 const p=db.viewTextPage(view,n,'value');assert.equal(p.text.length,4095);assert.equal(p.next,4095);
 db.endView(view);assert.deepEqual(db.snapshot(s),before);
 stats.search={visits:r.visits,bytes:r.bytes};stats.store=db.storeInfo(s);
}
async function nodes(){
 const S={a:Array(db.LIMITS.stateNodes-2).fill(0)}, {s,h}=await make(S),proof=db.proofInfo(s,h),before=db.snapshot(s);
 let {view,root}=db.beginView(s,h);const n=db.resolvePointer(view,'/a');
 assert.equal(db.nodeInfo(view,n).count,S.a.length);
 const handles=[];
 for(let i=0;i<15;i++)handles.push(...db.children(view,n,i*64).items);
 reject(()=>db.children(view,n,15*64),'RESOURCE_LIMIT');
 for(const item of handles)db.releaseNode(view,item);
 assert.equal(db.children(view,n,15*64).items.length,64);
 db.endView(view);
 const hist=await db.historyOpen(s,h);assert.equal(hist.report.status,'complete');
 const event=await db.historyEvent(hist.history,0,'debug');assert.equal(event.detailStatus,'complete');
 const result=await db.searchView(event.view,'no_such_needle');
 assert.equal(result.limited,true);assert.equal(result.visits,db.LIMITS.stateNodes);
 db.endHistory(hist.history);assert.deepEqual(db.proofInfo(s,h),proof);assert.deepEqual(db.snapshot(s),before);
 stats.search={visits:result.visits,bytes:result.bytes};stats.nodes=proof.size.nodes;stats.store=db.storeInfo(s);
}
async function history(){
 const g=await make({v:0}),s=g.s;let h=g.h;
 const ids=[h];
 for(let i=1;i<70;i++){
  const p=await db.preparePatch(s,h,[{op:'replace',path:'/v',value:i}],{timestamp:i%2?'2026-11-29T00:00:00.000Z':'2026-11-28T00:00:00.000Z'});
  h=db.commit(s,p.stage);ids.push(h);
 }
 const before=db.snapshot(s),proof=db.proofInfo(s,h),v=db.beginView(s,h);
 let hist=await db.historyOpen(s,h);reject(()=>db.nodeInfo(v.view,v.root),'STALE_TRANSACTION');
 const meter=db.measureOperations(),a=db.historyPage(hist.history),b=db.historyPage(hist.history,a.next);
 assert.equal(a.items.length,64);assert.equal(b.items.length,6);assert.equal(b.previous,0);
 assert.deepEqual([...a.items,...b.items].map(x=>x.head),ids);
 assert.deepEqual(meter(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
 assert.ok(a.items[1].timestamp>a.items[2].timestamp);
 const old=hist.history;hist=await db.historyOpen(s,h);reject(()=>db.historyPage(old),'STALE_TRANSACTION');
 const e=await db.historyEvent(hist.history,63,'history');assert.equal(JSON.parse(db.viewReadText(e.view,e.root)).head,ids[63]);
 const diag=db.beginDiagnostic(s,{status:'complete',head:h});reject(()=>db.nodeInfo(e.view,e.root),'STALE_TRANSACTION');reject(()=>db.historyPage(hist.history),'STALE_TRANSACTION');
 db.endView(diag.view);
 hist=await db.historyOpen(s,h);db.invalidate(s);reject(()=>db.historyPage(hist.history),'STALE_TRANSACTION');
 assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);
 stats.events=ids.length;
}
async function replayLimit(){
 // Real chain, both events accepted and verified. The extra detail/view lease
 // makes a fresh detached replay exceed temporary reservation, distinct from
 // a completed replay with only an oversized selected detail.
 const {s,h:g}=await make({text:'x'.repeat(25*MiB)});
 const p=await db.preparePatch(s,g,[{op:'replace',path:'/text',value:'y'.repeat(25*MiB)}],{timestamp:'2026-11-29T00:00:00.000Z'});
 const h=db.commit(s,p.stage),before=db.snapshot(s),proof=db.proofInfo(s,h),rev=db.revision(s);
 const hist=await db.historyOpen(s,h);assert.equal(hist.report.status,'complete');
 const r=await db.historyEvent(hist.history,1,'debug');assert.equal(r.report.status,'limited');assert.equal(r.report.code,'RESOURCE_LIMIT');assert.equal(r.detailStatus,'limited');assert.equal(r.verifiedAnchor,true);assert.equal(r.view,undefined);
 db.endHistory(hist.history);
 assert.equal(db.readState(s,h,'/text'),'y'.repeat(25*MiB));
 assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);assert.equal(db.revision(s),rev);
 assert.equal((await db.verifyDatabase(s,h)).status,'complete');
 stats.fullReplay=r.report;stats.proofSize=proof.size;stats.store=db.storeInfo(s);
}
async function long(){
 const count=db.LIMITS.replayEvents,{s,h:g}=await make({v:0});
 const ids=[g];let h=g,t=performance.now();
 for(let i=1;i<count;i++){
  const p=await db.preparePatch(s,h,[{op:'replace',path:'/v',value:i}],{timestamp:'2026-11-29T00:00:00.000Z'});
  h=db.commit(s,p.stage);ids.push(h);
 }
 stats.writeMs=performance.now()-t;
 const before=db.snapshot(s),proof=db.proofInfo(s,h),rev=db.revision(s);
 assert.equal(proof.counters.events,count);
 await assert.rejects(db.preparePatch(s,h,[{op:'replace',path:'/v',value:count}]),{code:'RESOURCE_LIMIT'});
 assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);
 const opens=[],details=[],pages=[],heap=[];
 for(let i=0;i<5;i++){
  if(global.gc)global.gc();
  t=performance.now();const hist=await db.historyOpen(s,h);opens.push(performance.now()-t);
  assert.equal(hist.report.status,'complete');assert.equal(hist.count,count);
  const meter=db.measureOperations();t=performance.now();
  for(let at=0;at<count;at+=64){
   const p=db.historyPage(hist.history,at);
   assert.deepEqual(p.items.map(x=>x.head),ids.slice(at,at+64));
   assert.equal(p.items[0].ordinal,at);
  }
  pages.push(performance.now()-t);
  assert.deepEqual(meter(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
  t=performance.now();const event=await db.historyEvent(hist.history,count-1,'debug');details.push(performance.now()-t);
  assert.equal(event.detailStatus,'complete');const detail=JSON.parse(db.viewReadText(event.view,event.root));
  assert.equal(detail.head,h);assert.equal(detail.previous,ids.at(-2));assert.deepEqual(detail.payload,[{op:'replace',path:'/v',value:count-1}]);
  db.endHistory(hist.history);assert.throws(()=>db.nodeInfo(event.view,event.root),{code:'STALE_TRANSACTION'});
  if(global.gc)global.gc();heap.push(process.memoryUsage());
 }
 assert.deepEqual(db.proofInfo(s,h),proof);assert.equal(db.revision(s),rev);assert.deepEqual(db.snapshot(s),before);
 assert.deepEqual(db.readState(s,h),{v:count-1});
 stats.events=count;stats.counters=proof.counters;stats.store=db.storeInfo(s);
 stats.samples={historyOpenMs:opens,selectedEventMs:details,allMetadataPagesMs:pages,afterReleaseMemory:heap};
 const compactStart=performance.now(),compact=await db.prepareCompact(s,h),out=db.compactExport(compact.candidate,{format:'html',templateBytes:150000,templateNodes:256});
 db.cancelCompact(compact.candidate);const copy=db.adoptStore(out.data);assert.equal((await db.openDatabase(copy,compact.info.head)).events,1);assert.deepEqual(db.readState(copy,compact.info.head),{v:count-1});
 assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);assert.equal(db.revision(s),rev);
 stats.compact={ms:performance.now()-compactStart,info:compact.info};
 // Reuse the real 20k-event fixture. A foreign producer can supply an
 // authenticated wire event even though the local writer correctly refuses
 // event 20001. Do not patch caps, fake counters or override replay.
 const crypto=require('node:crypto');
 const rawPrev=Buffer.from(h,'base64url'),D=Buffer.from(proof.dictionary,'base64url');
 const payload=Buffer.from(JSON.stringify([{op:'replace',path:'/v',value:count}]));
 const A=db.dictionaryDelta(D,payload),nextD=db.applyDelta(D,A),C=db.compress(payload,nextD);
 const M=Buffer.from(db.message(rawPrev,'2026-11-29T00:00:00.000Z',A,C));
 const key=crypto.createHash('sha256').update(M).digest(),id=crypto.createHash('sha256').update(rawPrev).digest().subarray(0,16);
 const cipher=crypto.createCipheriv('aes-256-gcm',key,id.subarray(0,12));
 const ct=Buffer.concat([cipher.update(M),cipher.final(),cipher.getAuthTag()]);
 const selected=Buffer.concat([id,key]).toString('base64url'),slot=id.toString('base64url');
 assert.ok(!Object.hasOwn(before.records,slot));
 const verify=crypto.createDecipheriv('aes-256-gcm',key,id.subarray(0,12));verify.setAuthTag(ct.subarray(-16));
 assert.deepEqual(Buffer.concat([verify.update(ct.subarray(0,-16)),verify.final()]),M);
 assert.deepEqual(Buffer.from(db.header(M).previous),rawPrev);
 assert.deepEqual(Buffer.from(db.decompress(C,nextD)),payload);
 const foreign=db.adoptStore({...before,head:selected,records:{...before.records,[slot]:ct.toString('base64url')}});
 const digest=()=>crypto.createHash('sha256').update(JSON.stringify(db.snapshot(foreign))).digest('hex');
 const shaBefore=digest(),foreignRev=db.revision(foreign),storeBefore=db.storeInfo(foreign);
 const limited=await db.openDatabase(foreign,selected);assert.equal(limited.status,'limited');assert.equal(limited.code,'RESOURCE_LIMIT');
 assert.match(limited.message,/History events/);
 assert.equal(limited.authenticatedDescendants,undefined);
 const meter=db.measureOperations();await assert.rejects(db.prepareCompact(foreign,selected),{code:'UNVERIFIED_HEAD'});
 assert.deepEqual(meter(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
 await assert.rejects(db.recover(foreign,selected,h,{confirm:true}),{code:'RECOVERY_DENIED'});
 assert.equal(digest(),shaBefore);assert.deepEqual(db.storeInfo(foreign),storeBefore);assert.equal(db.revision(foreign),foreignRev);
 // A real admissible historical anchor in exactly the same source still works.
 assert.equal((await db.openDatabase(foreign,h)).status,'complete');
 const retry=await db.prepareCompact(foreign,h);
 const exported=db.compactExport(retry.candidate,{format:'html',templateBytes:150000,templateNodes:256});
 db.finishCompact(retry.candidate,exported.expectedBytes);db.cancelCompact(retry.candidate);
 const target=db.adoptStore(exported.data);assert.equal((await db.openDatabase(target,retry.info.head)).events,1);
 assert.deepEqual(db.readState(target,retry.info.head),{v:count-1});
 assert.equal(digest(),shaBefore);assert.equal(db.revision(foreign),foreignRev);assert.equal(db.storeInfo(foreign).head,selected);
 stats.sc2Replay={limit:count,actualSlots:storeBefore.count,limited,compact:'UNVERIFIED_HEAD',recovery:'RECOVERY_DENIED',beforeSha256:shaBefore,afterSha256:digest(),retryEvents:retry.info.events,retryTarget:db.storeInfo(target),revision:foreignRev};
 console.log('SC2 REAL REPLAY LIMITED PASS',JSON.stringify(stats.sc2Replay));
}
async function wide(){
 const S={};for(let i=0;i<400000;i++)S['k'+i]=i;
 const {s,h}=await make(S),proof=db.proofInfo(s,h);
 const opened=[],first=[],last=[],pointer=[],heap=[];
 for(let i=0;i<5;i++){
  if(global.gc)global.gc();
  let t=performance.now();const {view,root}=db.beginView(s,h);opened.push(performance.now()-t);
  t=performance.now();const p=db.children(view,root);first.push(performance.now()-t);
  assert.equal(p.count,400000);assert.equal(db.nodePointer(view,p.items[0]),'/k0');
  for(const n of p.items)db.releaseNode(view,n);
  t=performance.now();const q=db.children(view,root,399936);last.push(performance.now()-t);
  assert.equal(db.nodePointer(view,q.items.at(-1)),'/k399999');
  for(const n of q.items)db.releaseNode(view,n);
  t=performance.now();const n=db.resolvePointer(view,'/k399999');pointer.push(performance.now()-t);
  assert.equal(db.viewReadText(view,n),'399999');
  db.endView(view);assert.throws(()=>db.nodeInfo(view,n),{code:'STALE_TRANSACTION'});
  if(global.gc)global.gc();heap.push(process.memoryUsage());
 }
 const v=db.beginView(s,h),search=db.searchView(v.view,'not-found');
 db.cancelRead(v.view);await assert.rejects(search,{code:'STALE_TRANSACTION'});db.endView(v.view);
 assert.deepEqual(db.proofInfo(s,h),proof);
 stats.proofSize=proof.size;stats.store=db.storeInfo(s);stats.samples={openMs:opened,firstPageMs:first,lastPageMs:last,pointerMs:pointer,afterReleaseMemory:heap};
}
async function largeText(){
 const text='x'.repeat(30*MiB-2)+'😀', {s,h}=await make({text}),proof=db.proofInfo(s,h);
 const forward=[],backward=[],heaps=[];
 for(let i=0;i<5;i++){
  if(global.gc)global.gc();
  const {view}=db.beginView(s,h),node=db.resolvePointer(view,'/text'),pages=[];
  assert.throws(()=>db.viewReadText(view,node),{code:'RESOURCE_LIMIT'});
  let offset=0;for(let j=0;j<16;j++){
   const t=performance.now(),p=db.viewTextPage(view,node,'value',offset);forward.push(performance.now()-t);pages.push(p);offset=p.next;
   const expected=(p.offset===0?'"'+'x'.repeat(p.text.length-1):'x'.repeat(p.text.length));assert.equal(p.text,expected);
  }
  let p=pages.at(-1);for(let j=pages.length-2;j>=0;j--){
   const t=performance.now();p=db.viewTextPage(view,node,'value',p.previous);backward.push(performance.now()-t);assert.deepEqual(p,pages[j]);
  }
  // Seek only on the final repeat: exact final Unicode scalar and JSON quote.
  if(i===4){const end=db.viewTextPage(view,node,'value',text.length-5);assert.equal(end.next,null);assert.ok(end.text.endsWith('😀"'));assert.equal(end.offset+end.text.length,text.length+2);}
  db.endView(view);if(global.gc)global.gc();heaps.push(process.memoryUsage());
 }
 assert.deepEqual(db.proofInfo(s,h),proof);stats.proofSize=proof.size;stats.store=db.storeInfo(s);stats.samples={forwardMs:forward,backwardMs:backward,afterReleaseMemory:heaps};
}
async function mixedLong(){
 // Small bounded candidate, growing heterogeneous P: changing the candidate
 // shape is intentionally avoided so a growth in append cost would be visible.
 let deep={leaf:0};for(let i=0;i<8;i++)deep={x:deep};
 const S={a:Array.from({length:24},(_,i)=>i),o:{v:1},deep},leaf='/deep'+'/x'.repeat(8)+'/leaf';
 const groups=Array.from({length:2500},(_,i)=>[
  {op:'copy',from:'/o/v',path:'/a/-'},
  {op:'move',from:'/a/0',path:'/a/7'},
  {op:'remove',path:'/a/0'},
  {op:'replace',path:leaf,value:i}
 ]);
 const py="import json,sys;from importlib.machinery import SourceFileLoader;o=SourceFileLoader('o','tests/n3-oracle.py').load_module();x=json.load(sys.stdin);s=x['S'];out=[]\nfor g in x['groups']:\n s=o.apply(s,g);out.append(s)\nprint(json.dumps(out,separators=(',',':')))";
 const expected=JSON.parse(cp.execFileSync('python3',['-c',py],{input:JSON.stringify({S,groups}),encoding:'utf8',maxBuffer:8*MiB}));
 const {s,h}=await make(S),proof=db.proofInfo(s,h),snapshot=db.snapshot(s),rev=db.revision(s);
 const d=db.beginDraft(s,h),P=[],samples=[],meter=db.measureOperations();
 let prev=db.draftInfo(d),v=null,bytes=2;
 for(let i=0;i<groups.length;i++){
  const group=groups[i],raw=JSON.stringify(group),t=performance.now();
  const next=db.appendDraft(d,raw),ms=performance.now()-t;
  bytes+=Buffer.byteLength(raw)-2+Number(i>0);
  P.push(...group);
  if(v)reject(()=>db.nodeInfo(v.view,v.root),'STALE_TRANSACTION');
  v=db.beginView(s,h,d);
  assert.deepEqual(JSON.parse(db.viewReadText(v.view,v.root)),expected[i]);
  assert.equal(next.operations,4*(i+1));assert.equal(next.bytes,bytes);
  assert.equal(db.revision(s),rev);
  assert.ok(next.work>prev.work);
  if([1,10,100,1000,2500].includes(i+1))samples.push({group:i+1,operations:next.operations,bytes:next.bytes,deltaWork:next.work-prev.work,work:next.work,norm:next.norm,reserved:next.reserved,ms});
  prev=next;
 }
 const old=db.draftInfo(d);
 reject(()=>db.appendDraft(d,'[{"op":"test","path":"/o/v","value":1}]'),'RESOURCE_LIMIT');
 const after=db.draftInfo(d);
 for(const k of ['operations','bytes','nodes','norm','reserved'])assert.equal(after[k],old[k]);
 assert.deepEqual(JSON.parse(db.viewReadText(v.view,v.root)),expected.at(-1));
 assert.deepEqual(db.takeDraft(d),P);reject(()=>db.nodeInfo(v.view,v.root),'STALE_TRANSACTION');
 assert.deepEqual(meter(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
 assert.deepEqual(db.snapshot(s),snapshot);assert.deepEqual(db.proofInfo(s,h),proof);
 stats.groups=groups.length;stats.operations=P.length;stats.samples=samples;
 // Failed input consumes work but must never consume accepted Patch, state,
 // or proof. After reaching the work cap a new lease starts with fresh work.
 const rejected=db.beginDraft(s,h),view=db.beginView(s,h,rejected);
 const invalid='"'+'x'.repeat(MiB)+'"';let failures=0,limit=false;
 const start=db.draftInfo(rejected);
 for(let i=0;i<32;i++){
  const old=db.draftInfo(rejected);
  try{db.appendDraft(rejected,invalid);assert.fail('invalid root Patch accepted');}
  catch(e){assert.ok(['INVALID_PATCH','RESOURCE_LIMIT'].includes(e.code));if(e.code==='RESOURCE_LIMIT')limit=true;else failures++;}
  const now=db.draftInfo(rejected);
  assert.ok(now.work>=old.work&&now.work<=db.LIMITS.patchWork);
  for(const k of ['operations','bytes','nodes','norm','reserved'])assert.equal(now[k],start[k]);
  assert.deepEqual(JSON.parse(db.viewReadText(view.view,view.root)),S);
  if(limit)break;
 }
 assert.ok(limit&&failures>0);
 stats.failedInput={failures,work:db.draftInfo(rejected).work,limit:db.LIMITS.patchWork};
 db.discardDraft(rejected);reject(()=>db.nodeInfo(view.view,view.root),'STALE_TRANSACTION');
 const renewed=db.beginDraft(s,h);assert.equal(db.draftInfo(renewed).work,0);
 db.appendDraft(renewed,'[{"op":"test","path":"/o/v","value":1}]');db.discardDraft(renewed);
 assert.deepEqual(db.proofInfo(s,h),proof);assert.deepEqual(db.snapshot(s),snapshot);
}
(async()=>{
 const methods={draft,detail,search,nodes,history,'replay-limit':replayLimit,long,wide,'large-text':largeText,'mixed-long':mixedLong};
 assert.ok(methods[mode]);await methods[mode]();
 console.log('N60 RESOURCE PRODUCTION',JSON.stringify({...stats,ms:Math.round(performance.now()-started),maxRSSKiB:process.resourceUsage().maxRSS,heapUsed:process.memoryUsage().heapUsed}));
})().catch(e=>{console.error(e);process.exitCode=1;});
