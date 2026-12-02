'use strict';
// Independent external observation of exact private reservation calls.
// This test-only module preserves every original call and check; no production telemetry.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
require('../src/core-node.cjs');const MiB=1024*1024;
const source=fs.readFileSync(path.join(__dirname,'../src/core.js'),'utf8');
function seam(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,b);}
let observed=seam(source,'function temporary(...sizes){','function temporary(...sizes){globalThis.__c58trace?.push({kind:"reserve",parts:sizes,total:sizes.reduce((a,b)=>a+b,0)});');
observed=seam(observed,'function measureJson(x,limits=STATE,b){','function measureJson(x,limits=STATE,b){globalThis.__c58trace?.push({kind:"measure"});');
observed=seam(observed,'function strictBytes(B,limits=RECORD,beforeParse=null){','function strictBytes(B,limits=RECORD,beforeParse=null){globalThis.__c58trace?.push({kind:"strict",bytes:B.length});');
observed=seam(observed,'async function seal(M,previous,check,admit){','async function seal(M,previous,check,admit){globalThis.__c58trace?.push({kind:"seal",bytes:M.length});');
observed=seam(observed,'async function detached(s,head,{anchor=null,debug=false,guard,extra=0,observer=null,allowedHistory=null,compaction=false}){','async function detached(s,head,{anchor=null,debug=false,guard,extra=0,observer=null,allowedHistory=null,compaction=false}){\n if(compaction)globalThis.__c58trace?.push({kind:"replay",extra,preparedProofAbsent:meta(s).proof===null});');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'c58-reserve-')),file=path.join(dir,'observed.mjs');fs.writeFileSync(file,observed);const db=require(file);
async function make(S){const s=db.newStore(),r=await db.genesis(s,S,{publish:true});return {s,h:db.commit(s,r.stage)};}
async function run(s,h,full){
 const p=db.proofInfo(s,h),o=db.storeInfo(s),base=p.size.bytes+Buffer.from(p.dictionary,'base64url').length+16*p.size.nodes+2*o.bytes+16*o.count;
 const scratch=2*p.size.bytes+32*db.LIMITS.recordNodes+32*p.size.nodes+16*db.LIMITS.depth;
 const trace=[];globalThis.__c58trace=trace;
 let r;
 try{
  r=await db.prepareCompact(s,h);const replay=trace.find(x=>x.kind==='replay');
  assert.equal(trace[0].kind,'reserve');assert.equal(trace[0].total,base+scratch);
  assert.equal(replay.preparedProofAbsent,true);assert.equal(replay.extra,base+2*r.info.afterBytes+16);
  assert.ok(trace.findIndex(x=>x.kind==='measure')>0);
  assert.ok(trace.findIndex(x=>x.kind==='strict')>trace.findIndex(x=>x.kind==='measure'));
  assert.ok(trace.findIndex(x=>x.kind==='seal')<trace.findIndex(x=>x.kind==='replay'));
  const exportArgs={templateBytes:150000,templateNodes:256};
  if(full){assert.throws(()=>db.compactExport(r.candidate,{...exportArgs,templateBytes:8*MiB}),{code:'RESOURCE_LIMIT'});assert.ok(trace.at(-1).total>db.LIMITS.temporaryBytes);}
  const x=db.compactExport(r.candidate,exportArgs);
  const last=trace.at(-1);assert.equal(last.total,base+2*r.info.afterBytes+16+12*x.expectedBytes+4*exportArgs.templateBytes+32*exportArgs.templateNodes+db.EDITOR_LIMITS.uiBytes);
  const n=trace.length;db.finishCompact(r.candidate,x.expectedBytes);assert.equal(trace.length,n);
  const reserves=trace.filter(x=>x.kind==='reserve'),accepted=reserves.filter(x=>x.total<=db.LIMITS.temporaryBytes),refused=reserves.filter(x=>x.total>db.LIMITS.temporaryBytes);
  assert.equal(refused.length,full?1:0);
  return {full,source:o,size:p.size,base,scratch,peakAccepted:Math.max(...accepted.map(x=>x.total)),refused:refused.map(x=>x.total),trace,heapUsed:process.memoryUsage().heapUsed,rss:process.memoryUsage().rss};
 }finally{if(r)db.cancelCompact(r.candidate);delete globalThis.__c58trace;assert.deepEqual(db.proofInfo(s,h),p);assert.deepEqual(db.storeInfo(s),o);}
}
(async()=>{try{
 const a=await make({entry:null,text:'x'.repeat(MiB),array:Array.from({length:1000},(_,i)=>i)}),samples=[await run(a.s,a.h,false)];
 const b=await make({a:1});db.writePhysical(b.s,'A'.repeat(22),'A'.repeat(32*MiB));const rem=64*MiB-db.storeInfo(b.s).bytes-28;
 db.writePhysical(b.s,'B'+'A'.repeat(21),'A'.repeat(rem-rem%4));assert.equal((await db.openDatabase(b.s,b.h)).status,'complete');
 samples.push(await run(b.s,b.h,true));
 const report={sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),samples};
 if(process.env.HDBMS_COMPACT_EVIDENCE){fs.mkdirSync(process.env.HDBMS_COMPACT_EVIDENCE,{recursive:true});fs.writeFileSync(path.join(process.env.HDBMS_COMPACT_EVIDENCE,'reservation.json'),JSON.stringify(report,null,2));}
 console.log('C1 RESERVATION TRACE PASS',JSON.stringify(samples.map(({trace,...s})=>s)));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
