'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {audit,build,assertProductionShell}=require('../examples/cash/build-pages.cjs');
const root=path.resolve(__dirname,'..');
(async()=>{
 const readme=fs.readFileSync(path.join(root,'README.md'),'utf8');
 assert.match(readme,/\[[^\]\n]+\]\(https:\/\/netkeep80\.github\.io\/html_dbms\/\)/,'visible Pages Markdown link is mandatory');
 assert.match(readme,/https:\/\/github\.com\/netkeep80\/html_dbms\/actions\/workflows\/quality\.yml/);
 assert.match(readme,/\]\(https:\/\/netkeep80\.github\.io\/html_dbms\/html_dbms\.html\)/,'visible empty Pages link is mandatory');
 assert.match(readme,/\]\(https:\/\/github\.com\/netkeep80\/html_dbms\/releases\/latest\)/,'visible Releases link is mandatory');
 assert.match(fs.readFileSync(path.join(root,'RELEASE_VERSION'),'utf8'),/^v[0-9]+\.[0-9]+\.[0-9]+\n$/);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cash-delivery-'));
 try{
  const out=process.argv[2]?path.resolve(process.argv[2]):path.join(dir,'html_dbms_cash_demo_v5.html');
  if(!process.argv[2])await build(out);
  const html=fs.readFileSync(out,'utf8'),result=await audit(html);
  assert.equal(result.rows,720);assert.equal(result.documents,11);assert.equal(result.records,1);
  assert.throws(()=>assertProductionShell(html.replace('</title>',' altered</title>')),/exact current production HTML/);
  assert.throws(()=>assertProductionShell(html+'\n'),/exact current production HTML/);
  assert.throws(()=>assertProductionShell(html.replace('</body>','<script id="db-store" type="application/json">{}</script></body>')),/2 !== 1/);
  // R2-02i: isolate adapter/bootstrap and delivery boundary failures.
  const cp=require('node:child_process');
  const child=cp.spawnSync(process.execPath,['-e',`const a=require('node:assert/strict');delete globalThis.crypto;a.equal(globalThis.crypto,undefined);const db=require('./src/core-node.cjs');a.equal(globalThis.crypto,require('node:crypto').webcrypto);a.equal(db.VERSION,'HTML_DBMS/5');(async()=>a.equal(Buffer.from(await crypto.subtle.digest('SHA-256',new Uint8Array())).toString('hex'),'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'))().catch(e=>{console.error(e);process.exitCode=1;});`],{cwd:root,encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);assert.equal(child.stderr,'');
  const cli=path.join(root,'examples/cash/build-pages.cjs');
  const omitted=cp.spawnSync(process.execPath,[cli],{cwd:root,encoding:'utf8'});
  assert.equal(omitted.status,1);assert.match(omitted.stderr,/Explicit new output required/);
  const blocked=path.join(dir,'blocked-output');fs.mkdirSync(blocked);fs.writeFileSync(path.join(blocked,'sentinel'),'unchanged');
  const failed=cp.spawnSync(process.execPath,[cli,blocked],{cwd:root,encoding:'utf8'});
  assert.equal(failed.status,1);assert.match(failed.stderr,/Output must be new; historical snapshots cannot be overwritten/);assert.doesNotMatch(failed.stdout,/SYNTHETIC DATA AUDIT PASS/);
  assert.deepEqual(fs.readdirSync(blocked),['sentinel']);assert.equal(fs.readFileSync(path.join(blocked,'sentinel'),'utf8'),'unchanged');
  const {entrySource}=require('../examples/cash/entry-source.cjs'),original=entrySource(),read=fs.readFileSync,coreSources=['src/core.js','src/core-coverage-original.txt'].map(p=>path.join(root,p));
  for(const bad of ['function encode64(', 'function classify(', 'function classify(\nfunction encode64(']){
   let reads=0;fs.readFileSync=function(file,...args){if(coreSources.includes(file)){reads++;return bad;}return read.call(this,file,...args);};
   try{assert.throws(()=>entrySource(),/Strict JSON source boundary changed/);assert.equal(reads,1);}finally{fs.readFileSync=read;}
  }
  assert.equal(entrySource(),original);
  const {syntheticFixture}=require('../examples/cash/synthetic-pages.cjs'),{createModel}=require('../examples/cash/import-model.cjs');
  const fixture=syntheticFixture(),before=createModel(fixture);fixture.dictionaries['Типы Сущностей'].push(['R2_02i_UNUSED_TYPE']);
  const after=createModel(fixture),types=after.catalogs.entityTypes,added=types.order.at(-1);
  assert.equal(types.entries[added].name,'R2_02i_UNUSED_TYPE');assert.equal(Object.hasOwn(types.entries[added],'documentAlias'),false);
  assert.deepEqual(after.transactions,before.transactions);
  assert.deepEqual(fs.readFileSync(out,'utf8'),html);
  console.log('R2-02i ADAPTER, DELIVERY CLI, STRICT SOURCE SEAM AND UNUSED TYPE PASS');
  console.log('CASH DELIVERY #64 PASS',JSON.stringify(result));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
