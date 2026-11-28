'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),acorn=require('acorn');
const base='2d77f39c0676d3fecf2e2920f6feb9c3c9370536';
const previous=cp.execFileSync('git',['show',base+':src/core.js'],{encoding:'utf8'});
const current=fs.readFileSync('src/core.js','utf8');
function ast(source,type='module'){
 return JSON.parse(JSON.stringify(acorn.parse(source,{ecmaVersion:'latest',sourceType:type}),(k,v)=>['start','end','loc','raw'].includes(k)?undefined:v));
}
// #55 fixed-baseline equality was an implementation-stage witness; #46 intentionally changes resource algorithms.
const mutated=current.replace('MAX_RECORDS = 200000','MAX_RECORDS = 200001');
assert.notEqual(mutated,current);
assert.notDeepEqual(ast(mutated),ast(current));
const html=fs.readFileSync('dist/html_dbms.html','utf8');
const source=html.match(/<script id="core-source">([\s\S]*?)<\/script>/)[1];
const body=ast(source,'script').body[0].expression.callee.body.body;
const moduleBody=ast(current).body.filter(n=>n.type!=='ExportNamedDeclaration');
assert.equal(body[0].directive,'use strict');
assert.deepEqual(body.slice(1,-1),moduleBody,'Shipped executable core differs from ESM');
const publicAssignment=ast(fs.readFileSync('src/browser-core.js','utf8')).body.at(-1);
assert.deepEqual(body.at(-1),publicAssignment,'Browser surface changed during build');
const apiBase='7e23101dd2bda0950eaeccf75e646e6031390c86';
function apiKeys(assignment){return assignment.expression.right.properties.map(p=>p.key.name).sort();}
const expected=[...apiKeys(ast(cp.execFileSync('git',['show',apiBase+':src/browser-core.js'],{encoding:'utf8'})).body.at(-1)),'debugDatabase','diagnosticText','parseStore','verifyCatalog'].sort();
assert.deepEqual(apiKeys(publicAssignment),expected,'Unexpected browser API change');
assert.throws(()=>assert.deepEqual([...apiKeys(publicAssignment),'unapproved'].sort(),expected));
assert.throws(()=>assert.deepEqual(body.slice(1,-1),ast(mutated).body.filter(n=>n.type!=='ExportNamedDeclaration')));
assert.equal(new Set(expected).size,expected.length);
console.log('CORE AST EQUIVALENCE PASS: exact shipped core vs current ESM; explicit four-function API delta; negative witnesses');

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
 const nextCore=await import('data:text/javascript;base64,'+Buffer.from(current).toString('base64'));
 const aStore=old.newStore(),bStore=nextCore.newStore();
 const initial={a:[1,2,3],b:{x:'é😀'}};
 const ga=await old.genesis(aStore,'vector',initial),gb=await nextCore.genesis(bStore,'vector',initial);
 assert.equal(ga.head,gb.head);assert.deepEqual(old.snapshot(aStore),nextCore.snapshot(bStore));
 const multi=[{op:'move',from:'/a/0',path:'/a/-'},{op:'copy',from:'/b',path:'/b/c'},{op:'test',path:'/a/0',value:2},{op:'remove',path:'/b/c'}];
 const pa=await old.append(aStore,ga.head,multi,opts),pb=await nextCore.append(bStore,gb.head,multi,opts);
 assert.equal(pa.head,pb.head);assert.deepEqual(old.snapshot(aStore),nextCore.snapshot(bStore));
 assert.deepEqual(await old.readState(aStore,pa.head),await nextCore.readState(bStore,pb.head));
 assert.throws(()=>next.validateStore({format:'HTML_DBMS/3',records:{}}),{code:'UNSUPPORTED_STORAGE'});
 console.log('CROSS-VERSION /4 CIPHERTEXT PASS: historical source untouched, fixed timestamp, exact physical records and HEAD');
})().catch(e=>{console.error(e);process.exitCode=1;});
