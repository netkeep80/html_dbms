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
(async()=>{
 const methods={draft,detail,search,nodes,history};
 assert.ok(methods[mode]);await methods[mode]();
 console.log('N60 RESOURCE PRODUCTION',JSON.stringify({...stats,ms:Math.round(performance.now()-started),maxRSSKiB:process.resourceUsage().maxRSS,heapUsed:process.memoryUsage().heapUsed}));
})().catch(e=>{console.error(e);process.exitCode=1;});
