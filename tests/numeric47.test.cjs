'use strict';
const assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto');
const db=require('../src/core-node.cjs'),p=require('./numeric47-prototype.cjs');
const vectors=JSON.parse(cp.execFileSync('python3',['tests/numeric47-oracle.py'],{encoding:'utf8',maxBuffer:8*1024*1024}));
function bits(x){const b=Buffer.alloc(8);b.writeDoubleBE(x);return b.toString('hex');}
let ok=0;
for(const {text,expected,bits:expectedBits} of vectors){
 assert.equal(p.classify(text),expected,text.slice(0,80));
 if(expected==='OK'){
  ok++;const n=p.parse(text);assert.equal(bits(n),expectedBits);assert.ok(p.validNumber(n));
  const out=JSON.stringify(n);assert.equal(p.classify(out),'OK',out);assert.equal(bits(p.parse(out)),expectedBits);
 }else if(expected!=='SYNTAX')assert.throws(()=>p.parse(text),{code:'INVALID_NUMBER',reason:expected});
}
const long=[
 ['0e'+'9'.repeat(20000),'OK'],['-0e-'+'9'.repeat(20000),'NEGATIVE_ZERO'],
 ['1e'+'9'.repeat(20000),'OVERFLOW'],['1e-'+'9'.repeat(20000),'UNDERFLOW'],
 ['1e'+'0'.repeat(20000)+'1','OK'],['1'+'0'.repeat(20000)+'e-20000','OK'],
 ['0.'+'0'.repeat(20000)+'1e20001','OK'],['0.'+'0'.repeat(20000)+'1e20000','OK']
];
for(const [s,expected] of long)assert.equal(p.classify(s),expected);
assert.deepEqual(p.parse('{"9007199254740993":["1e999","\\u0031e999","a\\"-0",{"n":0.1}]}'),{'9007199254740993':['1e999','1e999','a"-0',{n:0.1}]});
assert.throws(()=>p.parse('{"a":[1,{"n":9007199254740993}]}'),{code:'INVALID_NUMBER'});
assert.throws(()=>p.parse('{"a":1.00000000000000001}'),{code:'INVALID_NUMBER'});
for(const x of [-0,Infinity,NaN,9007199254740992])assert.equal(p.validNumber(x),false);
for(const x of [0,1,0.1,Number.MIN_VALUE,Number.MAX_SAFE_INTEGER])assert.equal(p.validNumber(x),true);
assert.equal(p.validNumber(JSON.parse('1.00000000000000001')),true);
assert.equal(p.validNumber(JSON.parse('1e-400')),true);
assert.deepEqual(db.patch({n:1},p.parse('[{"op":"test","path":"/n","value":1e0}]')),{n:1});
assert.deepEqual(db.patch({n:0.1},p.parse('[{"op":"test","path":"/n","value":0.10000000000000001}]')),{n:0.1});
assert.throws(()=>db.patch({n:0.1+0.2},p.parse('[{"op":"test","path":"/n","value":0.3}]')),{code:'INVALID_PATCH'});
assert.throws(()=>db.patch({n:1},p.parse('[{"op":"test","path":"/n","value":"1"}]')),{code:'INVALID_PATCH'});
assert.throws(()=>p.parse('[{"op":"test","path":"/n","value":1.00000000000000001}]'),{code:'INVALID_NUMBER'});
console.log('N0 ORACLE PASS',JSON.stringify({vectors:vectors.length,accepted:ok,rejected:vectors.length-ok,long:long.length,roundtrip:ok}));
// Independent AES-GCM from raw UTF8, never stringify the disputed number first.
function rawEvent(s,text,previous=null){
 const bytes=Buffer.from(text),h=crypto.createHash('sha256').update(bytes).digest();
 const id=crypto.createHash('sha256').update(previous?Buffer.from(previous,'base64url'):h).digest().subarray(0,16);
 const cipher=crypto.createCipheriv('aes-256-gcm',h,id.subarray(0,12));
 db.writePhysical(s,id.toString('base64url'),Buffer.concat([cipher.update(bytes),cipher.final(),cipher.getAuthTag()]).toString('base64url'));
 return db.packHead(id,h);
}
const rawRoot=t=>'[null,{"name":"N0","parent":null,"state":{"name":"N0","entry":null,"$refs":{},"n":'+t+'}}]';
(async()=>{
 assert.equal(db.VERSION,'HTML_DBMS/4');
 const cases=[['9007199254740993',9007199254740992],['9.007199254740993e15',9007199254740992],['1.00000000000000001',1],['1e-400',0],['-0',0],['0.1',0.1],['5e-324',Number.MIN_VALUE]];
 for(const [lexeme,n] of cases){
  const s=db.newStore(),h=rawEvent(s,rawRoot(lexeme));db.publish(s,'N0',h);
  const before=db.snapshot(s),rev=db.revision(s);
  const opened=await db.openDatabase(s,h);assert.equal(opened.report.status,'complete');
  assert.equal(opened.chain.state.n,n);assert.deepEqual(db.snapshot(s),before);assert.equal(db.revision(s),rev);
  if(lexeme==='-0')assert.ok(Object.is((await db.readRecord(s,h))[1].state.n,-0));
  console.log('BASELINE AUTHENTICATED /4',JSON.stringify({lexeme,state:n,head:h,status:opened.report.status}));
 }
 const o=db.newStore(),oh=rawEvent(o,rawRoot('1e309'));
 const d=await db.inspect(o,oh);assert.equal(d.status,'broken');assert.equal(d.code,'INVALID_JSON');
 const s=db.newStore(),g=await db.createDatabase(s,'Baseline');db.commit(s,g.store);
 const c=await db.createDocument(s,g.rootHead,'doc',JSON.parse('{"n":9007199254740993,"z":-0,"u":1e-400,"f":1.00000000000000001}'));db.commit(s,c.store);
 assert.deepEqual(await db.readState(s,c.documentHead),{n:9007199254740992,z:0,u:0,f:1});
 const r=await db.patchDocument(s,c.rootHead,'doc',JSON.parse('[{"op":"test","path":"/n","value":9007199254740992},{"op":"test","path":"/f","value":1.00000000000000002},{"op":"add","path":"/v","value":9007199254740993}]'));db.commit(s,r.store);
 assert.equal((await db.readState(s,r.documentHead)).v,9007199254740992);
 const raw=db.newStore(),h=rawEvent(raw,rawRoot('1'));
 const ph=rawEvent(raw,'["2026-01-01T00:00:00.000Z","'+h+'",[{"op":"test","path":"/n","value":1.00000000000000001}]]',h);
 assert.equal((await db.inspect(raw,ph)).status,'complete');
 const before=db.snapshot(s),revision=db.revision(s);
 await assert.rejects(db.patchDocument(s,r.rootHead,'doc',[{op:'add',path:'/bad',value:Infinity}]),{code:'INVALID_JSON'});
 assert.deepEqual(db.snapshot(s),before);assert.equal(db.revision(s),revision);
 assert.throws(()=>db.adoptStore({format:'HTML_DBMS/5',records:{}}),{code:'UNSUPPORTED_STORAGE'});
 console.log('BASELINE NUMERIC WITNESSES PASS: actual /4 core, raw authenticated genesis and patch, materialized genesis/patch, overflow diagnosis, atomic existing rejection; not /5 acceptance');
})().catch(e=>{console.error(e);process.exitCode=1;});
