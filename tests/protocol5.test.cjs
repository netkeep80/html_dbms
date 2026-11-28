'use strict';
// Normative N1 witnesses against unchanged /4; not a /5 implementation.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const db=require('../src/core-node.cjs'),j=require('./protocol5-json-prototype.cjs');
function checkJson(){
 for(const t of ['{"a":1,"\\u0061":2}','{"😀":1,"\\ud83d\\ude00":2}','{"x":{"":1,"":2}}','{"__proto__":1,"\\u005f_proto__":2}'])assert.throws(()=>j.parse(t),{code:'INVALID_JSON',reason:'DUPLICATE_KEY'});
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
 console.log('N1 STRICT JSON AND ROOT PROTOTYPE PASS: decoded duplicates, scalar Unicode, BOM/UTF8, N0, bounded nodes/depth/keys, reserved fields and refs (not production)');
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
 console.log('N1 BASELINE DEFECT PASS: root null verified complete then TypeError; authenticated decoded duplicate last-wins');
}

// Independently construct exact plaintext-byte crypto with Node crypto,
// then compare to the baseline Web Crypto writer and reader. No alternative writer.
function rawVector(text,prev=null){
 const bytes=Buffer.from(text,'utf8'),h=crypto.createHash('sha256').update(bytes).digest();
 const id=crypto.createHash('sha256').update(prev?Buffer.from(prev,'base64url'):h).digest().subarray(0,16);
 const aes=crypto.createCipheriv('aes-256-gcm',h,id.subarray(0,12));
 const ct=Buffer.concat([aes.update(bytes),aes.final(),aes.getAuthTag()]);
 return {head:Buffer.concat([id,h]).toString('base64url'),id:id.toString('base64url'),ct:ct.toString('base64url'),bytes:bytes.length};
}
async function fixedBytes(){
 const name='N1',state={name,entry:null,$refs:{},n:1,text:'Учебный 😀'};
 const text=JSON.stringify([null,{name,parent:null,state}]),v=rawVector(text);
 assert.deepEqual(rawVector(text),v);assert.equal(v.head.length,64);assert.equal(v.id.length,22);
 assert.equal(Buffer.from(v.ct,'base64url').length,v.bytes+16);
 const a=db.newStore(),b=db.newStore();
 for(const s of [a,b]){
  const g=await db.genesis(s,name,state);
  assert.equal(g.head,v.head);assert.equal(db.readCipher(s,v.id),v.ct);
  const ops=[{op:'replace',path:'/n',value:2}],stamp='2026-01-01T00:00:00.000Z';
  const record=JSON.stringify([stamp,v.head,ops]),p=rawVector(record,v.head);
  const w=await db.append(s,v.head,ops,{timestamp:stamp});
  assert.equal(w.head,p.head);assert.equal(db.readCipher(s,p.id),p.ct);
  assert.equal(Buffer.from(p.ct,'base64url').length,p.bytes+16);
  assert.deepEqual(await db.readRecord(s,w.head),JSON.parse(record));
  assert.equal((await db.verifyDatabase(s,w.head)).status,'complete');
  const variant=rawVector(' '+record+'\n',v.head);
  assert.equal(variant.id,p.id);assert.notEqual(variant.head,p.head);
 }
 assert.deepEqual(db.snapshot(a),db.snapshot(b));
 // Strict noncanonical representation is permitted; hash original B, not JSON.stringify(parsed).
 const alternate=' '+text.replace('"n":1','"n":1.0')+'\n';
 assert.deepEqual(j.parse(alternate),JSON.parse(text));
 const x=rawVector(alternate);assert.notEqual(x.head,v.head);
 const raw=db.newStore();db.writePhysical(raw,x.id,x.ct);
 const before=db.snapshot(raw),revision=db.revision(raw);
 assert.deepEqual(await db.readRecord(raw,x.head),JSON.parse(text));
 assert.equal((await db.verifyDatabase(raw,x.head)).status,'complete');
 assert.deepEqual(db.snapshot(raw),before);assert.equal(db.revision(raw),revision);
 console.log('N1 FIXED-B CRYPTO PASS: independent Node crypto vs actual baseline Web Crypto; deterministic genesis and patch, fixed successor ID, noncanonical admitted bytes, unchanged physical history');
}
(async()=>{
 assert.equal(db.VERSION,'HTML_DBMS/4');
 checkJson();await baseline();await fixedBytes();
})().catch(e=>{console.error(e);process.exitCode=1;});
