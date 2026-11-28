'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {audit,build,assertProductionShell}=require('../examples/cash/build-pages.cjs');
const root=path.resolve(__dirname,'..');
(async()=>{
 const readme=fs.readFileSync(path.join(root,'README.md'),'utf8');
 assert.match(readme,/\[[^\]\n]+\]\(https:\/\/netkeep80\.github\.io\/html_dbms\/\)/,'visible Pages Markdown link is mandatory');
 assert.match(readme,/https:\/\/github\.com\/netkeep80\/html_dbms\/actions\/workflows\/quality\.yml/);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cash-delivery-'));
 try{
  const out=process.argv[2]?path.resolve(process.argv[2]):path.join(dir,'html_dbms_cash_demo_v5.html');
  if(!process.argv[2])await build(out);
  const html=fs.readFileSync(out,'utf8'),result=await audit(html);
  assert.equal(result.rows,720);assert.equal(result.documents,11);assert.equal(result.records,1);
  assert.throws(()=>assertProductionShell(html.replace('</title>',' altered</title>')),/exact current production HTML/);
  assert.throws(()=>assertProductionShell(html+'\n'),/exact current production HTML/);
  assert.throws(()=>assertProductionShell(html.replace('</body>','<script id="db-store" type="application/json">{}</script></body>')),/2 !== 1/);
  console.log('CASH DELIVERY #64 PASS',JSON.stringify(result));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
