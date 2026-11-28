'use strict';
const assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto'),fs=require('node:fs');
const db=require('../src/core-node.cjs'),codec=require('./protocol5-stream.cjs'),j=require('./protocol5-json-prototype.cjs');
const {corpus,different,zlib}=JSON.parse(cp.execFileSync('python3',['tests/protocol5-oracle.py'],{encoding:'utf8',maxBuffer:8*1024*1024}));
const golden=require('./protocol5-golden.json');
function checkJson(){
 for(const t of ['{"a":1,"\\u0061":2}','{"😀":1,"\\ud83d\\ude00":2}','{"x":{"":1,"":2}}','{"__proto__":1,"\\u005f_proto__":2}'])assert.throws(()=>j.parse(t),{code:'DUPLICATE_KEY'});
 for(const t of ['"\\ud800"','"\\udc00"','{"\\ud800":1}','"\ud800"','\ufeff{}','[1,]','{"a":1,}','{"a":01}'])assert.throws(()=>j.parse(t),{code:'INVALID_JSON'});
 for(const t of ['{"x":9007199254740993}','[-0]','[1e-400]','{"a":1.00000000000000001}'])assert.throws(()=>j.parse(t),{code:'INVALID_NUMBER'});
 for(const t of ['{"a":1,"b":{"a":2}}','{"é":1,"e\\u0301":2}','{"__proto__":1,"constructor":2,"":3}','["😀","\\ud83d\\ude00","\\u0000","1e999","a\\"-0","\\ufeff"]','[0,0.1,5e-324,9007199254740991]'])assert.deepEqual(j.parse(t),JSON.parse(t));
 for(const bytes of [[0xef,0xbb,0xbf,0x7b,0x7d],[0xc0,0xaf],[0xed,0xa0,0x80],[0x22,0xff,0x22],[0xf0,0x9f,0x98]])assert.throws(()=>j.parseBytes(Uint8Array.from(bytes)),{code:'INVALID_JSON'});
 assert.equal(j.parseBytes(Buffer.from('"😀"')),'😀');
 assert.deepEqual(j.parse('{"a":[1]}',{maxDepth:2,maxNodes:3,maxKeys:1}),{a:[1]});
 for(const opts of [{maxDepth:1},{maxNodes:2},{maxKeys:0},{maxBytes:5}])assert.throws(()=>j.parse('{"a":[1]}',opts),{code:'RESOURCE_LIMIT'});
 const h='A'.repeat(64);
 for(const x of [null,1,[],{}, {name:'n',entry:null}, {name:'n',entry:null,$refs:[]},{name:' ',entry:null,$refs:{}},{name:'n',entry:null,$refs:{'a/b':h}},{name:'n',entry:null,$refs:{x:'bad'}}])assert.throws(()=>j.root(x),{code:'INVALID_ROOT'});
 const valid=j.parse('{"name":"n","entry":null,"$refs":{"__proto__":"'+h+'","~":"'+h+'"},"extra":1}');
 assert.equal(j.root(valid),valid);
 for(const [s,want] of [['/',{alias:null,pointer:'/'}],['/a~1b',{alias:null,pointer:'/a~1b'}],['a/',{alias:'a',pointer:''}],['a//',{alias:'a',pointer:'//'}],['~/x',{alias:'~',pointer:'/x'}]])assert.deepEqual(j.ref(s),want);
 for(const s of ['', 'a','a/~2','/~'])assert.throws(()=>j.ref(s));
 // Root role applies after each committed event, not to generic child values.
 const validRoot={name:'n',entry:null,$refs:{}};
 const transient=db.patch(validRoot,[{op:'remove',path:'/name'},{op:'add',path:'/name',value:'renamed'}]);assert.equal(j.root(transient).name,'renamed');
 const invalid=db.patch(validRoot,[{op:'replace',path:'',value:null}]);assert.throws(()=>j.root(invalid),{code:'INVALID_ROOT'});
 assert.deepEqual(j.root(db.patch(invalid,[{op:'replace',path:'',value:validRoot}])),validRoot);
 for(const v of [null,[],{},1,'string',true])assert.deepEqual(j.parse(JSON.stringify(v)),v);
 console.log('P0 STRICT JSON AND ROOT PROTOTYPE PASS: decoded duplicates, scalar Unicode, BOM/UTF8, N0, bounded nodes/depth/keys, reserved fields and refs (not production)');
}
async function baseline(){
 const s=db.newStore(),g=await db.createDatabase(s,'P0');db.commit(s,g.store);
 const p=await db.patchRoot(s,g.rootHead,[{op:'replace',path:'',value:null}]);db.commit(s,p.store);
 assert.equal((await db.verifyDatabase(s,p.rootHead)).status,'complete');
 await assert.rejects(db.createDocument(s,p.rootHead,'child',null),TypeError);
 const t='[null,{"name":"P0","parent":null,"state":{"name":"P0","entry":null,"$refs":{},"x":1,"\\u0078":2}}]';
 const B=Buffer.from(t),h=crypto.createHash('sha256').update(B).digest(),id=crypto.createHash('sha256').update(h).digest().subarray(0,16),aes=crypto.createCipheriv('aes-256-gcm',h,id.subarray(0,12));
 const raw=db.newStore(),head=db.packHead(id,h);
 db.writePhysical(raw,id.toString('base64url'),Buffer.concat([aes.update(B),aes.final(),aes.getAuthTag()]).toString('base64url'));
 const opened=await db.openDatabase(raw,head);assert.equal(opened.report.status,'complete');assert.equal(opened.chain.state.x,2);
 console.log('P0 BASELINE DEFECT PASS: root null verified complete then TypeError; authenticated decoded duplicate last-wins');
}
async function sizing(label,s,rootHead){
 const all=await db.openDatabase(s,rootHead);assert.equal(all.report.status,'complete');
 const chains=[all.chain];for(const h of Object.values(all.chain.state.$refs))chains.push(await db.load(s,h));
 const seen=new Set();let B=0,C=0,ct4=0,ct5=0,min=Infinity,max=0,encodeMs=0,decodeMs=0;
 for(const chain of chains)for(const e of chain.events){
  if(seen.has(e.head))continue;seen.add(e.head);
  const raw=Buffer.from(JSON.stringify(e.r));assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),Buffer.from(db.unpackHead(e.head).hashBytes).toString('hex'));
  let start=performance.now();const c=await codec.bounded(raw,'encode',13*1024*1024);encodeMs+=performance.now()-start;
  start=performance.now();assert.deepEqual(Buffer.from(await codec.bounded(c,'decode',12*1024*1024)),raw);decodeMs+=performance.now()-start;
  B+=raw.length;C+=c.length;ct4+=Math.ceil(4*(raw.length+16)/3);ct5+=Math.ceil(4*(c.length+16)/3);min=Math.min(min,c.length);max=Math.max(max,c.length);
 }
 console.log('P0 PROJECTED SIZE',JSON.stringify({label,records:seen.size,B,C,ct4,ct5,store4:db.storeInfo(s).bytes,store5Estimate:db.storeInfo(s).bytes-ct4+ct5,min,max,encodeMs:Math.round(encodeMs),decodeMs:Math.round(decodeMs),heapUsed:process.memoryUsage().heapUsed}));
}
async function largeCodec(){
 // Codec-only input (not JSON), deterministic synthetic incompressible bytes at U cap.
 const B=Buffer.alloc(12*1024*1024);let seed=0x5701;
 for(let i=0;i<B.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;B[i]=seed&255;}
 const start=performance.now(),C=await codec.bounded(B,'encode',13*1024*1024);
 assert.ok(C.length>B.length&&C.length<=13*1024*1024);
 const decoded=await codec.bounded(C,'decode',B.length);
 assert.equal(Buffer.compare(Buffer.from(decoded),B),0);
 const below={};await assert.rejects(codec.bounded(B,'encode',C.length-1,4096,below),{code:'RESOURCE_LIMIT'});
 assert.ok(!below.complete&&(below.retained||0)<C.length);
 console.log('P0 INCOMPRESSIBLE CAP',JSON.stringify({B:B.length,C:C.length,overhead:C.length-B.length,ms:Math.round(performance.now()-start),below}));
}
async function workloads(){
 const {syntheticFixture}=require('../examples/cash/synthetic-pages.cjs'),{createModel}=require('../examples/cash/import-model.cjs');
 const fixture=syntheticFixture();const model=createModel(fixture);assert.equal(fixture.entries.length,720);
 assert.equal(fixture.sourceSha256,require('../examples/cash/pages-approval.json').fixtureSha256);
 const s=db.newStore(),g=await db.createDatabase(s,'Касса',{entry:{type:'application/javascript',export:'main',source:fs.readFileSync('examples/cash/cash-entry.js','utf8')}});db.commit(s,g.store);let h=g.rootHead;
 for(const [alias,v] of [['transactions',model.transactions],...Object.entries(model.catalogs)]){const c=await db.createDocument(s,h,alias,v);db.commit(s,c.store);h=c.rootHead;}
 db.publish(s,'Касса',h,g.rootHead);await sizing('approved synthetic cash',s,h);
 const a=db.newStore(),ag=await db.createDatabase(a,'Synthetic engineering');db.commit(a,ag.store);
 const components=Array.from({length:256},(_,i)=>({id:'demo-'+i,type:['sensor','relay','motor','cable'][i%4],ports:['in','out'],position:{x:i%16,y:Math.floor(i/16)},rating:i%5+1,connections:i?['demo-'+(i-1)]:[]}));
 const ad=await db.createDocument(a,ag.rootHead,'components',{components});db.commit(a,ad.store);await sizing('synthetic engineering AES-like (not actual AES fixture)',a,ad.rootHead);
 const l=db.newStore(),lg=await db.createDatabase(l,'Long synthetic');db.commit(l,lg.store);
 const d=await db.createDocument(l,lg.rootHead,'child',{payload:'x'.repeat(65536),n:0});db.commit(l,d.store);h=d.rootHead;
 for(let i=0;i<500;i++){const p=await db.patchDocument(l,h,'child',[{op:'replace',path:'/n',value:i+1}]);db.commit(l,p.store);h=p.rootHead;}
 await sizing('500 child writes',l,h);
}
(async()=>{
 assert.equal(db.VERSION,'HTML_DBMS/4');checkJson();await baseline();
 const result=await codec.probe(corpus,golden);
 const variants=different.variants;
 const b=codec.unhex(different.B);
 let heads=[],successors=[];
 for(const c of variants){const bytes=codec.unhex(c);assert.deepEqual(Buffer.from(await codec.bounded(bytes,'decode',b.length)),Buffer.from(b));heads.push(await codec.cryptoVector(bytes,null));successors.push(await codec.cryptoVector(bytes,golden[0].head));}
 assert.ok(new Set(heads.map(x=>x.head)).size>=2);assert.equal(new Set(successors.map(x=>x.id)).size,1);assert.ok(new Set(successors.map(x=>x.head)).size>=2);
 console.log('P0 DIFFERENT C',JSON.stringify({lengths:different.lengths,genesisDistinct:new Set(heads.map(x=>x.head)).size,successorIDs:new Set(successors.map(x=>x.id)).size,successorHeads:new Set(successors.map(x=>x.head)).size}));
 const oracle=cp.execFileSync('python3',['tests/protocol5-oracle.py','verify'],{input:JSON.stringify(result.native),encoding:'utf8'});console.log(oracle.trim());
 console.log('P0 NODE PROBE',JSON.stringify({node:process.version,zlib,strict:result.strict,interoperability:result.native.map(({name,bytes,pythonBytes,same})=>({name,bytes,pythonBytes,same})),outcomes:result.outcomes,bomb:result.bomb,golden:result.golden}));
 if(!result.strict)console.log('P0 RUNTIME BLOCKER: Node native decoder not strict; no /5 activation or fallback. This is an observed design gate, not a production pass.');
 await largeCodec();await workloads();
})().catch(e=>{console.error(e);process.exitCode=1;});
