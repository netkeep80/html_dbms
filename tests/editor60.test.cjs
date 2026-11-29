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
 console.log('N60 U1 A/B NODE PASS: '+P.length+' operations, '+groups.length+' independent prefix oracles, exact stage and replay');
})().catch(e=>{console.error(e);process.exitCode=1;});
