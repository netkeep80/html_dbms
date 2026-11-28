'use strict';
const assert=require('node:assert/strict'),cp=require('node:child_process'),fs=require('node:fs'),zlib=require('node:zlib'),cryptoNode=require('node:crypto');
const db=require('../src/core-node.cjs'),j=require('./protocol5-json-prototype.cjs'),k=require('./n2-codec.cjs'),r=require('./n2-replay.cjs');
const bytes=h=>new Uint8Array(Buffer.from(h,'hex')),hex=b=>Buffer.from(b).toString('hex'),B=x=>new TextEncoder().encode(JSON.stringify(x)),stamp='2026-01-01T00:00:00.000Z';
const {vectors,cases}=JSON.parse(cp.execFileSync('python3',['tests/n2-oracle.py'],{encoding:'utf8',maxBuffer:8*1024*1024}));
async function vectorsTest(){
 for(const v of [...vectors,...cases]){
  const d=bytes(v.D),b=bytes(v.B),a=k.delta(d,b),next=k.applyDelta(d,a),c=k.encode(b,next);
  assert.equal(hex(a),v.delta);assert.equal(hex(next),v.nextD);assert.equal(hex(c),v.C);assert.equal(hex(k.decode(bytes(v.C),next)),v.B);
 }
 const ctx={records:{},rev:0,proof:null},gold=[];
 for(const v of vectors){
  const P=JSON.parse(Buffer.from(v.B,'hex').toString()),s=await r.prepare(ctx,P,stamp);
  assert.equal(hex(s.M),v.M);assert.equal(s.sealed.head,v.head);
  assert.deepEqual(s.sealed,r.independentSeal(bytes(v.M),ctx.proof?r.raw(ctx.proof.head):null));
  gold.push({...v,ciphertext:s.sealed.ct,tag:hex(r.raw(s.sealed.ct).slice(-16)),S:s.proof.S});
  assert.equal(s.stats.sha,2);assert.equal(s.stats.encrypt,1);assert.equal(s.stats.decrypt,0);assert.equal(s.stats.scans,0);assert.equal(s.stats.headDecode,ctx.proof?1:0);
  r.commit(ctx,s);const opened=await r.replay(ctx.records,ctx.proof.head);assert.deepEqual(opened.S,ctx.proof.S);assert.equal(hex(opened.D),hex(ctx.proof.D));
 }
 console.log('N2 GOLDEN',JSON.stringify(gold));
 console.log('N2 PYTHON ORACLE PASS',vectors.length,cases.length);
 // Fixed immutable genesis/first patch expected bytes from independent first run.
 const fixed=require('./n2-golden.json');assert.deepEqual(gold.slice(0,2),fixed);
 assert.ok(gold.some(x=>x.delta===''));assert.ok(gold.some(x=>x.delta.length>0));
 // First newly-added fragment is used immediately: first token match into D.
 const first=gold[1],C=bytes(first.C);assert.ok(C[4]>=128&&C[5]*256+C[6]<=bytes(first.nextD).length);
 const before=JSON.stringify(ctx),proof=ctx.proof;
 const ops=[{op:'add',path:'/a/-',value:5}],s=await r.prepare(ctx,ops,stamp),t=await r.prepare(ctx,ops,stamp);
 assert.deepEqual(s.sealed,t.sealed);assert.equal(JSON.stringify(ctx),before);assert.equal(ctx.proof,proof); // cancel by discard
 await assert.rejects(r.prepare(ctx,[{op:'replace',path:'',value:null}],stamp),{code:'INVALID_ROOT'});
 await assert.rejects(r.prepare(ctx,[{op:'remove',path:''},{op:'add',path:'',value:{}}],stamp),{code:'INVALID_PATCH'});assert.equal(JSON.stringify(ctx),before);
 r.commit(ctx,s);const committed=JSON.stringify(ctx);assert.throws(()=>r.commit(ctx,t),{code:'STALE_TRANSACTION'});assert.equal(JSON.stringify(ctx),committed);
 // historical open with independent dictionary, overwrite same canonical slot, old head fails
 const old=ctx.proof.head,h=vectors[1].head,at=await r.replay(ctx.records,h),historical={records:ctx.records,rev:ctx.rev,proof:{head:h,S:at.S,D:at.D}};
 const branch=await r.prepare(historical,[{op:'add',path:'/a/-',value:'overwrite'}],stamp);
 assert.throws(()=>r.commit(historical,branch),{code:'SUCCESSOR_OCCUPIED'});r.commit(historical,branch,{overwrite:true});
 await assert.rejects(r.replay(historical.records,old),{code:'INVALID_GCM'});
 assert.deepEqual((await r.replay(historical.records,branch.proof.head)).S,branch.proof.S);
 const stats={};await assert.rejects(r.replay(historical.records,branch.proof.head,{maxForward:1,stats}),{code:'RESOURCE_LIMIT'});assert.ok(stats.decodes>0);
 const reverse={};await assert.rejects(r.replay(historical.records,branch.proof.head,{maxReverse:1,stats:reverse}),{code:'RESOURCE_LIMIT'});assert.equal(reverse.decodes,undefined);
 // Authentication/hash gate: invalid GCM and valid GCM under wrong H.
 const gen=vectors[0],id=Buffer.from(gen.id,'hex').toString('base64url'),ct=r.raw(gold[0].ciphertext);ct[0]^=1;
 const st={};await assert.rejects(r.authenticated({[id]:r.b64(ct)},gen.head,st),{code:'INVALID_GCM'});assert.equal(st.headers,undefined);
 const fake=r.raw(gen.head);fake[16]^=1;const key=await crypto.subtle.importKey('raw',fake.slice(16),'AES-GCM',false,['encrypt']);const wrong=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:fake.slice(0,12),tagLength:128},key,bytes(gen.M)));
 await assert.rejects(r.authenticated({[id]:r.b64(wrong)},r.b64(fake),st),{code:'HASH_MISMATCH'});assert.equal(st.headers,undefined);
 // A valid GCM/hash can enclose a semantic error; do not claim a crypto break.
 const invalidD=k.cat(Uint8Array.of(0,65),new Uint8Array(65),Uint8Array.of(0,0,0,0));
 const badD=await r.seal(invalidD,null);await assert.rejects(r.replay({[badD.id]:badD.ct},badD.head),{code:'INVALID_DICTIONARY_PATCH'});
 const invalidC=k.message(null,stamp,k.empty(),Uint8Array.of(0,0,0,4,129,0,0)),badC=await r.seal(invalidC,null);
 await assert.rejects(r.replay({[badC.id]:badC.ct},badC.head),{code:'INVALID_DICTIONARY_INDEX'});
 const missing=new Uint8Array(48).fill(19),missingM=k.message(missing,stamp,k.empty(),k.encode(B([{op:'add',path:'/x',value:1}]))),missingV=await r.seal(missingM,missing);
 await assert.rejects(r.replay({[missingV.id]:missingV.ct},missingV.head),{code:'MISSING_RECORD'});
 const wrongAddress=await r.seal(missingM,new Uint8Array(48).fill(20));
 await assert.rejects(r.replay({[wrongAddress.id]:wrongAddress.ct},wrongAddress.head),{code:'ADDRESS_MISMATCH'});
 const fresh={records:{},rev:0,proof:null},freshStage=await r.prepare(fresh,JSON.parse(Buffer.from(gen.B,'hex').toString()));
 assert.equal(hex(freshStage.proof.D),gen.nextD);assert.equal(freshStage.sealed.head,gen.head);
 await assert.rejects(r.prepare(fresh,{n:-0}),{code:'INVALID_NUMBER'});
 console.log('N2 ATOMIC/HISTORICAL/AUTH GATES PASS (isolated model)');
}
function negatives(){
 const D=new Uint8Array(k.W).fill(1),a=new Uint8Array(64).fill(2),next=k.applyDelta(D,a);
 assert.equal(next.length,k.W);assert.equal(next[0],1);assert.equal(next[k.W-65],1);assert.equal(next[k.W-64],2);assert.equal(D[k.W-1],1);
 assert.throws(()=>k.applyDelta(D,new Uint8Array(65)),{code:'INVALID_DICTIONARY_PATCH'});
 const C=k.encode(B({x:'a'.repeat(10000)}),D);
 assert.deepEqual(k.decode(C,D),B({x:'a'.repeat(10000)}));
 for(const c of [C.slice(0,-1),k.cat(C,Uint8Array.of(0)),Uint8Array.of(0,0,0,4,129,0,0),Uint8Array.of(0,0,0,4,129,0,1)])assert.throws(()=>k.decode(c));
 assert.throws(()=>k.decode(C,D,100),{code:'RESOURCE_LIMIT'});
 const overlap=Uint8Array.of(0,0,0,8,0,97,132,0,1);assert.equal(Buffer.from(k.decode(overlap)).toString(),'aaaaaaaa');
 assert.throws(()=>k.encode(B('a'.repeat(100)),k.empty(),{limit:1}),{code:'RESOURCE_LIMIT'});
 assert.throws(()=>k.header(Uint8Array.of(0,65,0,0,0,0)),{code:'INVALID_DICTIONARY_PATCH'});
 assert.throws(()=>k.header(Uint8Array.of(2,0,0,0,0,0)),{code:'INVALID_EVENT'});
 // Scoped helper supports non-destructive root ops; root remove/move-from explicitly not translated.
 const p='/a~1b',S={'a/b':[1,2,3],'':null,'~':{}};
 const scope=(ops,pointer=p)=>ops.map(o=>{
  if((o.op==='remove'&&o.path==='')||(o.op==='move'&&o.from==='')||(['copy','move'].includes(o.op)&&o.path===''))throw Error('unsupported scoped root operation');
  for(const q of [o.path,...(Object.hasOwn(o,'from')?[o.from]:[])])if(typeof q!=='string'||q!==''&&!q.startsWith('/')||/~(?![01])/.test(q))throw Error('pointer');
  return {...o,op:o.op==='add'&&o.path===''?'replace':o.op,path:pointer+o.path,...(Object.hasOwn(o,'from')?{from:pointer+o.from}:{})};
 });
 for(const ops of [[{op:'move',from:'/0',path:'/2'}],[{op:'copy',from:'/0',path:'/-'}],[{op:'replace',path:'',value:[9]}],[{op:'test',path:'',value:[1,2,3]},{op:'add',path:'/1',value:0}],[{op:'remove',path:'/1'}]]){
  assert.deepEqual(db.patch(S,scope(ops))['a/b'],db.patch(S['a/b'],ops));
 }
 assert.throws(()=>scope([{op:'remove',path:''}]));assert.throws(()=>scope([{op:'move',from:'',path:'/0'}]));
 // Independent explicit expectations catch root-add array insertion and from-index shifts.
 const array={a:[[1,2],['old'],[3]]};
 assert.deepEqual(db.patch(array,scope([{op:'add',path:'',value:['new']}],'/a/1')),{a:[[1,2],['new'],[3]]});
 assert.deepEqual(db.patch(S,scope([{op:'move',from:'/0',path:'/2'}]))['a/b'],[2,3,1]);
 assert.deepEqual(db.patch(S,scope([{op:'copy',from:'',path:'/-'}]))['a/b'],[1,2,3,[1,2,3]]);
 assert.throws(()=>scope([{op:'copy',from:'/0',path:''}]));assert.throws(()=>scope([{op:'test',path:'/bad~2',value:1}]));
 const multi=db.patch(S,[{op:'replace',path:'/',value:5},{op:'add',path:'/a~1b/-',value:4},{op:'add',path:'/~0/x',value:true}]);assert.deepEqual(multi,{'a/b':[1,2,3,4],'':5,'~':{x:true}});
 console.log('N2 NEGATIVES AND SCOPED PATCH WITNESSES PASS (baseline patch not independent RFC oracle)');
}
const physical=m=>27+Math.ceil(4*(m+16)/3); // record key + colon + ciphertext quotes; separators separate
const envelope=Buffer.byteLength(JSON.stringify({format:'HTML_DBMS/5',head:'A'.repeat(64),records:{}}));
function oldDelta(D,b,s){const n=Math.min(64,Math.floor(b.length/3));if(n<12)return k.empty();for(let i=0;i+n<=D.length;i++){let j=0;while(j<n){s.work=(s.work||0)+1;if(D[i+j]!==b[j])break;j++;}if(j===n)return k.empty();}return b.slice(0,n);}
function measure(label,payloads){
 const names=['B','C','D','E','F','E-after','E-prefix'];const sizes=Object.fromEntries(names.map(n=>[n,{physical:envelope+payloads.length-1,B:0,C:0,delta:0,maxD:0,work:0,ms:0}]));
 let rolling=k.empty(),D=k.empty(),after=k.empty(),oldD=k.empty(),S,maxState=0,maxNodes=0,maxDepth=0;for(let i=0;i<payloads.length;i++){
  S=i?db.patch(S,payloads[i]):payloads[i];maxState=Math.max(maxState,B(S).length);let nodes=0,depth=0;function walk(x,d){nodes++;depth=Math.max(depth,d);if(x!==null&&typeof x==='object')for(const v of Object.values(x))walk(v,d+1);}walk(S,0);maxNodes=Math.max(maxNodes,nodes);maxDepth=Math.max(maxDepth,depth);
  const b=B(payloads[i]),head=i?73:1;
  for(const mode of names){
   const s=sizes[mode],t=performance.now(),w={};let c,a=k.empty(),d=k.empty();
   if(mode==='B')c=b;
   else if(mode==='C')c=k.encode(b,d,w);
   else if(mode==='D'){d=rolling;c=k.encode(b,d,w);}
   else if(mode==='E'){a=k.delta(D,b,w);D=k.applyDelta(D,a);d=D;c=k.encode(b,d,w);}
   else if(mode==='E-after'){a=k.delta(after,b,w);d=after;c=k.encode(b,d,w);after=k.applyDelta(after,a);}
   else if(mode==='E-prefix'){a=oldDelta(oldD,b,w);oldD=k.applyDelta(oldD,a);d=oldD;c=k.encode(b,d,w);}
   else c=zlib.deflateRawSync(b);
   if(mode!=='B'&&mode!=='F')assert.equal(hex(k.decode(c,d)),hex(b));
   s.B+=b.length;s.C+=c.length;s.delta+=a.length;s.maxD=Math.max(s.maxD,d.length);s.physical+=physical(head+(mode.startsWith('E')?1+a.length:0)+c.length);s.work+=w.work||0;s.ms+=performance.now()-t;
  }
  rolling=k.tail(rolling,b);
 }
 for(const s of Object.values(sizes))s.ms=Math.round(s.ms);
 console.log('N2 COMPARISON',JSON.stringify({label,events:payloads.length,maxState,maxNodes,maxDepth,sizes}));
 return sizes;
}
// Old architecture comparison for synthetic payloads. Split cross-document operation
// into sequential child operations only for A; that is not an atomic /4 equivalent.
async function oldBaseline(label,payloads){
 const s=db.newStore(),g=await db.createDatabase(s,'Synthetic A');db.commit(s,g.store);let h=g.rootHead,S=payloads[0];
 for(const [name,v] of Object.entries(S)){const t=await db.createDocument(s,h,name,v);db.commit(s,t.store);h=t.rootHead;}
 const parts=p=>p.slice(1).split('/').map(x=>x.replace(/~1/g,'/').replace(/~0/g,'~'));
 const val=(x,p)=>parts(p).reduce((v,k)=>v[k],x);
 for(const ops of payloads.slice(1)){
  for(const op of ops){
   const i=op.path.indexOf('/',1),name=parts(op.path)[0],p=i<0?'':op.path.slice(i);
   let t;
   if(op.op==='add'&&p===''&&!Object.hasOwn(S,name))t=await db.createDocument(s,h,name,op.value);
   else if(op.op==='copy')t=await db.patchDocument(s,h,name,[{op:'add',path:p,value:val(S,op.from)}]);
   else t=await db.patchDocument(s,h,name,[{...op,path:p}]);
   db.commit(s,t.store);h=t.rootHead;S=db.patch(S,[op]);
  }
 }
 db.publish(s,'Synthetic A',h,g.rootHead);
 const v=await db.openDatabase(s,h);assert.equal(v.report.status,'complete');
 for(const [name,child] of Object.entries(v.chain.state.$refs))assert.deepEqual((await db.load(s,child)).state,S[name]);
 assert.equal(Object.keys(v.chain.state.$refs).length,Object.keys(S).length);
 console.log('N2 A ACTUAL BASELINE',JSON.stringify({label,records:db.storeInfo(s).count,bytes:db.storeInfo(s).bytes}));
}
async function datasets(){
 const {syntheticFixture}=require('../examples/cash/synthetic-pages.cjs'),{createModel,SHEETS}=require('../examples/cash/import-model.cjs');
 const f=syntheticFixture();assert.equal(f.sourceSha256,require('../examples/cash/pages-approval.json').fixtureSha256);
 const {transactions,catalogs}=createModel(f),entry={type:'application/javascript',export:'main',source:fs.readFileSync('examples/cash/cash-entry.js','utf8')};
 const docs=[['transactions',transactions],...SHEETS.map(([name])=>[name,catalogs[name]])];
 // Same ordered workload: empty root with entry, 11 logical inserts; not a historical migration.
 const s=db.newStore(),g=await db.createDatabase(s,'Synthetic',{entry});db.commit(s,g.store);let h=g.rootHead;
 const cash=[{entry}];
 for(const [name,v] of docs){const p=await db.createDocument(s,h,name,v);db.commit(s,p.store);h=p.rootHead;cash.push([{op:'add',path:'/'+db.escapePtr(name),value:v}]);}
 db.publish(s,'Synthetic',h,g.rootHead);console.log('N2 A ACTUAL BASELINE',JSON.stringify({label:'cash',records:db.storeInfo(s).count,bytes:db.storeInfo(s).bytes}));measure('approved synthetic cash',cash);
 const components=Array.from({length:256},(_,i)=>({id:'demo-'+i,type:['sensor','relay','motor','cable'][i%4],ports:['in','out'],rating:i%5+1,position:{x:i%16,y:i>>4}}));
 const engineering=[{},[{op:'add',path:'/components',value:components}],...Array.from({length:100},(_,i)=>[{op:'replace',path:'/components/'+i+'/rating',value:7}])];await oldBaseline('synthetic engineering',engineering);measure('synthetic engineering',engineering);
 const long=[{doc:{payload:'x'.repeat(65536),n:0}},...Array.from({length:500},(_,i)=>[{op:'replace',path:'/doc/n',value:i+1}])];
 const ls=db.newStore(),lg=await db.createDatabase(ls,'Long synthetic');db.commit(ls,lg.store);const child=await db.createDocument(ls,lg.rootHead,'doc',long[0].doc);db.commit(ls,child.store);h=child.rootHead;
 for(let i=0;i<500;i++){const p=await db.patchDocument(ls,h,'doc',[{op:'replace',path:'/n',value:i+1}]);db.commit(ls,p.store);h=p.rootHead;}
 console.log('N2 A ACTUAL BASELINE',JSON.stringify({label:'long (genesis and doc separate in A)',records:db.storeInfo(ls).count,bytes:db.storeInfo(ls).bytes}));measure('500 writes',long);
 const small=[{},...Array.from({length:200},(_,i)=>[{op:'add',path:'/doc'+i,value:{type:'Учебный',name:'sensor',settings:{voltage:400}}}]),[{op:'replace',path:'/doc0/settings/voltage',value:380},{op:'copy',from:'/doc0/settings',path:'/doc1/settings'}]];await oldBaseline('small documents (cross-doc split in A)',small);measure('small documents and interdocument',small);
 let seed=6263;const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;};const str=Array.from({length:65536},()=>String.fromCharCode(32+random()%95)).join('');
 const randomData=[{random:str}];await oldBaseline('incompressible JSON proxy',randomData);measure('incompressible JSON proxy',randomData);
 const large=[{a:str,b:'Учебный 🧪'.repeat(8192)},[{op:'replace',path:'/a',value:str.split('').reverse().join('')}], [{op:'replace',path:'/b',value:'新しい'.repeat(40000)}]];await oldBaseline('large diverse Unicode',large);measure('large diverse Unicode',large);
 // Larger codec-only random byte witness; no JSON or production cap claim.
 const randomBytes=new Uint8Array(1024*1024);for(let i=0;i<randomBytes.length;i++)randomBytes[i]=random()&255;
 const incompressible=k.encode(randomBytes);assert.deepEqual(k.decode(incompressible),randomBytes);
 console.log('N2 RANDOM CODEC',JSON.stringify({B:randomBytes.length,C:incompressible.length,cap:4+randomBytes.length+Math.ceil(randomBytes.length/128)}));
 const ctx={records:{},rev:0,proof:null};let w=0,start=performance.now();for(const p of long){const s=await r.prepare(ctx,p,stamp);r.commit(ctx,s);w+=s.stats.work||0;}
 const writeMs=performance.now()-start,stats={};const x=await r.replay(ctx.records,ctx.proof.head,{stats});assert.deepEqual(x.S,ctx.proof.S);assert.equal(hex(x.D),hex(ctx.proof.D));
 console.log('N2 ACTUAL E REPLAY',JSON.stringify({records:x.events,physical:Buffer.byteLength(JSON.stringify({format:'HTML_DBMS/5',head:x.head,records:ctx.records})),writeMs:Math.round(writeMs),reverseMs:Math.round(stats.reverseMs),forwardMs:Math.round(stats.forwardMs),reverseBytes:x.reverseBytes,forwardBytes:x.forwardBytes,work:w,decodeWork:stats.work,heapUsed:process.memoryUsage().heapUsed,rss:process.memoryUsage().rss,maxRSSKiB:process.resourceUsage().maxRSS}));
}
(async()=>{assert.equal(db.VERSION,'HTML_DBMS/4');await vectorsTest();negatives();await datasets();console.log('N2 EXTERNAL PASS');})().catch(e=>{console.error(e);process.exitCode=1;});
