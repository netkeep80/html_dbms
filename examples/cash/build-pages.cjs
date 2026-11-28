'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),os=require('node:os');
const db=require('../../src/core-node.cjs'),{syntheticFixture}=require('./synthetic-pages.cjs'),{createModel}=require('./import-model.cjs'),{entrySource}=require('./entry-source.cjs');
function storeFromHtml(html){const matches=[...html.matchAll(/<script id="db-store" type="application\/json">([\s\S]*?)<\/script>/g)];assert.equal(matches.length,1);return db.parseStore(matches[0][1]);}
async function audit(html){
 const f=syntheticFixture();assert.equal(f.sourceSha256,require('./pages-approval.json').fixtureSha256);
 const {transactions,catalogs}=createModel(f),s=storeFromHtml(html),{head,count}=db.storeInfo(s);assert.equal(count,1);
 assert.equal((await db.openDatabase(s,head)).status,'complete');assert.deepEqual(db.readState(s,head),{entry:{type:'application/javascript',export:'main',source:entrySource()},transactions,...catalogs});
 return {sha256:f.sourceSha256,rows:transactions.rows.length,documents:11,records:count};
}
async function build(out){const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'hdbms-approved-'));try{const f=path.join(tmp,'fixture.json');fs.writeFileSync(f,JSON.stringify(syntheticFixture()));cp.execFileSync(process.execPath,[path.join(__dirname,'build-demo.cjs'),f,out],{stdio:'inherit'});const summary=await audit(fs.readFileSync(out,'utf8'));console.log('SYNTHETIC DATA AUDIT PASS',JSON.stringify(summary));return summary;}finally{fs.rmSync(tmp,{recursive:true,force:true});}}
module.exports={audit,build,storeFromHtml};
// Локальная сборка не является разрешением deployment.
if(require.main===module){if(!process.argv[2])throw Error('Explicit new output required');build(path.resolve(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1;});}
