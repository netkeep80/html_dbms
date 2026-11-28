'use strict';
const assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto');
const db=require('../src/core-node.cjs'),p={classify:db.classify,validNumber:db.validNumber,parse:db.parseJson};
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
