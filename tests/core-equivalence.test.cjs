'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),acorn=require('acorn');
const base='2d77f39c0676d3fecf2e2920f6feb9c3c9370536';
const previous=cp.execFileSync('git',['show',base+':src/core.js'],{encoding:'utf8'});
const current=fs.readFileSync('src/core.js','utf8');
function ast(source,type='module'){
 return JSON.parse(JSON.stringify(acorn.parse(source,{ecmaVersion:'latest',sourceType:type}),(k,v)=>['start','end','loc','raw'].includes(k)?undefined:v));
}
assert.deepEqual(ast(current),ast(previous),'Core executable AST changed');
assert.notDeepEqual(ast(current.replace('MAX_RECORDS = 200000','MAX_RECORDS = 200001')),ast(previous));
const html=fs.readFileSync('dist/html_dbms.html','utf8');
const source=html.match(/<script id="core-source">([\s\S]*?)<\/script>/)[1];
const body=ast(source,'script').body[0].expression.callee.body.body;
const moduleBody=ast(current).body.filter(n=>n.type!=='ExportNamedDeclaration');
assert.equal(body[0].directive,'use strict');
assert.deepEqual(body.slice(1,-1),moduleBody,'Shipped executable core differs from ESM');
const publicAssignment=ast(fs.readFileSync('src/browser-core.js','utf8')).body.at(-1);
assert.deepEqual(body.at(-1),publicAssignment,'Browser surface changed during build');
assert.deepEqual(ast(fs.readFileSync('src/browser-core.js','utf8')),ast(cp.execFileSync('git',['show',base+':src/browser-core.js'],{encoding:'utf8'})));
console.log('CORE AST EQUIVALENCE PASS: exact baseline, shipped core and unchanged browser API; negative witness');
