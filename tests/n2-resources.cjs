'use strict';
// Separate process: isolated boundary experiments, not integrated proof/COW acceptance.
const assert=require('node:assert/strict'),k=require('./n2-codec.cjs'),j=require('./protocol5-json-prototype.cjs');
const MiB=1024*1024,enc=new TextEncoder();
const report=(label,stats)=>console.log('N2 RESOURCE BOUNDARY',JSON.stringify({label,...stats,maxRSSKiB:process.resourceUsage().maxRSS,heapUsed:process.memoryUsage().heapUsed}));
function rootBytes(){
 const cap=32*MiB,start=performance.now(),s={text:'x'.repeat(cap-11)},B=enc.encode(JSON.stringify(s));assert.equal(B.length,cap);
 const w={},C=k.encode(B,k.empty(),w);assert.equal(C.length<=k.MAXC,true);
 const d={},out=k.decode(C,k.empty(),cap,d);
 assert.throws(()=>k.decode(C,k.empty(),cap-1),{code:'RESOURCE_LIMIT'});
 assert.throws(()=>k.decode(C,k.empty(),cap,{limit:cap+C.length-1}),{code:'RESOURCE_LIMIT'});
 const obj=j.parseBytes(out,{maxBytes:cap,maxNodes:2,maxDepth:1});assert.equal(obj.text.length,s.text.length);
 assert.throws(()=>j.parseBytes(out,{maxBytes:cap-1,maxNodes:2,maxDepth:1}),{code:'RESOURCE_LIMIT'});
 report('32 MiB root bytes',{B:B.length,C:C.length,encodeWork:w.work,decodeWork:d.work,ms:Math.round(performance.now()-start)});
}
function rootNodes(){
 const start=performance.now(),n=500000,B=enc.encode(JSON.stringify({a:Array(n-2).fill(0)}));
 const obj=j.parseBytes(B,{maxNodes:n,maxDepth:2});assert.equal(obj.a.length,n-2);
 assert.throws(()=>j.parseBytes(B,{maxNodes:n-1,maxDepth:2}),{code:'RESOURCE_LIMIT'});
 assert.throws(()=>j.parseBytes(B,{maxNodes:n,maxDepth:1}),{code:'RESOURCE_LIMIT'});
 report('500k nodes',{B:B.length,n,ms:Math.round(performance.now()-start)});
}
function rawCap(){
 const start=performance.now(),B=new Uint8Array(k.MAX);let seed=6263;
 for(let i=0;i<B.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;B[i]=seed&255;}
 const w={},C=k.encode(B,k.empty(),w);assert.ok(C.length<=k.MAXC&&C.length>B.length);
 const d={},out=k.decode(C,k.empty(),k.MAX,d);assert.equal(Buffer.compare(Buffer.from(out.buffer,out.byteOffset,out.byteLength),Buffer.from(B.buffer)),0);
 assert.throws(()=>k.decode(C,k.empty(),k.MAX-1),{code:'RESOURCE_LIMIT'});
 report('40 MiB codec-only incompressible',{B:B.length,C:C.length,Cmax:k.MAXC,overhead:C.length-B.length,encodeWork:w.work,decodeWork:d.work,ms:Math.round(performance.now()-start)});
}
switch(process.argv[2]){case 'bytes':rootBytes();break;case 'nodes':rootNodes();break;case 'raw':rawCap();break;default:throw Error('select isolated workload');}
