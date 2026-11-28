'use strict';
const db=require('../src/core-node.cjs'),assert=require('node:assert/strict');
const MiB=1024*1024;
(async()=>{
 const cap=db.LIMITS.stateBytes,mode=process.argv[2],s=db.newStore(),start=performance.now();let S;
 if(mode==='bytes')S={text:'x'.repeat(cap-11)};
 else if(mode==='nodes')S={a:Array(db.LIMITS.stateNodes-2).fill(0)};
 else if(mode==='codec'){
  const B=new Uint8Array(db.LIMITS.recordBytes);let seed=6263;for(let i=0;i<B.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;B[i]=seed&255;}
  const work={},C=db.compress(B,new Uint8Array(),work),D=db.decompress(C);assert.equal(Buffer.compare(Buffer.from(D.buffer),Buffer.from(B.buffer)),0);assert.throws(()=>db.decompress(C,new Uint8Array(),B.length-1),{code:'RESOURCE_LIMIT'});console.log('N3 RESOURCE PRODUCTION',JSON.stringify({mode,B:B.length,C:C.length,work:work.work,maxRSSKiB:process.resourceUsage().maxRSS,ms:Math.round(performance.now()-start)}));return;
 }else throw Error('mode');
 const size=db.measureJson(S);assert.equal(size[mode],mode==='bytes'?cap:db.LIMITS.stateNodes);
 const g=await db.genesis(s,S);db.commit(s,g.stage);
 const p=db.proofInfo(s,g.head);assert.equal((await db.openDatabase(s,g.head)).status,'complete');assert.deepEqual(db.proofInfo(s,g.head).counters,p.counters);
 const op=mode==='bytes'?{op:'add',path:'/x',value:1}:{op:'add',path:'/a/-',value:0};
 const before=db.snapshot(s);await assert.rejects(db.preparePatch(s,g.head,[op]),{code:'RESOURCE_LIMIT'});assert.deepEqual(db.snapshot(s),before);
 console.log('N3 RESOURCE PRODUCTION',JSON.stringify({mode,size,counters:p.counters,store:db.storeInfo(s).bytes,maxRSSKiB:process.resourceUsage().maxRSS,ms:Math.round(performance.now()-start)}));
})().catch(e=>{console.error(e);process.exitCode=1;});
