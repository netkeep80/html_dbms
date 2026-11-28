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

// Cross-check real ciphertext from the exact historical /4 implementation,
// without shipping an old reader or rewriting the historical entry.
(async()=>{
 const old=await import('data:text/javascript;base64,'+Buffer.from(previous).toString('base64'));
 const oldHtml=cp.execFileSync('git',['show',base+':dist/html_dbms.html'],{encoding:'utf8'});
 const oldStarter=oldHtml.match(/<script id="starter-source" type="text\/plain">([\s\S]*?)<\/script>/)[1];
 const newStarter=html.match(/<script id="starter-source" type="text\/plain">([\s\S]*?)<\/script>/)[1];
 assert.notEqual(oldStarter,newStarter);
 const entry={type:'application/javascript',source:oldStarter,export:'main'};
 const before=old.newStore(),g=await old.createDatabase(before,'#55 synthetic vector',{entry});
 old.commit(before,g.store);
 const raw=old.snapshot(before);
 require('node:vm').runInThisContext(source,{filename:'shipped-core.js'});
 const next=globalThis.HTML_DBMS,after=next.adoptStore(raw);
 assert.deepEqual(await next.readState(after,g.rootHead),{name:'#55 synthetic vector',entry,$refs:{}});
 assert.equal((await next.verifyDatabase(after,g.rootHead)).status,'complete');
 assert.deepEqual(next.snapshot(after),raw);
 const ops=[{op:'add',path:'/witness',value:{text:'Криптография',n:42}}];
 const opts={timestamp:'2026-01-01T00:00:00.000Z'};
 const a=await old.patchRoot(before,g.rootHead,ops,opts);
 const b=await next.patchRoot(after,g.rootHead,ops,opts);
 assert.equal(a.rootHead,b.rootHead);
 old.publish(a.store,'#55 synthetic vector',a.rootHead,g.rootHead);
 next.publish(b.store,'#55 synthetic vector',b.rootHead,g.rootHead);
 old.commit(before,a.store);next.commit(after,b.store);
 assert.deepEqual(next.snapshot(after),old.snapshot(before),'Physical ciphertext or HEAD changed');
 assert.equal((await next.readState(after,b.rootHead)).entry.source,oldStarter);
 assert.equal((await next.verifyDatabase(after,b.rootHead)).status,'complete');
 console.log('CROSS-VERSION /4 CIPHERTEXT PASS: historical source untouched, fixed timestamp, exact physical records and HEAD');
})().catch(e=>{console.error(e);process.exitCode=1;});
