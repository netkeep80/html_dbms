'use strict';
// Seeded mixed RFC6902 groups, including late failures, independent Python states.
const db=require('../src/core-node.cjs'),assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto');
const stamp='2026-11-29T00:00:00.000Z';
function unseal(s,h){
 const raw=Buffer.from(h,'base64url'),id=raw.subarray(0,16),H=raw.subarray(16),ct=Buffer.from(db.readCipher(s,id.toString('base64url')),'base64url');
 const a=crypto.createDecipheriv('aes-256-gcm',H,id.subarray(0,12));a.setAuthTag(ct.subarray(-16));
 const M=Buffer.concat([a.update(ct.subarray(0,-16)),a.final()]);assert.deepEqual(crypto.createHash('sha256').update(M).digest(),H);return {head:h,M:M.toString('hex')};
}
(async()=>{
 for(const seed of [60,619,20261129,486263]){
  const {initial,tests}=JSON.parse(cp.execFileSync('python3',['tests/editor60-oracle.py',String(seed)],{encoding:'utf8',maxBuffer:32*1024*1024}));
  const s=db.newStore(),g=await db.genesis(s,initial,{publish:true});db.commit(s,g.stage);
  const h=g.head,proof=db.proofInfo(s,h),before=db.snapshot(s),rev=db.revision(s),d=db.beginDraft(s,h),P=[];
  let v=db.beginView(s,h,d),rejected=0;const samples=[],meter=db.measureOperations();
  for(let i=0;i<tests.length;i++){
   const t=tests[i],raw=JSON.stringify(t.ops),old=db.draftInfo(d),start=performance.now();
   if(t.code){
    assert.throws(()=>db.appendDraft(d,raw),{code:t.code},'seed '+seed+' group '+i);
    const info=db.draftInfo(d);
    for(const k of ['operations','bytes','nodes','norm','reserved'])assert.equal(info[k],old[k],k+' after rejected group');
    assert.ok(info.work>old.work);rejected++;
   }else{
    db.appendDraft(d,raw);P.push(...t.ops);
    assert.throws(()=>db.nodeInfo(v.view,v.root),{code:'STALE_TRANSACTION'});
    v=db.beginView(s,h,d);
   }
   const info=db.draftInfo(d);
   assert.equal(info.operations,P.length);assert.equal(info.bytes,Buffer.byteLength(JSON.stringify(P)));
   assert.deepEqual(JSON.parse(db.viewReadText(v.view,v.root)),t.expected,'seed '+seed+' group '+i);
   assert.equal(db.revision(s),rev);
   samples.push({group:i,ops:t.ops.map(x=>x.op),accepted:!t.code,work:info.work-old.work,reserved:info.reserved,ms:performance.now()-start});
  }
  assert.deepEqual(meter(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
  assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,h),proof);
  assert.deepEqual(db.takeDraft(d),P);assert.throws(()=>db.nodeInfo(v.view,v.root),{code:'STALE_TRANSACTION'});
  const cost=db.measureOperations(),r=await db.preparePatch(s,h,P,{preview:true,timestamp:stamp});
  assert.equal(db.previewInfo(r.stage).operations,P.length);
  for(let i=0;i<P.length;i++){
   let offset=0,text='';
   for(;;){const p=db.previewText(r.stage,i,'operation',offset);text+=p.text;if(p.next===null)break;offset=p.next;}
   assert.deepEqual(JSON.parse(text),P[i]);
  }
  const nh=db.commit(s,r.stage);assert.deepEqual(cost(),{sha:2,encrypt:1,decrypt:0,headDecode:1,storeScan:0});
  const final=tests.at(-1).expected;
  assert.deepEqual(db.readState(s,nh),final);
  assert.equal((await db.openDatabase(s,nh)).status,'complete');assert.deepEqual(db.readState(s,nh),final);
  const finalProof=db.proofInfo(s,nh);
  const events=[unseal(s,h),unseal(s,nh)];
  const independent=JSON.parse(cp.execFileSync('python3',['tests/n3-oracle.py','replay'],{input:JSON.stringify({events,checkpoints:{0:{S:initial,dictionary:Buffer.from(proof.dictionary,'base64url').toString('hex')},1:{S:final,dictionary:Buffer.from(finalProof.dictionary,'base64url').toString('hex')}},final}),encoding:'utf8'}));
  assert.equal(independent.events,2);
  console.log('N60 MIXED DRAFT ORACLE PASS',JSON.stringify({seed,groups:tests.length,rejected,operations:P.length,samples,maxRSSKiB:process.resourceUsage().maxRSS,heapUsed:process.memoryUsage().heapUsed}));
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
