'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {build,audit}=require('../examples/cash/build-pages.cjs'),{syntheticFixture}=require('../examples/cash/synthetic-pages.cjs');
(async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'approved-'));try{const out=path.join(dir,'index.html');await build(out);const v=await audit(fs.readFileSync(out,'utf8'));assert.equal(v.sha256,require('../examples/cash/pages-approval.json').fixtureSha256);assert.equal(v.rows,720);assert.equal(v.records,1);assert.equal(syntheticFixture().entries.length,720);console.log('N3 APPROVED SYNTHETIC PASS',JSON.stringify(v));}finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
