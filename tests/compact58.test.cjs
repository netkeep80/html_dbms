'use strict';
const assert=require('node:assert/strict'),db=require('../src/core-node.cjs'),crypto=require('node:crypto'),cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const MiB=1024*1024;
const template={format:'html',templateBytes:150000,templateNodes:256};
const code=c=>e=>e.code===c;
async function create(api,S,publish=true){const s=api.newStore(),g=await api.genesis(s,S,{publish});api.commit(s,g.stage);return {s,h:g.head};}
async function patch(api,s,h,P){const x=await api.preparePatch(s,h,P,{timestamp:'2026-11-29T00:00:00.000Z'});return api.commit(s,x.stage);}
function events(data,h){
 const out=[];while(h){
  const raw=Buffer.from(h,'base64url'),id=raw.subarray(0,16),key=raw.subarray(16),ct=Buffer.from(data.records[id.toString('base64url')],'base64url');
  const d=crypto.createDecipheriv('aes-256-gcm',key,id.subarray(0,12));d.setAuthTag(ct.subarray(-16));
  const M=Buffer.concat([d.update(ct.subarray(0,-16)),d.final()]);
  assert.deepEqual(crypto.createHash('sha256').update(M).digest(),key);
  assert.deepEqual(crypto.createHash('sha256').update(M[0]?M.subarray(1,49):key).digest().subarray(0,16),id);
  out.push({head:h,M:M.toString('hex')});h=M[0]?M.subarray(1,49).toString('base64url'):null;
 }
 return out.reverse();
}
function independent(source,h,target,h2){
 const input={source:events(source,h),candidate:events(target,h2),candidate_slots:Object.keys(target.records)};
 const result=cp.execFileSync('python3',['tests/compact58-oracle.py'],{input:JSON.stringify(input),encoding:'utf8',maxBuffer:16*MiB});
 return JSON.parse(result);
}
async function compact(api,s,h,publish=false){
 const before=api.snapshot(s),proof=api.proofInfo(s,h),rev=api.revision(s);
 const finish=api.measureOperations(),r=await api.prepareCompact(s,h,{publish}),x=api.compactExport(r.candidate,template);
 const counts=finish();assert.deepEqual(counts,{sha:4,encrypt:1,decrypt:1,headDecode:1,storeScan:0});
 assert.equal(r.info.events,proof.counters.events);assert.equal(r.info.count,Object.keys(before.records).length);
 assert.equal(r.info.sourceHead,h);assert.equal(r.info.head,x.info.head);
 assert.equal(r.info.sourcePublication,before.head);assert.equal(x.data.head,publish?r.info.head:null);
 assert.equal(r.info.beforeBytes,Buffer.byteLength(JSON.stringify(before)));
 assert.equal(r.info.afterBytes,Buffer.byteLength(JSON.stringify(x.data)));
 assert.equal(r.info.deltaBytes,r.info.afterBytes-r.info.beforeBytes);
 assert.equal(x.expectedBytes,template.templateBytes+r.info.afterBytes);
 assert.equal(Object.keys(x.data.records).length,1);assert.ok(Object.isFrozen(x.data)&&Object.isFrozen(x.data.records)&&Object.isFrozen(r.candidate));
 const c=api.measureOperations();api.finishCompact(r.candidate,x.expectedBytes);assert.deepEqual(c(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
 assert.throws(()=>api.finishCompact(r.candidate,x.expectedBytes),code('STALE_TRANSACTION'));
 api.cancelCompact(r.candidate);api.cancelCompact(r.candidate);
 assert.deepEqual(api.snapshot(s),before);assert.deepEqual(api.proofInfo(s,h),proof);assert.equal(api.revision(s),rev);
 assert.throws(()=>api.compactInfo(r.candidate),code('STALE_TRANSACTION'));
 return {data:x.data,info:r.info};
}
async function reopen(api,x){const t=api.adoptStore(x.data);const report=await api.openDatabase(t,x.info.head);assert.equal(report.status,'complete');assert.equal(report.events,1);return t;}
async function fixture(api=db){
 const S=JSON.parse('{"":null,"a/b":{"~":true,"__proto__":"safe","constructor":1.5},"array":[false,1,"😀"],"$refs":{"alias":"user data"},"entry":null}');
 S.numbers=[0,0.1,Number.MIN_VALUE,Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER];S.unicode='e\u0301😀';
 const {s,h:g}=await create(api,S),h=await patch(api,s,g,[{op:'move',from:'/array/0',path:'/array/2'},{op:'copy',from:'/a~1b',path:'/copied'},{op:'add',path:'/removed',value:7}]);
 const end=await patch(api,s,h,[{op:'remove',path:'/removed'},{op:'replace',path:'/a~1b/~0',value:false}]);
 const other=await create(api,{unrelated:'not transferred'});for(const [id,ct] of Object.entries(api.snapshot(other.s).records))api.writePhysical(s,id,ct);
 await api.openDatabase(s,h);
 const old=api.snapshot(s),x=await compact(api,s,h,false);
 assert.equal(x.info.events,2);assert.equal(x.info.count,4);assert.equal(x.info.documents,Object.keys(api.readState(s,h)).length);
 assert.equal(x.data.head,null);assert.equal(old.head,end);
 const t=await reopen(api,x),state=api.readState(s,h);assert.deepEqual(api.readState(t,x.info.head),state);
 if(api===db){
  independent(old,h,x.data,x.info.head);
  const source=events(old,h),candidate=events(x.data,x.info.head);
  const rejectOracle=(a,b)=>{const r=cp.spawnSync('python3',['tests/compact58-oracle.py'],{input:JSON.stringify({source:a,candidate:b}),encoding:'utf8'});assert.equal(r.error,undefined);assert.notEqual(r.status,0);};
  rejectOracle(source,[...candidate,...candidate]);
  const wrongHead=Buffer.from(candidate[0].head,'base64url');wrongHead[0]^=1;
  rejectOracle(source,[{...candidate[0],head:wrongHead.toString('base64url')}]);
  const badPrev=Buffer.from(source[1].M,'hex');badPrev[1]^=1;
  const badHash=crypto.createHash('sha256').update(badPrev).digest();
  const badSlot=crypto.createHash('sha256').update(badPrev.subarray(1,49)).digest().subarray(0,16);
  rejectOracle([source[0],{head:Buffer.concat([badSlot,badHash]).toString('base64url'),M:badPrev.toString('hex')}],candidate);
  rejectOracle(source,[source[0]]);
  const latest=await db.openDatabase(s,end);assert.equal(latest.status,'complete');
  const current=await compact(db,s,end),latestT=await reopen(db,current);
  assert.equal(Object.hasOwn(db.readState(latestT,current.info.head),'removed'),false);
  independent(old,end,current.data,current.info.head);
  await db.openDatabase(s,h);
 }
 assert.deepEqual((await compact(api,t,x.info.head,false)).data,x.data);
 const pub=await compact(api,t,x.info.head,true);assert.deepEqual(pub.data.records,x.data.records);assert.equal(pub.info.head,x.info.head);assert.equal(pub.info.deltaBytes,62);
 const tp=await reopen(api,pub),priv=await compact(api,tp,pub.info.head,false);assert.deepEqual(priv.data.records,pub.data.records);assert.equal(priv.info.head,pub.info.head);assert.equal(priv.info.deltaBytes,-62);assert.equal(priv.data.head,null);
 const next=await patch(api,t,x.info.head,[{op:'add',path:'/subsequent',value:[1,true]}]);assert.equal((await api.openDatabase(t,next)).events,2);assert.deepEqual(api.readState(t,next,'/subsequent'),[1,true]);
 assert.equal((await api.verifyDatabase(s,end)).status,'complete');assert.equal((await api.verifyDatabase(s,g)).status,'complete');assert.equal((await api.verifyDatabase(s,other.h)).status,'complete');
 assert.notEqual((await api.verifyDatabase(t,end)).status,'complete');
 return {source:old,x};
}
async function guards(){
 const {s,h}=await create(db,{a:1});
 await assert.rejects(db.prepareCompact(s,'bad'),code('INVALID_HEAD'));
 await assert.rejects(db.prepareCompact(s,h,{publish:'yes'}),code('INVALID_RECORD'));
 const unopened=db.adoptStore(db.snapshot(s));await assert.rejects(db.prepareCompact(unopened,h),code('UNVERIFIED_HEAD'));
 const broken=db.adoptStore(db.snapshot(s));assert.equal((await db.openDatabase(broken,h)).status,'complete');
 const id=db.physicalId(h),ct=db.snapshot(broken).records[id];
 db.writePhysical(broken,id,(ct[0]==='A'?'B':'A')+ct.slice(1));
 const damaged=db.snapshot(broken),damagedRev=db.revision(broken);
 assert.equal((await db.openDatabase(broken,h)).status,'broken');
 await assert.rejects(db.prepareCompact(broken,h),code('UNVERIFIED_HEAD'));
 assert.deepEqual(db.snapshot(broken),damaged);assert.equal(db.revision(broken),damagedRev);
 db.unpublish(unopened);assert.equal(db.storeInfo(unopened).head,null);const unpubRev=db.revision(unopened);db.unpublish(unopened);assert.equal(db.revision(unopened),unpubRev);
 const st=await db.preparePatch(s,h,[{op:'replace',path:'/a',value:2}]);await assert.rejects(db.prepareCompact(s,h),code('STALE_TRANSACTION'));db.cancel(st.stage);
 const view=db.beginView(s,h);await assert.rejects(db.prepareCompact(s,h),code('STALE_TRANSACTION'));db.endView(view.view);
 const r=await db.prepareCompact(s,h);
 const fake=Object.freeze({});assert.throws(()=>db.compactInfo(fake),code('STALE_TRANSACTION'));db.cancelCompact(fake);assert.equal(db.compactInfo(r.candidate).sourceHead,h);
 await assert.rejects(db.prepareCompact(s,h),code('STALE_TRANSACTION'));
 await assert.rejects(db.verifyDatabase(s,h),code('STALE_TRANSACTION'));
 for(const f of [()=>db.snapshot(s),()=>db.adoptStore({}),()=>db.parseStore('{}'),()=>db.readState(s,h),()=>db.readText(s,h),()=>db.beginView(s,h),()=>db.beginDraft(s,h),()=>db.beginDiagnostic(s,{}),()=>db.entryLaunch(s,h),()=>db.publish(s,h),()=>db.unpublish(s),()=>db.writePhysical(s,'bad','bad'),()=>db.commit(s,{})])assert.throws(f,code('STALE_TRANSACTION'));
 assert.throws(()=>db.finishCompact(r.candidate,0),code('STALE_TRANSACTION'));
 assert.throws(()=>db.compactExport(r.candidate,{...template,format:'pdf'}),code('INVALID_RECORD'));
 assert.throws(()=>db.compactExport(r.candidate,{...template,templateBytes:-1}),code('RESOURCE_LIMIT'));
 assert.throws(()=>db.compactExport(r.candidate,{...template,templateNodes:-1}),code('RESOURCE_LIMIT'));
 assert.throws(()=>db.compactExport(r.candidate,{...template,templateBytes:64*MiB}),code('RESOURCE_LIMIT'));
 assert.throws(()=>db.compactExport(r.candidate,{...template,templateBytes:25*MiB}),code('RESOURCE_LIMIT'));
 const x=db.compactExport(r.candidate,template);
 assert.throws(()=>db.compactExport(r.candidate,template),code('STALE_TRANSACTION'));
 assert.throws(()=>db.finishCompact(r.candidate,x.expectedBytes+1),code('COMPACTION_MISMATCH'));
 db.invalidate(s);assert.throws(()=>db.compactInfo(r.candidate),code('STALE_TRANSACTION'));db.cancelCompact(r.candidate);
 let calls=0;const ok=await db.prepareCompact(s,h,{guard:()=>calls++});db.cancelCompact(ok.candidate);
 // Reject at every observed preparation/verification guard, including stage creation.
 for(let cut=1;cut<=calls;cut++){
  let n=0;const before=db.snapshot(s),proof=db.proofInfo(s,h);
  await assert.rejects(db.prepareCompact(s,h,{guard:()=>{if(++n===cut)throw Object.assign(Error('cancel'),{code:'STALE_TRANSACTION'});}}),code('STALE_TRANSACTION'));
  assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);
 }
 const decrypt=crypto.webcrypto.subtle.decrypt;
 try{crypto.webcrypto.subtle.decrypt=async()=>{throw Error('candidate GCM fault');};await assert.rejects(db.prepareCompact(s,h),code('INVALID_GCM'));}
 finally{crypto.webcrypto.subtle.decrypt=decrypt;}
 const q=await db.prepareCompact(s,h);db.cancelCompact(q.candidate);
 console.log('C1 ASYNC GUARDS PASS',calls);
}
async function fuzz(){
 let rng=0x58c1;const rand=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng};
 for(let i=0;i<24;i++){
  const S={a:[rand()%200,rand()%100,'界😀'],entry:null,b:{x:i}};
  const {s,h:g}=await create(db,S,i%2===0);let h=g;
  for(let k=0;k<4;k++)h=await patch(db,s,h,[{op:'add',path:'/a/-',value:rand()%10000},{op:'copy',from:'/b/x',path:'/b/y'},{op:'move',from:'/a/0',path:'/a/2'},{op:'replace',path:'/b/x',value:rand()%100}]);
  const x=await compact(db,s,h,i%3===0);independent(db.snapshot(s),h,x.data,x.info.head);
 }
 const {s,h}=await create(db,{});const x=await compact(db,s,h);assert.equal(x.info.documents,0);assert.equal(x.info.head,h);
 console.log('C1 PROPERTY PASS 24 seeded histories');
}
// Exact canonical physical envelope; hash only in the external test, never in core.
function sourceDigest(api,s){
 const raw=JSON.stringify(api.snapshot(s)),bytes=Buffer.byteLength(raw);
 return {bytes,sha256:crypto.createHash('sha256').update(raw).digest('hex')};
}
async function resources(){
 for(const [label,bytes] of [['small',0],['large',30*MiB]]){
  const {s,h}=await create(db,{text:'x'.repeat(bytes)});
  const id1='A'.repeat(22),id2='B'+'A'.repeat(21),n=32*MiB;
  db.writePhysical(s,id1,'A'.repeat(n));
  const remaining=64*MiB-db.storeInfo(s).bytes-28;db.writePhysical(s,id2,'A'.repeat(remaining-remaining%4));
  assert.ok(db.storeInfo(s).bytes>63*MiB);assert.equal((await db.openDatabase(s,h)).status,'complete');
  const before=db.storeInfo(s),proof=db.proofInfo(s,h),rev=db.revision(s),digest=sourceDigest(db,s),start=performance.now(),m=db.measureOperations();
  assert.equal(digest.bytes,before.bytes);
  if(bytes){const stringify=JSON.stringify;let serialized=0;try{JSON.stringify=(v,...args)=>{if(v&&typeof v.text==='string'&&v.text.length===bytes)serialized++;return stringify(v,...args);};await assert.rejects(db.prepareCompact(s,h),code('RESOURCE_LIMIT'));}finally{JSON.stringify=stringify;}assert.equal(serialized,0);assert.equal(m().encrypt,0);}
  else{const q=await db.prepareCompact(s,h);assert.throws(()=>db.compactExport(q.candidate,{...template,templateBytes:8*MiB}),code('RESOURCE_LIMIT'));const x=db.compactExport(q.candidate,template);db.cancelCompact(q.candidate);assert.equal(Object.keys(x.data.records).length,1);m();}
  assert.deepEqual(db.storeInfo(s),before);assert.deepEqual(db.proofInfo(s,h),proof);assert.equal(db.revision(s),rev);
  const after=sourceDigest(db,s);assert.deepEqual(after,digest);
  // An ordinary read is possible only after the compact lease is gone.
  assert.equal(db.readState(s,h,'/text').length,bytes);
  // A real new compact job can be admitted on another small store after refusal,
  // and the full source with its selected proof and bytes remains unchanged.
  const retry=await create(db,{retry:true}),x=await compact(db,retry.s,retry.h);
  const reopened=await reopen(db,x);assert.deepEqual(db.readState(reopened,x.info.head),{retry:true});
  assert.deepEqual(sourceDigest(db,s),digest);assert.deepEqual(db.proofInfo(s,h),proof);assert.equal(db.revision(s),rev);
  const witness={label,before:digest,after,afterRetry:sourceDigest(db,s),revision:rev,refusal:bytes?'prepare':'export',retry:'complete'};
  console.log('SC2 SOURCE SHA256 AND RETRY PASS',JSON.stringify(witness));
  console.log('C1 RESOURCE',JSON.stringify({label,bytes,before,ms:performance.now()-start,rss:process.memoryUsage().rss}));
 }
}
async function incompressible(){
 // Reuse the accepted #60 xorshift fixture generator, not a financial fixture.
 const bytes=Buffer.alloc(8*MiB);let seed=619;
 for(let i=0;i<bytes.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;bytes[i]=seed&255;}
 const text=bytes.toString('base64'),{s,h}=await create(db,{text});
 const before=db.storeInfo(s),proof=db.proofInfo(s,h),rev=db.revision(s),start=performance.now();
 let phase='prepare',result,q;
 try{
  q=await db.prepareCompact(s,h);phase='export';const x=db.compactExport(q.candidate,template);
  db.finishCompact(q.candidate,x.expectedBytes);db.cancelCompact(q.candidate);q=null;
  const t=db.adoptStore(x.data);assert.equal((await db.openDatabase(t,x.info.head)).status,'complete');assert.equal(db.readState(t,x.info.head,'/text'),text);
  result={status:'complete',info:x.info};
 }catch(e){assert.equal(e.code,'RESOURCE_LIMIT');result={status:'limited',phase,message:e.message};}
 finally{if(q)db.cancelCompact(q.candidate);}
 assert.deepEqual(db.storeInfo(s),before);assert.deepEqual(db.proofInfo(s,h),proof);assert.equal(db.revision(s),rev);assert.equal(db.readState(s,h,'/text'),text);
 console.log('C1 INCOMPRESSIBLE',JSON.stringify({size:proof.size,before,result,ms:performance.now()-start,maxRSSKiB:process.resourceUsage().maxRSS}));
}
async function boundaryStates(){
 let deep=null;for(let i=0;i<31;i++)deep={x:deep};
 for(const [label,S] of [['depth32',{deep}],['wide400k',Object.fromEntries(Array.from({length:400000},(_,i)=>['k'+i,i]))],['nodes500k',{a:Array(499998).fill(null)}],['text30MiB',{a:'x'.repeat(30*MiB)}]]){
  const {s,h}=await create(db,S),p=db.proofInfo(s,h),old=db.storeInfo(s),t0=performance.now();
  let result;try{const r=await db.prepareCompact(s,h);try{const x=db.compactExport(r.candidate,template);result={status:'complete',info:r.info};db.finishCompact(r.candidate,x.expectedBytes);}finally{db.cancelCompact(r.candidate);}}
  catch(e){assert.equal(e.code,'RESOURCE_LIMIT');result={status:'limited',code:e.code,message:e.message};}
  assert.deepEqual(db.proofInfo(s,h),p);assert.deepEqual(db.storeInfo(s),old);
  if(label==='depth32'||label==='wide400k'||label==='nodes500k')assert.equal(result.status,'complete');
  console.log('C1 BOUNDARY',JSON.stringify({label,size:p.size,old,result,ms:performance.now()-t0,maxRSSKiB:process.resourceUsage().maxRSS}));
 }
}
async function mutation(){
 const src=fs.readFileSync(path.join(__dirname,'../src/core.js'),'utf8'),os=require('node:os'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'c1-mutants-'));
 try{
  for(const [name,from,to] of [
   ['publication','const res=await prepareInternal(target,null,p.S,{publish},base+scratch,check);','const res=await prepareInternal(target,null,p.S,{publish:true},base+scratch,check);'],
   ['state','const res=await prepareInternal(target,null,p.S,{publish},base+scratch,check);','const res=await prepareInternal(target,null,{}, {publish},base+scratch,check);'],
   ['lease','ensure(!compactions.has(compactLease?.deref()),','ensure(true,'],
   ['old-D','oldD=prior?.D||empty();',`oldD=prior?.D||(compactLease?.deref()?encoder.encode('{"a":1}'):empty());`],
   ['stale-guard','const check=()=>{guard();ticketCheck(s,rev,ticket);','const check=()=>{ticketCheck(s,rev,ticket);'],
   ['aggregate','base=proofReservation(p)+2*source.bytes+16*source.count;','base=proofReservation(p);']
  ]){
   assert.equal(src.split(from).length,2);const file=path.join(tmp,name+'.mjs');fs.writeFileSync(file,src.replace(from,to));const api=require(file);
   const {s,h}=await create(api,{a:1});
   if(name==='lease'){const q=await api.prepareCompact(s,h);await assert.rejects(async()=>assert.throws(()=>api.snapshot(s),code('STALE_TRANSACTION')),e=>e.code==='ERR_ASSERTION');api.cancelCompact(q.candidate);}
   else if(name==='old-D')await assert.rejects(api.prepareCompact(s,h),code('INVALID_DICTIONARY_INDEX'));
   else if(name==='stale-guard'){const q=await api.prepareCompact(s,h,{guard:()=>{throw Object.assign(Error('stale'),{code:'STALE_TRANSACTION'});}});api.cancelCompact(q.candidate);}
   else if(name==='aggregate'){
    api.writePhysical(s,'A'.repeat(22),'A'.repeat(32*MiB));const rem=64*MiB-api.storeInfo(s).bytes-28;
    api.writePhysical(s,'B'+'A'.repeat(21),'A'.repeat(rem-rem%4));assert.equal((await api.openDatabase(s,h)).status,'complete');
    const q=await api.prepareCompact(s,h);assert.doesNotThrow(()=>api.compactExport(q.candidate,{...template,templateBytes:8*MiB}));api.cancelCompact(q.candidate);
   }else await assert.rejects(api.prepareCompact(s,h),code('COMPACTION_MISMATCH'));
   console.log('C1 MUTANT KILLED',name);
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

// SC1-A01: matched fault/control pair + one disabled production guard.
// The injected fault is identical in each pair; a valid replay alone is not
// enough. The unmodified guard must reject, the disabled guard must survive
// that fault, and the very same rejection witness must then fail.
async function sc1Mutation(){
 const src=fs.readFileSync(path.join(__dirname,'../src/core.js'),'utf8'),os=require('node:os'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sc1-mutants-'));
 const prepare='const res=await prepareInternal(target,null,p.S,{publish},base+scratch,check);stage=res.stage;check();';
 const count='const m=meta(target),dest=storeInfo(target),rt=2*dest.bytes+16;';
 const ancestry='verified.report.head===res.head&&verified.report.events===1&&verified.ids.size===1&&verified.ids.has(res.slot)&&dest.count===1&&dest.head===(publish?res.head:null)';
 const variants=[
  ['semantic-equality',prepare,prepare.replace('p.S,','{a:2},'),'&&jsonEqual(p.S,q.S)','&&true','Candidate state differs'],
  ['extra-physical-slot',count,'const m=meta(target),old=meta(s),id=Object.keys(old.raw)[0],ct=old.raw[id];ensure(id!==res.slot,"INVALID_RECORD","Fault slot collision");const extra=projected(m,id,ct,m.head);put(m.raw,id,ct);Object.assign(m,extra);const dest=storeInfo(target),rt=2*dest.bytes+16;', '&&dest.count===1','&&true','Candidate ancestry/publication'],
  ['predecessor',prepare,'const first=await prepareInternal(target,null,p.S,{publish:false},base+scratch,check);commitInternal(target,first.stage);const res=await prepareInternal(target,first.head,[{op:"test",path:"/a",value:1}],{publish},base+scratch,check);stage=res.stage;check();',ancestry,'verified.report.head===res.head&&verified.ids.has(res.slot)&&dest.head===(publish?res.head:null)','Candidate ancestry/publication']
 ];
 const replace=(code,from,to)=>{assert.equal(code.split(from).length,2,from);return code.replace(from,to);};
 const load=(name,code)=>{const file=path.join(tmp,name+'.mjs');fs.writeFileSync(file,code);return require(file);};
 async function source(api){const {s,h:g}=await create(api,{a:0});return {s,h:await patch(api,s,g,[{op:'replace',path:'/a',value:1}])};}
 async function rejection(api,message){
  const {s,h}=await source(api),before=api.snapshot(s),proof=api.proofInfo(s,h),rev=api.revision(s);
  let candidate,accepted=false;
  try{
   await assert.rejects(async()=>{const q=await api.prepareCompact(s,h);candidate=q.candidate;accepted=true;},e=>e.code==='COMPACTION_MISMATCH'&&e.message===message);
  }finally{
   if(candidate)api.cancelCompact(candidate);
   assert.deepEqual(api.snapshot(s),before);assert.deepEqual(api.proofInfo(s,h),proof);assert.equal(api.revision(s),rev);
   if(accepted)assert.equal(api.storeInfo(s).count,2);
  }
 }
 try{
  const {s,h}=await source(db);await compact(db,s,h);console.log('SC1 CONTROL PASS unmodified production');
  for(const [name,at,fault,guard,disabled,message] of variants){
   const injected=replace(src,at,fault);
   await rejection(load(name+'-fault',injected),message);
   console.log('SC1 FAULT REJECTED',name,message);
   await assert.rejects(rejection(load(name+'-disabled',replace(injected,guard,disabled)),message),{code:'ERR_ASSERTION',message:/Missing expected rejection/});
   console.log('SC1 PRODUCTION GUARD MUTANT KILLED',name);
  }
  // Independent oracle sensitivity: real authenticated wire, no disabled
  // production guards. Extra physical slot is NOT a second ancestry event.
  const old=db.snapshot(s),good=await compact(db,s,h),goodEvents=events(good.data,good.info.head);
  const sourceEvents=events(old,h),slots=Object.keys(good.data.records);
  const wrong=await create(db,{a:2}),wrongData=db.snapshot(wrong.s);
  const different=events(wrongData,wrong.h);
  const prev=sourceEvents.at(-1);
  const oracle=(candidate,candidate_slots,expected)=>{
   const p=cp.spawnSync('python3',['tests/compact58-oracle.py'],{input:JSON.stringify({source:sourceEvents,candidate,candidate_slots}),encoding:'utf8'});
   assert.equal(p.error,undefined);assert.equal(p.signal,null);
   if(!expected){assert.equal(p.status,0,p.stderr);return;}
   assert.notEqual(p.status,0);assert.ok(p.stderr.includes('AssertionError: '+expected),p.stderr);
   console.log('SC1 INDEPENDENT ORACLE REJECTED',expected);
  };
  oracle(goodEvents,slots,null);
  oracle(different,Object.keys(wrongData.records),'candidate semantic equality');
  const extraId=Object.keys(old.records).find(id=>!slots.includes(id));assert.ok(extraId);
  oracle(goodEvents,[...slots,extraId],'candidate physical slots');
  oracle([prev],[db.physicalId(h)],'candidate genesis tag');
  oracle(sourceEvents,Object.keys(old.records),'candidate event count');
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

(async()=>{if(process.argv[2]==='resources'){await resources();await boundaryStates();await incompressible();}else if(process.argv[2]==='mutation'){await mutation();await sc1Mutation();}else{await fixture();await guards();await fuzz();console.log('C1 CORE PASS');}})().catch(e=>{console.error(e);process.exitCode=1;});
