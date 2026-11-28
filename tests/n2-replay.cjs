'use strict';
// Изолированная модель транзакции и двух проходов. JSON Patch — baseline API
// только для внешнего сравнения; НЕ новый production core и НЕ полный RFC oracle.
const codec=require('./n2-codec.cjs'),j=require('./protocol5-json-prototype.cjs');
const db=require('../src/core-node.cjs');
const {createHash,createCipheriv}=require('node:crypto');
const {cat,empty,delta,applyDelta,encode,decode,message,header}=codec;
const sha=async b=>new Uint8Array(await crypto.subtle.digest('SHA-256',b));
const b64=b=>Buffer.from(b).toString('base64url'),raw=s=>new Uint8Array(Buffer.from(s,'base64url'));
const equal=(a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))===0;
const fail=code=>{throw Object.assign(Error(code),{code});};
const need=(ok,code)=>{if(!ok)fail(code);};
const exact=h=>typeof h==='string'&&/^[A-Za-z0-9_-]{64}$/.test(h);
async function seal(M,previous,stats={}){
 const h=await sha(M);stats.sha=(stats.sha||0)+1;
 const id=(await sha(previous||h)).slice(0,16);stats.sha++;
 const key=await crypto.subtle.importKey('raw',h,'AES-GCM',false,['encrypt']);
 const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:id.slice(0,12),tagLength:128},key,M));stats.encrypt=(stats.encrypt||0)+1;
 return {head:b64(cat(id,h)),id:b64(id),ct:b64(ct)};
}
function independentSeal(M,previous){
 const h=createHash('sha256').update(M).digest(),id=createHash('sha256').update(previous||h).digest().subarray(0,16);
 const a=createCipheriv('aes-256-gcm',h,id.subarray(0,12)),ct=Buffer.concat([a.update(M),a.final(),a.getAuthTag()]);
 return {head:b64(cat(id,h)),id:b64(id),ct:b64(ct)};
}
async function authenticated(records,head,stats={},remaining=128*1024*1024){
 need(exact(head),'INVALID_HEAD');const b=raw(head),id=b.subarray(0,16),h=b.subarray(16);
 const s=records[b64(id)];need(typeof s==='string','MISSING_RECORD');
 need(s.length<=Math.ceil((codec.MAXC+154)*4/3),'RESOURCE_LIMIT');
 const n=Math.floor(s.length*3/4);need(n>=16,'INVALID_RECORD');need(n-16<=remaining,'RESOURCE_LIMIT');
 need(/^[A-Za-z0-9_-]+$/.test(s),'INVALID_RECORD');const ciphertext=raw(s);need(b64(ciphertext)===s,'INVALID_RECORD');
 const key=await crypto.subtle.importKey('raw',h,'AES-GCM',false,['decrypt']);
 let M;try{M=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:id.slice(0,12),tagLength:128},key,ciphertext));}catch{fail('INVALID_GCM');}
 need(equal(await sha(M),h),'HASH_MISMATCH');stats.headers=(stats.headers||0)+1;
 const v=header(M);need(equal((await sha(v.previous||h)).subarray(0,16),id),'ADDRESS_MISMATCH');return {...v,bytes:M.length,head};
}
function transition(S,D,v,stats={},limit=codec.MAX){
 const nextD=applyDelta(D,v.A);stats.decodes=(stats.decodes||0)+1;
 const B=decode(v.C,nextD,limit,stats);const P=j.parseBytes(B,{maxBytes:limit,maxNodes:600000,maxDepth:32});
 let next;if(v.previous===null){need(S===undefined,'INVALID_EVENT');next=P;}
 else{need(Array.isArray(P)&&P.length>0&&P.length<=10000,'INVALID_PATCH');for(const op of P)need(!(op.op==='remove'&&op.path==='')&&!(op.op==='move'&&op.from===''),'INVALID_PATCH');next=db.patch(S,P);}
 j.root(next);return {S:next,D:nextD,bytes:B.length};
}
async function replay(records,head,{maxReverse=128*1024*1024,maxForward=128*1024*1024,stats={}}={}){
 let at=head,n=0;const events=[],seen=new Set();let start=performance.now();
 while(true){need(events.length<20000,'RESOURCE_LIMIT');const v=await authenticated(records,at,stats,maxReverse-n);
  const id=b64(raw(at).subarray(0,16));need(!seen.has(id),'CYCLE');seen.add(id);
  n+=v.bytes;need(n<=maxReverse,'RESOURCE_LIMIT');events.push(v);if(!v.previous)break;at=b64(v.previous);
 }
 stats.reverseMs=performance.now()-start;start=performance.now();
 let S,D=empty(),u=0;for(const v of events.reverse()){
  const p=transition(S,D,v,stats,Math.min(codec.MAX,maxForward-u));S=p.S;D=p.D;u+=p.bytes;
 }
 stats.forwardMs=performance.now()-start;return {head,S,D,reverseBytes:n,forwardBytes:u,events:events.length};
}
async function prepare(context,P,stamp='2026-01-01T00:00:00.000Z'){
 const rev=context.rev,prev=context.proof;const stats={headDecode:0,decrypt:0,scans:0};if(!prev)need(Object.keys(context.records).length===0,'INVALID_EVENT');
 // Bounded baseline measurement is conservative for research; future root cap is separate.
 db.assertJson(P);
 function materialized(v){if(typeof v==='number')need(j.validNumber(v),'INVALID_NUMBER');else if(typeof v==='string')need(j.scalar(v),'INVALID_JSON');else if(v!==null&&typeof v==='object')for(const [key,x] of Object.entries(v)){need(j.scalar(key),'INVALID_JSON');materialized(x);}}
 materialized(P);
 const B=new TextEncoder().encode(JSON.stringify(P)),A=delta(prev?.D||empty(),B,stats),D=applyDelta(prev?.D||empty(),A),C=encode(B,D,stats);
 const previous=prev?raw(prev.head):null;if(previous)stats.headDecode++;const M=message(previous,stamp,A,C);
 // Validate candidate against exact bytes, reuse stage; this is a research witness,
 // not optimized production writer. Decode here accounts extra local work, not AES decrypt.
 const result=transition(prev?.S,prev?.D||empty(),header(M),{},codec.MAX);
 const sealed=await seal(M,previous,stats);
 return {rev,prior:prev,proof:{head:sealed.head,S:result.S,D},sealed,M,B,A,C,stats};
}
function commit(context,stage,{overwrite=false}={}){
 need(context.rev===stage.rev&&context.proof===stage.prior,'STALE_TRANSACTION');
 need(!Object.hasOwn(context.records,stage.sealed.id)||overwrite,'SUCCESSOR_OCCUPIED');
 context.records[stage.sealed.id]=stage.sealed.ct;context.proof=stage.proof;context.rev++;
}
module.exports={seal,independentSeal,authenticated,transition,replay,prepare,commit,b64,raw};
