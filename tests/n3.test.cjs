'use strict';
const assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto'),fs=require('node:fs');
const db=require('../src/core-node.cjs');
const stamp='2026-01-01T00:00:00.000Z',bytes=x=>new Uint8Array(Buffer.from(x,'hex')),hex=x=>Buffer.from(x).toString('hex');
const b64=x=>Buffer.from(x).toString('base64url'),raw=x=>Buffer.from(x,'base64url'),B=x=>new TextEncoder().encode(JSON.stringify(x));
function literal(b){const parts=[Buffer.alloc(4)];parts[0].writeUInt32BE(b.length);for(let i=0;i<b.length;i+=128){const s=b.subarray(i,i+128);parts.push(Buffer.from([s.length-1]),s);}return Buffer.concat(parts);}
function rawMessage(b,prev=null,a=Buffer.alloc(0)){return Buffer.concat([prev?Buffer.concat([Buffer.from([1]),raw(prev),Buffer.from(stamp)]):Buffer.from([0]),Buffer.from([a.length]),a,literal(b)]);}
function seal(M,prev=null,overrideH=null,overrideID=null){
 const H=overrideH||crypto.createHash('sha256').update(M).digest(),id=overrideID||crypto.createHash('sha256').update(prev?raw(prev):H).digest().subarray(0,16);
 const a=crypto.createCipheriv('aes-256-gcm',H,id.subarray(0,12)),ct=Buffer.concat([a.update(M),a.final(),a.getAuthTag()]);
 return {id:b64(id),head:b64(Buffer.concat([id,H])),ct:b64(ct)};
}
function place(s,v){db.writePhysical(s,v.id,v.ct);return v.head;}
function unseal(store,head){
 const h=raw(head),id=h.subarray(0,16),key=h.subarray(16),ct=raw(db.readCipher(store,b64(id))),a=crypto.createDecipheriv('aes-256-gcm',key,id.subarray(0,12));
 a.setAuthTag(ct.subarray(-16));const M=Buffer.concat([a.update(ct.subarray(0,-16)),a.final()]);
 assert.deepEqual(crypto.createHash('sha256').update(M).digest(),key);return M;
}
const make=async(S={})=>{const s=db.newStore(),g=await db.genesis(s,S,{publish:true});db.commit(s,g.stage);return [s,g.head];};
async function append(s,h,P,opts={}){const t=await db.preparePatch(s,h,P,{timestamp:stamp,...opts});db.commit(s,t.stage,{overwrite:opts.overwrite===true});return t.head;}
async function golden(){
 assert.equal(db.W,16384);const x=JSON.parse(cp.execFileSync('python3',['tests/n2-oracle.py'],{encoding:'utf8',maxBuffer:16*1024*1024}));
 for(const v of [...x.vectors,...x.cases]){const d=bytes(v.D),b=bytes(v.B),a=db.dictionaryDelta(d,b),D=db.applyDelta(d,a),C=db.compress(b,D);assert.equal(hex(a),v.delta);assert.equal(hex(D),v.nextD);assert.equal(hex(C),v.C);assert.equal(hex(db.decompress(C,D)),v.B);}
 const s=db.newStore(),staticGold=require('./n2-golden.json');let h=null;
 for(let i=0;i<x.vectors.length;i++){
  const v=x.vectors[i],p=JSON.parse(Buffer.from(v.B,'hex').toString()),t=h?await db.preparePatch(s,h,p,{timestamp:stamp}):await db.genesis(s,p);
  assert.equal(t.head,v.head);db.commit(s,t.stage);const M=unseal(s,t.head);assert.equal(hex(M),v.M);
  const independent=seal(M,h);assert.equal(db.readCipher(s,independent.id),independent.ct);assert.equal(db.proofInfo(s,t.head).dictionary,b64(bytes(v.nextD)));
  if(i<2){assert.equal(staticGold[i].head,t.head);assert.equal(staticGold[i].ciphertext,independent.ct);}
  h=t.head;
 }
 const full=new Uint8Array(16384).fill(1),a=new Uint8Array(64).fill(2),D=db.applyDelta(full,a);
 assert.equal(D.length,16384);assert.deepEqual(D.slice(0,-64),full.slice(64));assert.deepEqual(D.slice(-64),a);assert.equal(full.at(-1),1);
 assert.throws(()=>db.applyDelta(full,new Uint8Array(65)),{code:'INVALID_DICTIONARY_PATCH'});
 for(const c of [Uint8Array.of(0,0,0,4,129,0,0),Uint8Array.of(0,0,0,4,129,0,1),Uint8Array.of(0,0,0,0,1),Uint8Array.of(0,0,0,2,1,1)])assert.throws(()=>db.decompress(c));
 const overlap=Uint8Array.of(0,0,0,8,0,97,132,0,1);assert.equal(Buffer.from(db.decompress(overlap)).toString(),'aaaaaaaa');
 console.log('N3 GOLDEN PRODUCTION PASS',x.vectors.length,x.cases.length);
}
function pointers(){
 const v=JSON.parse(cp.execFileSync('python3',['tests/n3-oracle.py'],{encoding:'utf8',maxBuffer:32*1024*1024}));let ok=0;
 for(const c of v){const before=JSON.stringify(c.S);if(c.ok){assert.deepEqual(db.patch(c.S,c.P),c.expected);ok++;}else assert.throws(()=>db.patch(c.S,c.P));assert.equal(JSON.stringify(c.S),before);}
 console.log('N3 RFC ORACLE PASS',JSON.stringify({cases:v.length,accepted:ok,rejected:v.length-ok}));
}
async function dictionaryHistory(){
 const [s,g]=await make({x:''});let h=g,D=new Uint8Array(),checkpoints=[];
 D=db.applyDelta(D,db.header(unseal(s,g)).A);
 for(let i=0;i<300;i++){
  const salt=i.toString(16).padStart(8,'0'),P=[{op:'replace',path:'/x',value:('v'+salt+'Q').repeat(30)}];
  h=await append(s,h,P);const A=db.header(unseal(s,h)).A;D=db.applyDelta(D,A);
  assert.equal(db.proofInfo(s,h).dictionary,b64(D));if([0,100,256,299].includes(i))checkpoints.push({h,D:hex(D),S:db.readState(s,h),counters:db.proofInfo(s,h).counters});
 }
 const final=db.proofInfo(s,h);assert.equal(raw(final.dictionary).length,16384,'FIFO history reaches full W');
 for(const x of checkpoints){const d=db.adoptStore(db.snapshot(s));assert.equal((await db.openDatabase(d,x.h)).status,'complete');assert.equal(hex(raw(db.proofInfo(d,x.h).dictionary)),x.D);assert.deepEqual(db.proofInfo(d,x.h).counters,x.counters);assert.deepEqual(db.readState(d,x.h),x.S);}
 console.log('N3 FIFO HISTORY PASS',JSON.stringify({events:301,bytes:raw(final.dictionary).length,checkpoints:checkpoints.length}));
}
async function negative(){
 for(const [text,code] of [['{"a":1,"\\u0061":2}','INVALID_JSON'],['{"x":9007199254740993}','INVALID_NUMBER'],['{"x":1.00000000000000001}','INVALID_NUMBER'],['{"x":-0}','INVALID_NUMBER'],['{"x":1e-400}','INVALID_NUMBER'],['{"x":1e309}','INVALID_NUMBER'],['{"x":"\\ud800"}','INVALID_JSON'],['\ufeff{}','INVALID_JSON'],['null','INVALID_ROOT']]){
  const s=db.newStore(),h=place(s,seal(rawMessage(Buffer.from(text))));const v=await db.verifyDatabase(s,h);assert.equal(v.status,'invalid-content',text);assert.equal(v.code,code,text);
  await assert.rejects(db.recover(s,h,h,{confirm:true}),{code:'RECOVERY_DENIED'});
 }
 for(const b of [[0xc0,0xaf],[0x22,0xff,0x22],[0xed,0xa0,0x80]]){const s=db.newStore(),h=place(s,seal(rawMessage(Buffer.from(b))));assert.equal((await db.verifyDatabase(s,h)).code,'INVALID_JSON');}
 const s=db.newStore(),g=seal(rawMessage(Buffer.from('{}')));let h=place(s,g),ct=raw(g.ct);ct[0]^=1;db.writePhysical(s,g.id,b64(ct));assert.equal((await db.verifyDatabase(s,h)).code,'INVALID_GCM');
 h=place(s,seal(rawMessage(Buffer.from('{}')),null,Buffer.alloc(32,42)));assert.equal((await db.verifyDatabase(s,h)).code,'HASH_MISMATCH');
 h=place(s,seal(rawMessage(Buffer.from('{}')),null,null,Buffer.alloc(16,42)));assert.equal((await db.verifyDatabase(s,h)).code,'ADDRESS_MISMATCH');
 for(const [M,code] of [[Buffer.from([0,65,0,0,0,0]),'INVALID_DICTIONARY_PATCH'],[Buffer.from([0,0,0,0,0,4,129,0,0]),'INVALID_DICTIONARY_INDEX'],[Buffer.from([0,0,255,255,255,255]),'RESOURCE_LIMIT']]){
  const a=db.newStore(),x=place(a,seal(M));const v=await db.verifyDatabase(a,x);assert.equal(v.code,code);assert.equal(v.status,code==='RESOURCE_LIMIT'?'limited':'invalid-content');await assert.rejects(db.recover(a,x,x,{confirm:true}),{code:'RECOVERY_DENIED'});
 }
 assert.throws(()=>db.parseStore('{"format":"HTML_DBMS/4","records":{}}'),{code:'UNSUPPORTED_STORAGE'});
 assert.throws(()=>db.parseStore('{"format":"HTML_DBMS/5","head":null,"head":null,"records":{}}'),{code:'INVALID_JSON'});
 console.log('N3 AUTHENTICATED NEGATIVES PASS');
}
async function atomic(){
 const [s,g]=await make({a:[1],b:{'':null,'a/b':1,'~':2}}),p=[{op:'add',path:'/a/-',value:{n:1}},{op:'copy',from:'/b/a~1b',path:'/b/~0'}];
 const before=db.snapshot(s),info=db.proofInfo(s,g),rev=db.revision(s);
 let t=await db.preparePatch(s,g,p,{timestamp:stamp});db.cancel(t.stage);
 assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,g),info);
 assert.throws(()=>db.commit(s,t.stage),{code:'STALE_TRANSACTION'});
 await assert.rejects(db.preparePatch(s,g,[{op:'replace',path:'',value:null}]),{code:'INVALID_ROOT'});
 await assert.rejects(db.preparePatch(s,g,[{op:'add',path:'/x',value:-0}]),{code:'INVALID_NUMBER'});
 assert.deepEqual(db.snapshot(s),before);assert.equal(db.revision(s),rev);
 const measure=db.measureOperations();t=await db.preparePatch(s,g,p,{timestamp:stamp});let h=db.commit(s,t.stage);assert.deepEqual(measure(),{sha:2,encrypt:1,decrypt:0,headDecode:1,storeScan:0});
 const detached=db.adoptStore(db.snapshot(s));assert.equal((await db.openDatabase(detached,h)).status,'complete');assert.deepEqual(db.proofInfo(detached,h).counters,db.proofInfo(s,h).counters);assert.equal(db.proofInfo(detached,h).dictionary,db.proofInfo(s,h).dictionary);
 assert.deepEqual(db.readState(detached,h),{a:[1,{n:1}],b:{'':null,'a/b':1,'~':1}});
 // Values returned to trusted callers are detached, not proof aliases.
 const value=db.readState(s,h);value.a.push(9);assert.equal(db.readState(s,h,'/a').length,2);
 const stage=await db.preparePatch(s,h,[{op:'add',path:'/v',value:2}],{timestamp:stamp});db.unpublish(s);assert.throws(()=>db.commit(s,stage.stage),{code:'STALE_TRANSACTION'});db.cancel(stage.stage);
 const old=h,oldTail=await append(s,h,[{op:'add',path:'/tail',value:3}]);assert.equal((await db.openDatabase(s,g)).status,'complete');assert.equal(db.proofInfo(s,g).dictionary,info.dictionary);
 const branch=await db.preparePatch(s,g,[{op:'add',path:'/new',value:true}],{timestamp:stamp});assert.ok(branch.occupied);const snap=db.snapshot(s);assert.throws(()=>db.commit(s,branch.stage),{code:'SUCCESSOR_OCCUPIED'});assert.deepEqual(db.snapshot(s),snap);
 h=db.commit(s,branch.stage,{overwrite:true});assert.equal((await db.verifyDatabase(s,old)).status,'broken');assert.equal((await db.verifyDatabase(s,h)).status,'complete');
 // Known independently verified adjacent recovery is required, not caller's fabricated report.
 await assert.rejects(db.recover(s,oldTail,g,{confirm:false}),{code:'RECOVERY_DENIED'});await assert.rejects(db.recover(s,old,g,{confirm:true}),{code:'RECOVERY_DENIED'});const z=await db.recover(s,oldTail,g,{confirm:true});assert.equal(z.head,g);assert.equal(z.keptInvalidSlot,db.physicalId(h));assert.deepEqual(z.deleted,[db.physicalId(oldTail)]);assert.equal((await db.verifyDatabase(s,g)).status,'complete');assert.equal((await db.verifyDatabase(s,h)).status,'complete');
 // Intermediate amplification before final remove must fail, even if result small.
 const [big,bh]=await make({a:'x'.repeat(1024*1024)});const prior=db.snapshot(big),proof=db.proofInfo(big,bh);
 const ops=Array.from({length:40},(_,i)=>({op:'copy',from:'/a',path:'/x'+i}));ops.push(...Array.from({length:40},(_,i)=>({op:'remove',path:'/x'+i})));
 await assert.rejects(db.preparePatch(big,bh,ops),{code:'RESOURCE_LIMIT'});assert.deepEqual(db.snapshot(big),prior);assert.deepEqual(db.proofInfo(big,bh),proof);
 console.log('N3 ATOMIC COUNTER PARITY, OVERWRITE, RECOVERY AND METRICS PASS');
}
async function stabilization(){
 const [s,g]=await make({a:[]}),h=await append(s,g,[{op:'add',path:'/a/-',value:1}]),before=db.snapshot(s),proof=db.proofInfo(s,h);
 const sub=globalThis.crypto.subtle,original=sub.decrypt;let active=0,peak=0,calls=0,entered,release;
 const start=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;});
 sub.decrypt=async function(...args){active++;peak=Math.max(peak,active);calls++;try{const result=await original.apply(this,args);if(calls===1){entered();await gate;}return result;}finally{active--;}};
 try{
  const first=db.openDatabase(s,g),firstResult=Promise.allSettled([first]);await start;
  const rest=Array.from({length:31},()=>db.openDatabase(s,h)),settled=Promise.allSettled(rest);release();
  const all=[...(await firstResult),...(await settled)];
  assert.equal(peak,1);assert.equal(calls,3);assert.equal(all.at(-1).value.status,'complete');
  assert.ok(all.slice(0,-1).every(x=>x.status==='rejected'&&x.reason.code==='STALE_TRANSACTION'));
  assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);
  console.log('N3-A01 PASS',JSON.stringify({requests:32,peakDecrypt:peak,decryptCalls:calls,stale:31}));
 }finally{sub.decrypt=original;release();}
 const p=[{op:'add',path:'/a/-',value:2}],t=await db.preparePatch(s,h,p),u=await db.preparePatch(s,h,p);
 assert.throws(()=>db.commit(s,t.stage),{code:'STALE_TRANSACTION'});
 await assert.rejects(db.verifyDatabase(s,h),{code:'STALE_TRANSACTION'});
 const another=db.adoptStore(before);await assert.rejects(db.openDatabase(another,h),{code:'STALE_TRANSACTION'});await assert.rejects(db.genesis(db.newStore(),{}),{code:'STALE_TRANSACTION'});
 await db.openDatabase(s,h);assert.throws(()=>db.commit(s,u.stage),{code:'STALE_TRANSACTION'});
 const v=await db.preparePatch(s,h,p);db.invalidate(s);assert.throws(()=>db.commit(s,v.stage),{code:'STALE_TRANSACTION'});
 assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);
 console.log('N3-A02 STAGE INVALIDATION PASS');
 const [physical,root]=await make({x:0}),size=db.LIMITS.containerBytes,ct='A'.repeat(size/2-512);
 db.writePhysical(physical,b64(Buffer.alloc(16,1)),ct);db.writePhysical(physical,b64(Buffer.alloc(16,2)),ct);
 const stored=db.storeInfo(physical),snap=db.snapshot(physical),text=JSON.stringify(snap),parsed=db.parseStore(text);
 assert.equal(text.length,stored.bytes);assert.deepEqual(db.storeInfo(parsed),stored);
 assert.equal((await db.openDatabase(parsed,root)).status,'complete');await db.openDatabase(physical,root);
 const prior=db.proofInfo(physical,root),value=Array.from({length:128},(_,i)=>crypto.createHash('sha256').update(String(i)).digest('hex')).join(''),finish=db.measureOperations();
 await assert.rejects(db.preparePatch(physical,root,[{op:'add',path:'/overflow',value}]),{code:'RESOURCE_LIMIT'});
 assert.equal(finish().encrypt,0);assert.deepEqual(db.snapshot(physical),snap);assert.deepEqual(db.proofInfo(physical,root),prior);
 assert.throws(()=>db.writePhysical(physical,b64(Buffer.alloc(16,3)),'A'.repeat(2048)),{code:'RESOURCE_LIMIT'});
 assert.deepEqual(db.storeInfo(physical),stored);console.log('N3-A03 CONTAINER PASS',JSON.stringify({bytes:stored.bytes,limit:size,reopen:'complete',refusedBeforeEncrypt:true}));
}
(async()=>{await stabilization();await golden();pointers();await negative();await atomic();await dictionaryHistory();console.log('N3 PRODUCTION CORE PASS');})().catch(e=>{console.error(e);process.exitCode=1;});
