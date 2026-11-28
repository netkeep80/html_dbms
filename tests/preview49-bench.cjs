'use strict';
// External benchmark, exact JSON equality verified by streamed SHA-256.
// Fixed inputs match the independently reproduced c340c5d baseline witness.
const db=require('../src/core-node.cjs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
(async()=>{
 for(const [name,value] of [['unicode',('x'.repeat(1020)+'😀\\\n').repeat(2048)],['array',Array.from({length:100000},(_,i)=>i%123456)],['wide-object',Object.fromEntries(Array.from({length:100000},(_,i)=>['k'+i,i]))],['near-node-limit',Object.fromEntries(Array.from({length:400000},(_,i)=>['k'+i,i]))],['near-byte-limit','x'.repeat(30*1024*1024)]]){
  const s=db.newStore(),g=await db.genesis(s,{v:value},{publish:true});db.commit(s,g.stage);
  const before=db.snapshot(s),proof=db.proofInfo(s,g.head),r=await db.preparePatch(s,g.head,[{op:'remove',path:'/v'}],{preview:true});
  const expected=JSON.stringify(value),hash=crypto.createHash('sha256');
  if(global.gc)global.gc();const mem=process.memoryUsage(),t0=performance.now();let offset=0,pages=0,maxMs=0,peakHeap=mem.heapUsed;const offsets=[];
  while(offset!==null){const t=performance.now(),p=db.previewText(r.stage,0,'old',offset,0);maxMs=Math.max(maxMs,performance.now()-t);
   assert.equal(p.offset,offset);assert.ok(p.text.length<=4096);hash.update(p.text);offsets.push(offset);offset=p.next;pages++;peakHeap=Math.max(peakHeap,process.memoryUsage().heapUsed);}
  const elapsed=performance.now()-t0;assert.equal(hash.digest('hex'),digest(expected));assert.ok(pages>100);
  // Reverse every actual page boundary on the same cursor: no repeated prefix.
  const backStart=performance.now();let reverseMaxMs=0;
  for(const pos of offsets.slice().reverse()){const t=performance.now(),p=db.previewText(r.stage,0,'old',pos,0);reverseMaxMs=Math.max(reverseMaxMs,performance.now()-t);assert.equal(p.text,expected.slice(p.offset,p.next??expected.length));peakHeap=Math.max(peakHeap,process.memoryUsage().heapUsed);}
  const reverseMs=performance.now()-backStart;
  // A genuine long nonsequential seek after returning to the start.
  const sought=expected.length-4096,t=performance.now(),p=db.previewText(r.stage,0,'old',sought,0),seekMs=performance.now()-t;
  assert.equal(p.text,expected.slice(p.offset,p.next??expected.length));
  const cancelStart=performance.now();db.cancel(r.stage);const cancelMs=performance.now()-cancelStart;
  assert.throws(()=>db.previewText(r.stage,0,'old'),{code:'STALE_TRANSACTION'});assert.deepEqual(db.snapshot(s),before);assert.deepEqual(db.proofInfo(s,g.head),proof);
  if(global.gc)global.gc();
  console.log('N49-A03 PAGING',JSON.stringify({name,utf16:expected.length,pages,totalMs:Math.round(elapsed*100)/100,maxMs:Math.round(maxMs*100)/100,seekMs:Math.round(seekMs*100)/100,reverseMs:Math.round(reverseMs*100)/100,reverseMaxMs:Math.round(reverseMaxMs*100)/100,peakHeapDelta:peakHeap-mem.heapUsed,postCancelHeapDelta:process.memoryUsage().heapUsed-mem.heapUsed,cancelMs:Math.round(cancelMs*100)/100,maxRSSKiB:process.resourceUsage().maxRSS}));
  // Generous CI guard; old repeated-prefix algorithm took seconds for these inputs.
  assert.ok(elapsed<3000&&reverseMs<3000,'sequential preview excessive work: '+name);
 }
})().catch(e=>{console.error(e);process.exitCode=1});
