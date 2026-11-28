'use strict';
// Новая поставка только из утверждённой синтетики. Исторические XLSX и HTML не читаются/не переписываются.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const db=require('../../src/core-node.cjs'),{syntheticFixture}=require('./synthetic-pages.cjs'),{createModel}=require('./import-model.cjs'),{entrySource}=require('./entry-source.cjs');
const project=path.resolve(__dirname,'../..'),historical=path.join(project,'dist/html_dbms_cash_demo.html');
const out=process.argv[3]?path.resolve(process.argv[3]):path.join(fs.mkdtempSync(path.join(os.tmpdir(),'hdbms-cash-')),'cash.html');
async function main(){
 if(out===historical||fs.existsSync(out))throw Error('Output must be new; historical snapshots cannot be overwritten');
 const approved=syntheticFixture();assert.equal(approved.sourceSha256,require('./pages-approval.json').fixtureSha256);
 if(process.argv[2])assert.deepEqual(db.parseJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(process.argv[2]))),approved,'only approved synthetic fixture');
 const {transactions,catalogs}=createModel(approved),S={entry:{type:'application/javascript',export:'main',source:entrySource()},transactions,...catalogs};
 const store=db.newStore(),g=await db.genesis(store,S,{publish:true});db.commit(store,g.stage);
 const check=db.adoptStore(db.snapshot(store));assert.equal((await db.openDatabase(check,g.head)).status,'complete');assert.deepEqual(db.readState(check,g.head),S);
 const html=fs.readFileSync(path.join(project,'dist/html_dbms.html'),'utf8').replace(/<script id="db-store" type="application\/json">[\s\S]*?<\/script>/,()=>'<script id="db-store" type="application/json">'+JSON.stringify(db.snapshot(store))+'</script>');
 fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,html,{flag:'wx'});console.log('CASH DEMO BUILD PASS:',out,'bytes',Buffer.byteLength(html),'rows',transactions.rows.length,'records',db.storeInfo(store).count);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
