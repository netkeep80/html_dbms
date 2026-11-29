'use strict';
// Внешний witness U1 A/B, без второго production Patch interpreter.
const assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto'),db=require('../src/core-node.cjs');
const stamp='2026-11-29T00:00:00.000Z';
const reject=(fn,code)=>assert.throws(fn,e=>e.code===code);
async function make(S){const s=db.newStore(),g=await db.genesis(s,S,{publish:true});db.commit(s,g.stage);return {s,h:g.head};}
function oracle(S,groups){
 const script="import json,sys;sys.path.insert(0,'tests');from importlib.machinery import SourceFileLoader;o=SourceFileLoader('o','tests/n3-oracle.py').load_module();d=json.load(sys.stdin);P=[];out=[]\nfor G in d['groups']:\n P+=G;out.append(o.apply(d['S'],P))\nprint(json.dumps(out,ensure_ascii=False))";
 return JSON.parse(cp.execFileSync('python3',['-c',script],{input:JSON.stringify({S,groups}),encoding:'utf8',maxBuffer:16*1024*1024}));
}
function pages(view,node,field){
 let offset=0,out='',previous=[];
 for(;;){const p=db.viewTextPage(view,node,field,offset);assert.ok(p.present&&p.text.length<=4096);previous.push(p);out+=p.text;if(p.next===null)break;assert.ok(p.next>offset);offset=p.next;}
 let p=previous.at(-1);
 for(let i=previous.length-2;i>=0;i--){p=db.viewTextPage(view,node,field,p.previous);assert.deepEqual(p,previous[i]);}
 return JSON.parse(out);
}
function actual(s,h,D){
 const id=Buffer.from(h,'base64url'),key=id.subarray(16),ct=Buffer.from(db.readCipher(s,id.subarray(0,16).toString('base64url')),'base64url');
 const dec=crypto.createDecipheriv('aes-256-gcm',key,id.subarray(0,12));dec.setAuthTag(ct.subarray(-16));
 const M=Buffer.concat([dec.update(ct.subarray(0,-16)),dec.final()]);
 assert.deepEqual(crypto.createHash('sha256').update(M).digest(),key);
 const v=db.header(M);return JSON.parse(Buffer.from(db.decompress(v.C,db.applyDelta(D,v.A))).toString('utf8'));
}
(async()=>{
 const S=JSON.parse('{"a":[1,2,3],"x":{"":null,"a/b":5,"~":true,"__proto__":"safe"},"entry":null}');
 S.long='x'.repeat(4093)+'😀'+'\\\n"'.repeat(3000);
 S.wide=Object.fromEntries(Array.from({length:129},(_,i)=>['k'+i,i]));
 const {s,h}=await make(S),before=db.snapshot(s),proof=db.proofInfo(s,h),rev=db.revision(s);
 // A newly imported, unopened physical chain has no open ticket or proof.
 const fresh=db.parseStore(JSON.stringify(before)),freshRev=db.revision(fresh);
 assert.equal((await db.verifyDatabase(fresh,h)).status,'complete');
 assert.equal(db.revision(fresh),freshRev);assert.deepEqual(db.snapshot(fresh),before);
 reject(()=>db.proofInfo(fresh,h),'UNVERIFIED_HEAD');
 const meter=db.measureOperations();
 let {view,root}=db.beginView(s,h);
 assert.deepEqual(db.nodeInfo(view,root),{type:'object',count:5,key:null,summary:{text:'{}',truncated:false},depth:0});
 assert.deepEqual(db.viewTextPage(view,root,'key'),{present:false,text:'',offset:0,next:null,previous:0});
 reject(()=>db.releaseNode(view,root),'INVALID_POINTER');
 reject(()=>db.resolvePointer(view,'/absent'),'INVALID_POINTER');
 reject(()=>db.resolvePointer(view,undefined),'RESOURCE_LIMIT');
 reject(()=>db.children(view,root,-1),'INVALID_POINTER');
 reject(()=>db.children(view,root,6),'INVALID_POINTER');
 reject(()=>db.children(view,root,0,65),'INVALID_POINTER');
 const x=db.resolvePointer(view,'/x'),p=db.children(view,x);
 assert.equal(p.count,4);assert.equal(p.next,null);assert.equal(db.nodePointer(view,p.items[0]),'/x/');
 assert.equal(db.nodeInfo(view,p.items[0]).type,'null');
 assert.equal(db.nodeInfo(view,p.items[2]).type,'boolean');
 assert.equal(db.nodeInfo(view,p.items[3]).summary.text,'safe');
 assert.equal(pages(view,p.items[1],'key'),'a/b');
 assert.equal(db.nodePointer(view,p.items[1]),'/x/a~1b');
 db.releaseNode(view,p.items[1]);reject(()=>db.nodeInfo(view,p.items[1]),'STALE_TRANSACTION');
 const l=db.resolvePointer(view,'/long');
 assert.ok(db.nodeInfo(view,l).summary.truncated);assert.equal(pages(view,l,'value'),S.long);
 reject(()=>db.viewTextPage(view,l,'bad'),'INVALID_POINTER');reject(()=>db.viewTextPage(view,l,'value',-1),'INVALID_POINTER');
 assert.equal(db.viewTextPage(view,l,'value',40000).next,null);
 reject(()=>db.children(view,l),'INVALID_POINTER');
 db.releaseNode(view,l);
 const arr=db.resolvePointer(view,'/a');assert.equal(db.nodeInfo(view,arr).count,3);
 assert.deepEqual(db.children(view,arr,1,1).next,2);
 const wide=db.resolvePointer(view,'/wide'),w0=db.children(view,wide),w1=db.children(view,wide,w0.next),w2=db.children(view,wide,w1.next);
 assert.equal(w2.items.length,1);assert.equal(w1.previous,0);assert.equal(w2.previous,64);
 assert.equal(db.nodeInfo(view,w2.items[0]).summary.text,'128');
 assert.deepEqual(JSON.parse(db.viewReadText(view,x)),S.x);
 reject(()=>db.readState(s,h),'STALE_TRANSACTION');reject(()=>db.readText(s,h),'STALE_TRANSACTION');
 await assert.rejects(db.verifyDatabase(s,h),e=>e.code==='STALE_TRANSACTION');
 const old=view;({view,root}=db.beginView(s,h));reject(()=>db.nodeInfo(old,root),'STALE_TRANSACTION');
 db.endView(view);db.endView(view);
 const d=db.beginDraft(s,h);reject(()=>db.takeDraft(d),'INVALID_PATCH');
 reject(()=>db.beginDraft(s,h),'STALE_TRANSACTION');reject(()=>db.beginView(s,h),'STALE_TRANSACTION');
 ({view,root}=db.beginView(s,h,d));
 assert.equal(db.draftInfo(d).operations,0);
 const groups=[
  [{op:'test',path:'/x/',value:null},{op:'add',path:'/a/1',value:8}],
  [{op:'move',from:'/a/0',path:'/a/3'}],
  [{op:'copy',from:'/x/a~1b',path:'/x/~0'}],
  [{op:'move',from:'/x/a~1b',path:'/renamed'}],
  [{op:'replace',path:'/x/',value:'😀'}],
  [{op:'remove',path:'/a/1'}],
  [{op:'add',path:'/x/__proto__',value:{safe:true}}],
  [{op:'replace',path:'/entry',value:[null,false,1.5]}]
 ];
 let seed=17;for(let i=0;i<64;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;groups.push([{op:'add',path:'/x/random',value:[i,seed%100,'Учебный😀']}]);}
 const expected=oracle(S,groups),P=[];
 for(let i=0;i<groups.length;i++){
  const r=db.appendDraft(d,JSON.stringify(groups[i]));P.push(...groups[i]);
  assert.equal(r.operations,P.length);assert.equal(r.bytes,Buffer.byteLength(JSON.stringify(P)));
  reject(()=>db.nodeInfo(view,root),'STALE_TRANSACTION');
  ({view,root}=db.beginView(s,h,d));
  assert.deepEqual(JSON.parse(db.viewReadText(view,root)),expected[i]);
  assert.deepEqual(db.snapshot(s),before);assert.equal(db.revision(s),rev);
 }
 const info=db.draftInfo(d),value=db.viewReadText(view,root);
 for(const [raw,code] of [['[]','INVALID_PATCH'],['[{"op":"add","path":"/x","value":-0}]','INVALID_NUMBER'],['[{"op":"add","path":"/x","value":{"a":1,"\\u0061":2}}]','INVALID_JSON'],['[{"op":"remove","path":"/missing"}]','INVALID_POINTER'],['[{"op":"replace","path":"","value":null}]','INVALID_ROOT'],['[{"op":"test","path":"/a","value":null}]','INVALID_PATCH']]){
  reject(()=>db.appendDraft(d,raw),code);assert.equal(db.viewReadText(view,root),value);assert.equal(db.draftInfo(d).operations,info.operations);assert.equal(db.draftInfo(d).bytes,info.bytes);
 }
 assert.ok(db.draftInfo(d).work>info.work);
 const patch=db.takeDraft(d);assert.deepEqual(patch,P);reject(()=>db.draftInfo(d),'STALE_TRANSACTION');reject(()=>db.nodeInfo(view,root),'STALE_TRANSACTION');
 assert.deepEqual(meter(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:groups.length}); // only explicit snapshot witnesses
 assert.deepEqual(db.proofInfo(s,h),proof);
 const cost=db.measureOperations(),r=await db.preparePatch(s,h,patch,{preview:true,timestamp:stamp});
 assert.equal(db.previewInfo(r.stage).operations,P.length);
 for(let i=0;i<P.length;i++){let t=db.previewText(r.stage,i,'operation');assert.equal(t.next,null);assert.deepEqual(JSON.parse(t.text),P[i]);}
 const nh=db.commit(s,r.stage);assert.deepEqual(cost(),{sha:2,encrypt:1,decrypt:0,headDecode:1,storeScan:0});
 assert.deepEqual(actual(s,nh,Buffer.from(proof.dictionary,'base64url')),P);
 assert.deepEqual(db.readState(s,nh),expected.at(-1));
 assert.equal((await db.openDatabase(s,nh)).status,'complete');assert.deepEqual(db.readState(s,nh),expected.at(-1));
 const stale=db.beginDraft(s,nh);({view,root}=db.beginView(s,nh,stale));db.invalidate(s);reject(()=>db.draftInfo(stale),'STALE_TRANSACTION');reject(()=>db.nodeInfo(view,root),'STALE_TRANSACTION');db.discardDraft(stale);
 // History and debug use the same verified ancestry; page reads are
 // crypto-free, selection is a detached replay and does not install a proof.
 const stable=db.snapshot(s),stableProof=db.proofInfo(s,nh),stableRev=db.revision(s);
 assert.deepEqual(db.entryInfo(s,nh),{available:false});reject(()=>db.entryLaunch(s,nh),'INVALID_JSON');
 const hist=await db.historyOpen(s,nh);assert.equal(hist.report.status,'complete');assert.equal(hist.count,2);
 const hc=db.measureOperations(),hp=db.historyPage(hist.history);assert.deepEqual(hc(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
 assert.deepEqual(hp.items.map(x=>[x.ordinal,x.head,x.previous,x.kind]),[[0,h,null,'genesis'],[1,nh,h,'patch']]);
 hp.items[0].head='forged';assert.equal(db.historyPage(hist.history).items[0].head,h);
 reject(()=>db.historyPage(hist.history,3),'INVALID_POINTER');
 await assert.rejects(db.historyEvent(hist.history,2,'debug'),e=>e.code==='INVALID_POINTER');
 const event=await db.historyEvent(hist.history,1,'debug');assert.equal(event.detailStatus,'complete');
 let detail=JSON.parse(db.viewReadText(event.view,event.root));assert.deepEqual(detail.payload,P);assert.equal(detail.previous,h);assert.equal(detail.timestamp,stamp);
 const raw=Buffer.from(detail.message,'base64url');assert.deepEqual(crypto.createHash('sha256').update(raw).digest(),Buffer.from(nh,'base64url').subarray(16));
 assert.deepEqual(detail.dictionaryPatch,Array.from(db.header(raw).A));
 reject(()=>db.resolvePointer(event.view,'/payload'),'INVALID_POINTER');
 const first=await db.historyEvent(hist.history,0,'history');assert.equal(first.detailStatus,'complete');assert.deepEqual(JSON.parse(db.viewReadText(first.view,first.root)).payload,S);
 reject(()=>db.nodeInfo(event.view,event.root),'STALE_TRANSACTION');db.endHistory(hist.history);
 reject(()=>db.historyPage(hist.history),'STALE_TRANSACTION');reject(()=>db.nodeInfo(first.view,first.root),'STALE_TRANSACTION');
 assert.deepEqual(db.snapshot(s),stable);assert.deepEqual(db.proofInfo(s,nh),stableProof);assert.equal(db.revision(s),stableRev);
 // Search crosses chunk boundary, returns bounded handles, supports cancellation
 // and selecting one result without retaining the result set.
 const big='a'.repeat(262143)+'😀needle'+'z'.repeat(10000);
 const rootValue={list:Array.from({length:203},()=>({k:'needle'})),big,entry:{type:'application/javascript',source:'export function main(){}',extra:'x'.repeat(10000)}};
 const e=await make(rootValue);assert.deepEqual(db.entryInfo(e.s,e.h),{available:true});assert.deepEqual(db.entryLaunch(e.s,e.h),{source:rootValue.entry.source,export:'main'});
 ({view,root}=db.beginView(e.s,e.h));
 await assert.rejects(db.searchView(view,''),x=>x.code==='INVALID_POINTER');
 await assert.rejects(db.searchView(view,'needle',true),x=>x.code==='STALE_TRANSACTION');
 let matches=await db.searchView(view,'needle');assert.equal(matches.items.length,200);assert.equal(matches.reachedEnd,false);
 let prev=matches.items[0];assert.equal(db.nodeInfo(view,prev).summary.text,'needle');
 matches=await db.searchView(view,'needle',true);assert.equal(matches.items.length,4);assert.equal(matches.reachedEnd,true);
 reject(()=>db.nodeInfo(view,prev),'STALE_TRANSACTION');let picked=matches.items.at(-1);assert.equal(db.nodePointer(view,picked),'/big');db.cancelRead(view,picked);
 assert.equal(db.nodeInfo(view,picked).summary.truncated,true);assert.equal(pages(view,picked,'value'),big);
 const pending=db.searchView(view,'absent');db.cancelRead(view);await assert.rejects(pending,x=>x.code==='STALE_TRANSACTION');
 db.endView(view);
 const empty=db.newStore(),diag=db.beginDiagnostic(empty,{status:'unselected',head:null});assert.deepEqual(JSON.parse(db.viewReadText(diag.view,diag.root)),{status:'unselected',head:null});db.endView(diag.view);
 // Stored depth remains unchanged; metadata wrappers add separate bounded UI depth.
 let deep=0;for(let i=0;i<31;i++)deep={x:deep};const deepDb=await make({deep});
 const dh=await db.historyOpen(deepDb.s,deepDb.h),de=await db.historyEvent(dh.history,0,'debug');
 let node=de.root;for(const key of ['payload','deep',...Array(31).fill('x')]){
  const page=db.children(de.view,node);const next=page.items.find(x=>db.nodeInfo(de.view,x,false).key.text===key);assert.ok(next);node=next;
 }
 assert.equal(db.nodeInfo(de.view,node).summary.text,'0');assert.equal(db.nodeInfo(de.view,node).depth,33);db.endHistory(dh.history);

 // N60: explicit negative/lease and bounded read witnesses, with exact state checks.
 const edgeValue={entry:{type:'application/javascript',source:'export function run(){}',export:'run'},array:[1,2],obj:{a:1},text:'x'.repeat(255)+'😀'};
 const edge=await make(edgeValue),es=edge.s,eh=edge.h,baseline=db.snapshot(es),er=db.revision(es);
 assert.equal(db.readText(es,eh,'/array'),'[1,2]');
 assert.equal(db.readText(es,eh,'/obj',true),'{"a":1}');
 assert.equal(db.entryLaunch(es,eh).export,'run');
 ({view,root}=db.beginView(es,eh));
 const summary=db.resolvePointer(view,'/text');
 assert.equal(db.nodeInfo(view,summary).summary.text,'x'.repeat(255));
 const ob=db.resolvePointer(view,'/obj');
 db.children(view,ob);db.releaseNode(view,ob);
 db.viewTextPage(view,summary,'value');db.releaseNode(view,summary);
 const longKey='x'.repeat(255)+'😀';
 const ed=db.beginDraft(es,eh);reject(()=>db.nodeInfo(view,root),'STALE_TRANSACTION');
 db.admitDraftInput(ed,10);
 for(const n of [-1,1.5,Infinity])reject(()=>db.admitDraftInput(ed,n),'RESOURCE_LIMIT');
 reject(()=>db.appendDraft(ed,null),'RESOURCE_LIMIT');
 for(const raw of ['{}','[null]','[{"op":"move","path":3,"from":0}]'])assert.throws(()=>db.appendDraft(ed,raw));
 const firstPatch=[{op:'add',path:'/obj/'+longKey,value:3}];
 db.appendDraft(ed,JSON.stringify(firstPatch)); // no active draft view
 ({view,root}=db.beginView(es,eh,ed));
 const key=db.resolvePointer(view,'/obj/'+longKey);
 assert.ok(db.nodePointer(view,key,true).endsWith('…'));
 assert.equal(db.nodePointer(view,key),'/obj/'+longKey);
 assert.deepEqual(db.children(view,db.resolvePointer(view,'/array'),2).items,[]);
 const arrNode=db.resolvePointer(view,'/array');
 assert.equal(db.viewReadText(view,arrNode,true),'[1,2]');
 assert.ok(db.draftInfo(ed).reserved>0);const reserve=db.draftInfo(ed).reserved;
 db.clearDraftClipboard(ed);assert.ok(db.draftInfo(ed).reserved<reserve);
 db.discardDraft(ed);reject(()=>db.nodeInfo(view,root),'STALE_TRANSACTION');
 assert.deepEqual(db.snapshot(es),baseline);assert.equal(db.revision(es),er);
 const hs=await db.historyOpen(es,eh,{guard:()=>{}});assert.equal(hs.report.status,'complete');
 reject(()=>db.beginDraft(es,eh),'STALE_TRANSACTION');
 reject(()=>db.beginView(es,eh),'STALE_TRANSACTION');
 assert.deepEqual(db.historyPage(hs.history,1).items,[]);
 await assert.rejects(db.historyEvent(hs.history,0,'bad'),e=>e.code==='INVALID_POINTER');
 const detail2=await db.historyEvent(hs.history,0,'history',{guard:()=>{}});
 const detailRoot=detail2.root;assert.equal(JSON.parse(db.viewReadText(detail2.view,detailRoot)).head,eh);
 db.endHistory(hs.history);db.endHistory(hs.history);
 const q=db.beginView(e.s,e.h);
 const searching=db.searchView(q.view,'absent');
 await assert.rejects(db.searchView(q.view,'absent'),e=>e.code==='STALE_TRANSACTION');
 reject(()=>db.nodeInfo(q.view,q.root),'STALE_TRANSACTION');
 reject(()=>db.resolvePointer(q.view,''),'STALE_TRANSACTION');
 db.cancelRead(q.view);await assert.rejects(searching,e=>e.code==='STALE_TRANSACTION');
 reject(()=>db.cancelRead(q.view,{}),'STALE_TRANSACTION');
 db.cancelRead({});db.endView(q.view);
 const badEntry=await make({entry:{type:'application/javascript',source:'export function main(){}',export:7}});
 assert.equal(db.entryInfo(badEntry.s,badEntry.h).available,true);
 reject(()=>db.entryLaunch(badEntry.s,badEntry.h),'INVALID_JSON');
 const noEntry=await make({});
 assert.deepEqual(db.entryInfo(noEntry.s,noEntry.h),{available:false});
 reject(()=>db.entryLaunch(noEntry.s,noEntry.h),'INVALID_JSON');
 // Retained trusted debug API: exact decrypted messages, legacy coverage regression.
 const full=JSON.parse(await db.debugDatabase(s,nh,{guard:()=>{}}));
 assert.equal(full.status,'complete');assert.equal(full.records.length,2);
 assert.deepEqual(full.records[0].payload,S);assert.deepEqual(full.records[1].payload,P);
 assert.equal(full.records[1].message,detail.message);
 const blankExport=await make({entry:{type:'application/javascript',source:'export function main(){}',export:''}});
 assert.equal(db.entryLaunch(blankExport.s,blankExport.h).export,'main');
 // Real WebCrypto failure injection in this isolated process; no ciphertext or
 // proof mutation. Recheck the untouched store using normal WebCrypto afterward.
 const fault=await make({x:1}),faultBefore=db.snapshot(fault.s),faultProof=db.proofInfo(fault.s,fault.h),subtle=globalThis.crypto.subtle,decrypt=subtle.decrypt;
 let historyFault=await db.historyOpen(fault.s,fault.h);
 try{
  subtle.decrypt=async()=>{throw Error('injected authentication failure');};
  const unavailable=await db.historyEvent(historyFault.history,0,'debug');
  assert.equal(unavailable.detailStatus,'unavailable');assert.equal(unavailable.report.status,'broken');
  db.endHistory(historyFault.history);
  const noHistory=await db.historyOpen(fault.s,fault.h);assert.equal(noHistory.report.status,'broken');assert.equal(noHistory.history,undefined);
 }finally{subtle.decrypt=decrypt;}
 assert.deepEqual(db.snapshot(fault.s),faultBefore);assert.deepEqual(db.proofInfo(fault.s,fault.h),faultProof);
 assert.equal((await db.verifyDatabase(fault.s,fault.h)).status,'complete');
 // Saturate real view handles; a search which exceeds the remaining
 // capacity must release its own result handles and leave old ones valid.
 const saturation=await make({a:Array(1024).fill('match')});
 const sat=db.beginView(saturation.s,saturation.h),satArray=db.resolvePointer(sat.view,'/a'),retained=[];
 for(let i=0;i<15;i++)retained.push(...db.children(sat.view,satArray,i*64).items);
 await assert.rejects(db.searchView(sat.view,'match'),{code:'RESOURCE_LIMIT'});
 assert.equal(db.nodeInfo(sat.view,retained[0]).summary.text,'match');
 await assert.rejects(db.searchView(sat.view,'match',true),{code:'STALE_TRANSACTION'});
 for(const n of retained)db.releaseNode(sat.view,n);
 assert.equal((await db.searchView(sat.view,'match')).items.length,200);
 db.endView(sat.view);
 // A06: actual UTF-8 byte sums, all children and every continuation.
 const dense=Object.fromEntries(Array.from({length:205},(_,i)=>[String(i).padStart(3,'0')+'界'.repeat(253),'界'.repeat(254)+'😀']));
 dense['\\\u0001'.repeat(128)]='é'.repeat(256);
 const denseDB=await make(dense),dv=db.beginView(denseDB.s,denseDB.h);
 const bytesOf=n=>{const x=db.nodeInfo(dv.view,n,false);return Buffer.byteLength(x.key.text)+Buffer.byteLength(x.summary.text);};
 const seen=[];let maxChildren=0;
 for(let at=0;;){
  const p=db.children(dv.view,dv.root,at),sum=p.items.reduce((a,n)=>a+bytesOf(n),0);
  assert.ok(p.items.length<=64&&sum<=65536);maxChildren=Math.max(maxChildren,sum);
  for(const n of p.items){
   const x=db.nodeInfo(dv.view,n,false),k=pages(dv.view,n,'key');
   assert.equal(x.key.truncated,k.length>x.key.text.length);
   assert.ok(k.startsWith(x.key.text)&&dense[k].startsWith(x.summary.text));
   assert.equal(x.summary.truncated,dense[k].length>x.summary.text.length);
   assert.equal(pages(dv.view,n,'value'),dense[k]);seen.push(k);db.releaseNode(dv.view,n);
  }
  if(p.next===null)break;at=p.next;
 }
 assert.deepEqual(seen,Object.keys(dense));
 let result=await db.searchView(dv.view,'界'),found=[],maxSearch=0;
 for(;;){
  const sum=result.items.reduce((a,n)=>a+bytesOf(n),0);
  assert.ok(result.items.length<=200&&sum<=262144);maxSearch=Math.max(maxSearch,sum);
  found.push(...result.items.map(n=>db.nodePointer(dv.view,n)));
  if(result.reachedEnd)break;
  assert.equal(result.limited,false);const old=result.items[0];
  result=await db.searchView(dv.view,'界',true);
  reject(()=>db.nodeInfo(dv.view,old),'STALE_TRANSACTION');
 }
 assert.deepEqual(found,Object.keys(dense).slice(0,205).map(k=>'/'+db.escapePtr(k)));
 const kept=result.items[0];db.cancelRead(dv.view,kept);
 assert.equal(pages(dv.view,kept,'key'),Object.keys(dense)[200]);
 db.endView(dv.view);
 console.log('N60 A06 SUMMARY BYTES PASS',JSON.stringify({maxChildren,maxSearch,children:seen.length,search:found.length}));
 console.log('N60 SEARCH HANDLE REFUSAL/RELEASE PASS');
 console.log('N60 CORE LEASE/READ/ENTRY EDGE WITNESSES PASS');
 console.log('N60 U1 CORE HISTORY/SEARCH/DIAGNOSTIC PASS');
 console.log('N60 U1 A/B NODE PASS: '+P.length+' operations, '+groups.length+' independent prefix oracles, exact stage and replay');
})().catch(e=>{console.error(e);process.exitCode=1;});
