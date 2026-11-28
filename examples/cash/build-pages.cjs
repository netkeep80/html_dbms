'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const db=require('../../src/core-node.cjs'),{syntheticFixture}=require('./synthetic-pages.cjs'),{createModel}=require('./import-model.cjs'),{entrySource}=require('./entry-source.cjs');
function storeFromHtml(html){const matches=[...html.matchAll(/<script id="db-store" type="application\/json">([\s\S]*?)<\/script>/g)];assert.equal(matches.length,1);return db.parseStore(matches[0][1]);}
async function audit(html){
 const f=syntheticFixture();assert.equal(f.sourceSha256,require('./pages-approval.json').fixtureSha256);
 const {transactions,catalogs}=createModel(f),s=storeFromHtml(html),{head,count}=db.storeInfo(s);assert.equal(count,1);
 assert.equal((await db.openDatabase(s,head)).status,'complete');assert.deepEqual(db.readState(s,head),{entry:{type:'application/javascript',export:'main',source:entrySource()},transactions,...catalogs});
 return {sha256:f.sourceSha256,rows:transactions.rows.length,documents:11,records:count};
}
async function build(out){cp.execFileSync(process.execPath,[path.join(__dirname,'build-demo.cjs'),' ',out].filter(x=>x!==' '),{stdio:'inherit'});}
module.exports={audit,build,storeFromHtml};
// Публикация запрещена до отдельной интеграции /5. Этот entry point используется только CI с явным выходом.
if(require.main===module){console.error('N3: Pages publication disabled pending independent acceptance');process.exitCode=1;}
