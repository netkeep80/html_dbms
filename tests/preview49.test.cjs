'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const db=require('../src/core-node.cjs');
const stamp='2026-11-28T00:00:00.000Z',opts={preview:true,timestamp:stamp};
async function make(S){const s=db.newStore(),g=await db.genesis(s,S,{publish:true});db.commit(s,g.stage);return {s,h:g.head};}
const snapshot=(s,h)=>({store:db.snapshot(s),proof:db.proofInfo(s,h),rev:db.revision(s)});
function text(stage,i,field,effect=0){
 let offset=0,out='',pages=0;
 while(true){
  const p=db.previewText(stage,i,field,offset,effect);assert.ok(++pages<20000);assert.ok(p.text.length<=4096);
  if(!p.present){assert.equal(p.next,null);return undefined;}
  assert.equal(p.offset,offset);out+=p.text;
  if(p.next===null)return JSON.parse(out);
  assert.ok(p.next>offset);offset=p.next;
 }
}
function payload(s,h,priorD){
 const id=Buffer.from(h,'base64url'),key=id.subarray(16),ct=Buffer.from(db.readCipher(s,id.subarray(0,16).toString('base64url')),'base64url');
 const dec=crypto.createDecipheriv('aes-256-gcm',key,id.subarray(0,12));dec.setAuthTag(ct.subarray(-16));
 const M=Buffer.concat([dec.update(ct.subarray(0,-16)),dec.final()]);
 assert.deepEqual(crypto.createHash('sha256').update(M).digest(),key);
 const v=db.header(M),D=db.applyDelta(priorD,v.A);
 assert.deepEqual(crypto.createHash('sha256').update(v.previous).digest().subarray(0,16),id.subarray(0,16));
 return JSON.parse(Buffer.from(db.decompress(v.C,D)).toString('utf8'));
}
(async()=>{
 const {s,h}=await make(JSON.parse('{"a":[1,2,3],"x":{"a/b":4,"~":5,"":null,"__proto__":"safe"},"entry":null}'));
 const p=[
 {op:'test',path:'/x/',value:null},
 {op:'add',path:'/a/1',value:8},
 {op:'replace',path:'/a/2',value:9},
 {op:'move',from:'/a/0',path:'/a/2'},
 {op:'copy',from:'/x/a~1b',path:'/x/~0'},
 {op:'remove',path:'/a/1'},
 {op:'add',path:'/x/__proto__',value:'<script>😀</script>'},
 {op:'add',path:'/x/юникод',value:'x'.repeat(4093)+'😀'+'\\\n'.repeat(3000)},
 {op:'add',path:'/a/-',value:7}
 ];
 const expected=JSON.parse(JSON.stringify(p)),before=snapshot(s,h),priorD=Buffer.from(before.proof.dictionary,'base64url');
 const measure=db.measureOperations(),r=await db.preparePatch(s,h,p,opts),stage=r.stage,info=db.previewInfo(stage);
 assert.equal(info.sourceHead,h);assert.equal(info.head,r.head);assert.equal(info.operations,p.length);assert.equal(info.occupied,false);
 assert.equal(info.beforeBytes,before.store?JSON.stringify(before.store).length:0);assert.equal(info.afterBytes,r.storeBytes);
 assert.equal(info.deltaBytes,info.afterBytes-info.beforeBytes);assert.equal(info.publicationBefore,h);assert.equal(info.publicationAfter,r.head);
 assert.equal(info.deletion,true);assert.equal(info.entryTouched,false);assert.equal(info.entryChanged,false);assert.equal(info.rootReplacement,false);
 p[1].value=999;p[3].from='/a/1';p.push({op:'remove',path:'/x'});
 for(let i=0;i<expected.length;i++){assert.deepEqual(text(stage,i,'operation'),expected[i]);assert.equal(text(stage,i,'path'),expected[i].path);}
 assert.equal(text(stage,0,'old'),null);assert.equal(text(stage,0,'new'),null);
 assert.equal(text(stage,1,'old'),2);assert.equal(text(stage,1,'new'),8);assert.deepEqual(db.previewOperation(stage,1).effects[0].array,{index:1,before:3,after:4});
 assert.equal(text(stage,2,'old'),2);assert.equal(text(stage,2,'new'),9);
 assert.equal(text(stage,3,'from'),'/a/0');assert.equal(text(stage,3,'old',0),1);assert.equal(text(stage,3,'new',0),8);
 assert.equal(text(stage,3,'old',1),3);assert.equal(text(stage,3,'new',1),1);
 assert.deepEqual(db.previewOperation(stage,3).effects.map(e=>e.kind),['remove','insert']);
 assert.equal(text(stage,4,'old',0),4);assert.equal(text(stage,4,'new',0),4);assert.equal(text(stage,4,'old',1),5);assert.equal(text(stage,4,'new',1),4);
 assert.equal(text(stage,5,'old'),9);assert.equal(text(stage,5,'new'),1);
 assert.equal(text(stage,6,'old'),'safe');assert.equal(text(stage,6,'new'),expected[6].value);
 assert.equal(text(stage,7,'old'),undefined);assert.equal(text(stage,7,'new'),expected[7].value);
 assert.equal(text(stage,8,'old'),undefined);assert.equal(text(stage,8,'new'),7);
 assert.equal(text(stage,6,'document'),'x');assert.equal(text(stage,4,'sourceDocument'),'x');assert.equal(text(stage,1,'from'),undefined);
 for(const bad of [-1,999,NaN])assert.throws(()=>db.previewOperation(stage,bad),{code:'INVALID_PREVIEW'});
 assert.throws(()=>db.previewText(stage,0,'bad'),{code:'INVALID_PREVIEW'});
 assert.throws(()=>db.previewText(stage,0,'old',-1),{code:'INVALID_PREVIEW'});
 assert.throws(()=>db.previewText(stage,0,'new',0,9),{code:'INVALID_PREVIEW'});
 assert.deepEqual(measure(),{sha:2,encrypt:1,decrypt:0,headDecode:1,storeScan:0});
 assert.deepEqual(snapshot(s,h),before);
 const commitMeasure=db.measureOperations(),h2=db.commit(s,stage);assert.equal(h2,info.head);assert.deepEqual(commitMeasure(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
 assert.deepEqual(payload(s,h2,priorD),expected);
 assert.deepEqual(db.readState(s,h2,'/a'),[8,1,3,7]);assert.equal(db.storeInfo(s).bytes,info.afterBytes);
 assert.throws(()=>db.previewInfo(stage),{code:'STALE_TRANSACTION'});
 const detached=db.adoptStore(db.snapshot(s));assert.equal((await db.openDatabase(detached,h2)).status,'complete');
 assert.deepEqual(db.proofInfo(detached,h2).counters,db.proofInfo(s,h2).counters);
 const stable=snapshot(s,h2),root=await db.preparePatch(s,h2,[{op:'replace',path:'',value:{entry:{type:'application/javascript',source:'evil'},v:1}}],opts);
 assert.ok(db.previewInfo(root.stage).rootReplacement&&db.previewInfo(root.stage).entryChanged);
 assert.deepEqual(text(root.stage,0,'old'),db.readState(s,h2));assert.deepEqual(text(root.stage,0,'new'),{entry:{type:'application/javascript',source:'evil'},v:1});
 db.cancel(root.stage);assert.deepEqual(snapshot(s,h2),stable);assert.throws(()=>db.previewText(root.stage,0,'new'),{code:'STALE_TRANSACTION'});
 const fromRoot=await db.preparePatch(s,h2,[{op:'copy',from:'',path:'/whole'}],opts);
 assert.equal(db.previewOperation(fromRoot.stage,0).sourceRoot,true);assert.deepEqual(text(fromRoot.stage,0,'old',0),db.readState(s,h2));db.cancel(fromRoot.stage);
 const r2=await db.preparePatch(s,h2,[{op:'replace',path:'/entry',value:null}],opts);assert.equal(db.previewInfo(r2.stage).entryTouched,true);assert.equal(db.previewInfo(r2.stage).entryChanged,false);
 db.invalidate(s);assert.throws(()=>db.commit(s,r2.stage),{code:'STALE_TRANSACTION'});assert.deepEqual(snapshot(s,h2),stable);
 const n=await db.preparePatch(s,h2,[{op:'add',path:'/z',value:1}]);assert.throws(()=>db.previewInfo(n.stage),{code:'STALE_TRANSACTION'});db.cancel(n.stage);
 assert.equal((await db.openDatabase(s,h)).status,'complete');
 const occupied=await db.preparePatch(s,h,[{op:'add',path:'/z',value:1}],opts),old=snapshot(s,h);
 assert.equal(db.previewInfo(occupied.stage).occupied,true);assert.throws(()=>db.commit(s,occupied.stage),{code:'SUCCESSOR_OCCUPIED'});assert.deepEqual(snapshot(s,h),old);db.cancel(occupied.stage);
 const yes=await db.preparePatch(s,h,[{op:'add',path:'/z',value:1}],opts);assert.equal(db.commit(s,yes.stage,{overwrite:true}),yes.head);
 const big=await make({v:'a'.repeat(1024*1024)}),prior=snapshot(big.s,big.h);
 await assert.rejects(db.preparePatch(big.s,big.h,Array.from({length:40},(_,i)=>({op:'copy',from:'/v',path:'/a'+i})),opts),{code:'RESOURCE_LIMIT'});
 assert.deepEqual(snapshot(big.s,big.h),prior);
 // N49-A01: actual missing/added/deleted entry and invalid operation.
 const e=await make({a:[]});
 await assert.rejects(db.preparePatch(e.s,e.h,[{op:'unknown',path:'/a'}],opts),{code:'INVALID_PATCH'});
 const add=await db.preparePatch(e.s,e.h,[{op:'add',path:'/entry',value:{x:1}}],opts);
 assert.equal(db.previewInfo(add.stage).entryChanged,true);assert.equal(text(add.stage,0,'old'),undefined);
 const eh=db.commit(e.s,add.stage);
 const remove=await db.preparePatch(e.s,eh,[{op:'remove',path:'/entry'}],opts);
 assert.equal(db.previewInfo(remove.stage).entryChanged,true);assert.deepEqual(text(remove.stage,0,'old'),{x:1});assert.equal(text(remove.stage,0,'new'),undefined);db.cancel(remove.stage);
 // Escaped Unicode scalar on BOTH internal chunk and public page boundaries.
 for(const v of ['x'.repeat(1023)+'😀'+'z'.repeat(9000),'x'.repeat(4094)+'😀'+'z'.repeat(9000)]){
  const r=await db.preparePatch(e.s,eh,[{op:'add',path:'/unicode',value:v}],opts);
  const exact=JSON.stringify(v),at=exact.indexOf('😀')+1;
  assert.equal(text(r.stage,0,'new'),v);
  const p=db.previewText(r.stage,0,'new',at);
  assert.equal(p.offset,at-1);assert.equal(p.text,exact.slice(p.offset,p.next??exact.length));
  const first=db.previewText(r.stage,0,'new',0);assert.equal(first.text,exact.slice(0,first.next));
  assert.equal(text(r.stage,0,'path'),'/unicode');
  const second=db.previewText(r.stage,0,'new',first.next);assert.equal(second.text,exact.slice(first.next,second.next??exact.length));
  assert.equal(db.previewText(r.stage,0,'new',exact.length+1).text,'');
  db.cancel(r.stage);assert.throws(()=>db.previewText(r.stage,0,'new'),{code:'STALE_TRANSACTION'});
 }
 // A03: forward/backward within one value, with nested empty containers,
 // scalar booleans/numbers, keys and escaped Unicode at fragment boundaries.
 const nested={empty:{},array:[],str:'',truth:true,no:false,n:null,a:[1,{['😀'+'x'.repeat(1023)]:'x'.repeat(4094)+'😀'+'\\\n'.repeat(8000)},[0,1,2]],z:'z'.repeat(9000)};
 const bidir=await db.preparePatch(e.s,eh,[{op:'add',path:'/nested',value:nested}],opts),exact=JSON.stringify(nested),pages=[];
 let at=0;
 while(at!==null){const p=db.previewText(bidir.stage,0,'new',at);assert.equal(p.text,exact.slice(at,p.next??exact.length));pages.push(p);at=p.next;}
 assert.ok(pages.length>5);
 for(const p of pages.slice().reverse())assert.deepEqual(db.previewText(bidir.stage,0,'new',p.offset),p);
 for(const p of pages)assert.deepEqual(db.previewText(bidir.stage,0,'new',p.offset),p);
 for(const pos of [0,1024,4096,exact.length-5,17,exact.length,0]){
  const p=db.previewText(bidir.stage,0,'new',pos);assert.equal(p.text,exact.slice(p.offset,p.next??exact.length));
 }
 db.cancel(bidir.stage);
 // A04.2: canonical boundaries independently derived from the exact JSON.
 // Both old 4096 split and new 4095-grid split; repeated forward/back,
 // escaped characters, empty/end cases. Test previous REQUEST offsets,
 // not an externally saved page index supplied to the production code.
 for(const v of [
  'x'.repeat(4094)+'😀'+'y'.repeat(4093)+'😀'+'\\\n"'.repeat(5000),
  'x'.repeat(4093)+'😀'+'y'.repeat(4093)+'😀'+'\\\n"'.repeat(5000),
  {['😀'+'x'.repeat(4092)]:['',{},[],null,true,1,'😀'.repeat(7000),'\\\n"'.repeat(3000)]},
  '', '😀'
 ]){
  const r=await db.preparePatch(e.s,eh,[{op:'add',path:'/symmetry',value:v}],opts),exact=JSON.stringify(v),pages=[];
  const boundary=k=>{const p=Math.min(k*4095,exact.length);return p>0&&p<exact.length&&/[\uDC00-\uDFFF]/.test(exact[p])?p-1:p;};
  let request=0;
  for(let k=0;;k++){
   const p=db.previewText(r.stage,0,'new',request),start=boundary(k),end=boundary(k+1);
   assert.equal(p.offset,start);assert.equal(p.text,exact.slice(start,end));assert.ok(p.text.length<=4096);
   assert.equal(p.next,end===exact.length?null:end);assert.equal(p.previous,Math.max(0,(k-1)*4095));
   pages.push(p);if(p.next===null)break;request=p.next;
  }
  for(let round=0;round<3;round++){
   let p=pages.at(-1);
   for(let k=pages.length-2;k>=0;k--){p=db.previewText(r.stage,0,'new',p.previous);assert.deepEqual(p,pages[k]);}
   for(let k=1;k<pages.length;k++){p=db.previewText(r.stage,0,'new',p.next);assert.deepEqual(p,pages[k]);}
  }
  db.cancel(r.stage);
 }
 console.log('N49-A04 NODE UNICODE SYMMETRY PASS');
 console.log('N49 STAGE/PREVIEW WITNESS PASS: six RFC operations, immutable P, ordered effects, Unicode paging, authenticated ciphertext, occupied, stale, resource and counter parity');
})().catch(e=>{console.error(e);process.exitCode=1;});
