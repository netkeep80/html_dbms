'use strict';
// Независимый witness самого gate: реальные Istanbul maps, отдельная Git-история.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),vm=require('node:vm'),crypto=require('node:crypto');
const {createInstrumenter}=require('istanbul-lib-instrument');
const tool=path.resolve(__dirname,'coverage-structural.cjs'),root=fs.mkdtempSync(path.join(os.tmpdir(),'coverage-gate-')),files=['src/core.js','src/browser-core.js','src/app.js','src/sandbox.js'];
const outsideFiles=['src/core-node.cjs','examples/cash/build-demo.cjs','examples/cash/build-pages.cjs','examples/cash/cash-entry.js','examples/cash/entry-source.cjs','examples/cash/import-model.cjs','examples/cash/synthetic-pages.cjs'];
const git=(...args)=>cp.execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const source='function f(a,b){let x=0;\nif(a)x++;\nif(b)x+=2;\nreturn x;}\nfor(const args of cases)f(...args);\n';
function commit(msg){git('add','.');git('commit','-m',msg);return git('rev-parse','HEAD');}
function maps(dir,ref,cases,{missing=false,wrongHash=false,missingEditor=false,missingEditorMap=false,measured=[...files,'src/json-editor.js'],missingSample=null}={}){
 fs.mkdirSync(dir,{recursive:true});const meta={ref,files:{}},samples={};
 for(const file of measured){
  if(file==='src/json-editor.js'&&(missingEditorMap||cp.spawnSync('git',['cat-file','-e',ref+':'+file],{cwd:root,stdio:'ignore'}).status!==0))continue;
  const s=git('show',ref+':'+file)+'\n',i=createInstrumenter({coverageGlobalScope:'globalThis',coverageGlobalScopeFunc:false});
  const code=i.instrumentSync(s,file),box={cases};vm.runInNewContext(code,box);
  const sample=JSON.parse(JSON.stringify(box.__coverage__[file])),coverage=JSON.parse(JSON.stringify(i.lastFileCoverage()));coverage.hash=sample.hash;
  meta.files[file]={sha256:wrongHash&&file===files[0]?'0'.repeat(64):sha(s),coverage,lines:s.split('\n').length};
  if((!missing||file!==files[0])&&(!missingEditor||file!=='src/json-editor.js')&&file!==missingSample)samples[file]=sample;
 }
 fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify(meta));fs.writeFileSync(path.join(dir,'node-1.json'),JSON.stringify(samples));
}
let caseId=0;
function run(base,head,oldCases,newCases,options={}){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'coverage-maps-'));
 try{
  const measured=options.full?[...files,'src/json-editor.js',...outsideFiles]:undefined;
  maps(path.join(d,'base'),base,oldCases,measured?{measured}:{});
  maps(path.join(d,'head'),head,newCases,{...options,...(measured?{measured}:{} )});
  const output=path.join(d,'report.json'),args=[options.tool||tool,options.full?'report-all':'report',path.join(d,'base'),path.join(d,'head'),output];
  if(options.outside){
   maps(path.join(d,'outside-base'),base,oldCases,{measured:outsideFiles});
   maps(path.join(d,'outside'),head,newCases,{measured:outsideFiles,missingSample:options.missingOutside});
   args.push(path.join(d,'outside-base'),path.join(d,'outside'));
  }
  const r=cp.spawnSync(process.execPath,args,{cwd:root,encoding:'utf8'});
  assert.equal(r.status,options.pass?0:1,'case '+(++caseId)+'\n'+r.stdout+'\n'+r.stderr);
  if(options.wrongHash||options.missingEditorMap||options.inventoryFailure){assert.match(r.stderr,/AssertionError/);return;}
  const report=JSON.parse(fs.readFileSync(output,'utf8'));assert.equal(report.pass,!!options.pass);return report;
 }finally{fs.rmSync(d,{recursive:true,force:true});}
}
try{
 git('init','-q');git('config','user.email','coverage@example.invalid');git('config','user.name','Coverage witness');
 fs.mkdirSync(path.join(root,'src'));for(const f of files)fs.writeFileSync(path.join(root,f),source);
 const base=commit('base');
 // Lost implicit else even though a different branch acquires coverage.
 // Both aggregate branch totals are equal: identity, not ratios, must fail.
 let r=run(base,base,[[false,true],[true,true]],[[true,false],[true,true]]);
 assert.equal(r.modules[files[0]].metrics.branches.base.covered,r.modules[files[0]].metrics.branches.head.covered);
 assert.ok(r.modules[files[0]].regressions.some(x=>x.kind==='branches'&&x.old.label==='if:1:implicit'&&x.reason==='not hit'));
 r=run(base,base,[[true,true],[false,false]],[[false,false]]);
 assert.ok(r.modules[files[0]].regressions.some(x=>x.kind==='branches'&&x.old.label==='if:0'));
 // Shift all existing coordinates by a comment line; no false loss.
 for(const f of files)fs.writeFileSync(path.join(root,f),'// added\n'+source);
 const moved=commit('shift');run(base,moved,[[true,true],[false,false]],[[true,true],[false,false]],{pass:true});
 r=run(base,moved,[[false,true],[true,true]],[[true,false],[true,true]]);
 assert.ok(r.modules[files[0]].regressions.some(x=>x.kind==='branches'&&x.old.label==='if:1:implicit'&&x.expected.group.start.line===x.old.group.start.line+1));
 r=run(base,moved,[[true,true],[false,false]],[[true,true],[false,false]],{missing:true});
 assert.ok(r.modules[files[0]].regressions.some(x=>x.reason==='production module not observed in coverage run'));
 run(base,moved,[[true,true],[false,false]],[[true,true],[false,false]],{wrongHash:true});
 // A04.1: reproduce the actual old gate on identical deletion-only refs/maps.
 // The parent spans the deleted line, but no HEAD line is added. Another
 // implicit else compensates the lost coverage, so ratios alone cannot detect it.
 const oldTool=path.join(__dirname,'.coverage-a04-old-'+process.pid+'.cjs');
 fs.writeFileSync(oldTool,cp.execFileSync('git',['show','16a92660ab72e5a1d6e9028327de02da5bb9aa3e:tests/coverage-structural.cjs']));
 try{
  const casesA=[[false,true],[true,true]],casesB=[[true,false],[true,true]],all=[[false,false],[true,true]];
  const multiline='function f(a,b){let x=0;\nif(a){\n// delete inside\nx++;\n}\nif(b)x+=2;\nreturn x;}\nfor(const args of cases)f(...args);\n';
  const writeAll=s=>{for(const file of files)fs.writeFileSync(path.join(root,file),s);return commit('fixture');};
  const before=writeAll(multiline),after=writeAll(multiline.replace('// delete inside\n',''));
  let old=run(before,after,casesA,casesB,{pass:true,tool:oldTool});
  assert.equal(old.modules[files[0]].metrics.branches.base.covered,old.modules[files[0]].metrics.branches.head.covered);
  assert.equal(old.modules[files[0]].metrics.branches.changed.total,0);
  console.log('N49-A04 OLD GATE FALSE PASS',before,after,JSON.stringify(old.modules[files[0]].metrics.branches));
  r=run(before,after,casesA,casesB);
  assert.ok(r.modules[files[0]].uncoveredChanged.some(x=>x.kind==='branches'&&x.label==='if:1:implicit'));
  console.log('N49-A04 FIXED GATE FAIL',before,after,JSON.stringify(r.modules[files[0]].uncoveredChanged));
  const complete=run(before,after,all,all,{pass:true});
  for(const mod of Object.values(complete.modules))for(const metric of Object.values(mod.metrics)){
   assert.equal(metric.head.total,metric.changed.total+metric.unchanged.total);
  }
  // Beginning, middle, end of parent range; nested branch; full element deletion.
  // Delete statements/comments only, never insert a line.
  for(const [name,src,cut] of [
   ['begin','function f(a,b){\nlet x=0;\nif(a){\nx++;\n}\nif(b)x+=2;\nreturn x;}\nfor(const args of cases)f(...args);\n','let x=0;\n'],
   ['middle',multiline,'// delete inside\n'],
   ['end',multiline.replace('x++;\n}','x++;\n// end\n}'),'// end\n'],
   ['nested',multiline.replace('x++;','if(b){\n// nested\nx++;\n}'),'// nested\n'],
   ['whole',multiline,'if(b)x+=2;\n']
  ]){
   // The first fixture needs a retained declaration after deletion.
   const actual=name==='begin'?src.replace('let x=0;\n','// begin\nlet x=0;\n'):src;
   const remove=name==='begin'?'// begin\n':cut;
   const b1=writeAll(actual),b2=writeAll(actual.replace(remove,''));
   const full=[[false,false],[false,true],[true,false],[true,true]];
   const rr=run(b1,b2,full,full,{pass:true});
   for(const mod of Object.values(rr.modules))for(const metric of Object.values(mod.metrics))assert.equal(metric.head.total,metric.changed.total+metric.unchanged.total);
   assert.ok(Object.values(rr.modules).every(m=>m.metrics.functions.changed.total>0),name+' enclosing function changed');
  }
  // Restore the original shifted fixture used for the new-module check below.
  for(const file of files)fs.writeFileSync(path.join(root,file),'// added\n'+source);
  commit('restore shifted fixture');
 }finally{fs.rmSync(oldTool,{force:true});}
 const oldEditor=git('rev-parse','HEAD');
 fs.writeFileSync(path.join(root,'src/json-editor.js'),source);
 const addedEditor=commit('new measured editor'),all=[[true,true],[false,false]];
 r=run(oldEditor,addedEditor,all,all,{pass:true});
 assert.equal(r.modules['src/json-editor.js'].samples.base,null);
 for(const m of Object.values(r.modules['src/json-editor.js'].metrics)){assert.equal(m.base.total,0);assert.equal(m.head.total,m.changed.total);assert.equal(m.changed.covered,m.changed.total);}
 r=run(oldEditor,addedEditor,all,[[true,true]]);
 assert.ok(r.modules['src/json-editor.js'].uncoveredChanged.some(x=>x.kind==='branches'));
 r=run(oldEditor,addedEditor,all,all,{missingEditor:true});
 assert.ok(r.modules['src/json-editor.js'].regressions.some(x=>x.reason==='production module not observed in coverage run'));
 run(oldEditor,addedEditor,all,all,{missingEditorMap:true});
 fs.rmSync(path.join(root,'src/json-editor.js'));commit('restore fixture without editor');
 console.log('N60 NEW MODULE COVERAGE GATE SELFTEST PASS');
 // A changed builder without its separate report must fail closed even
 // when every measured JS element is covered.
 const builderBase=git('rev-parse','HEAD');
 fs.writeFileSync(path.join(root,'build.py'),'print(1)\n');
 const builderHead=commit('changed builder without report');
 r=run(builderBase,builderHead,all,all);
 assert.deepEqual(r.unmeasuredChanged,['build.py']);
 assert.ok(Object.values(r.modules).every(m=>!m.uncoveredChanged.length&&!m.regressions.length));
 console.log('N60 MISSING BUILDER REPORT GATE SELFTEST PASS');
 fs.unlinkSync(path.join(root,'build.py'));commit('restore fixture without builder');
 fs.writeFileSync(path.join(root,'src/new.js'),'function uncovered(){return 1;}\n');
 const added=commit('new production');r=run(base,added,[[true,true],[false,false]],[[true,true],[false,false]]);
 assert.deepEqual(r.unmeasuredChanged,['src/new.js']);
 // Changed outside source requires both maps and the SAME original-element gate.
 fs.unlinkSync(path.join(root,'src/new.js'));
 for(const f of outsideFiles){fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),source);}
 const outsideBase=commit('outside inventory');
 const cash='examples/cash/cash-entry.js';fs.writeFileSync(path.join(root,cash),source.replace('if(a)x++;','if(a)x+=3;'));
 const outsideHead=commit('changed cash source');
 r=run(outsideBase,outsideHead,all,all);assert.deepEqual(r.unmeasuredChanged,[cash]);
 r=run(outsideBase,outsideHead,all,all,{outside:true,pass:true});assert.equal(r.modules[cash].metrics.branches.changed.covered,r.modules[cash].metrics.branches.changed.total);assert.ok(r.modules[cash].metrics.branches.changed.total>0);
 r=run(outsideBase,outsideHead,all,[[true,true]],{outside:true});assert.ok(r.modules[cash].uncoveredChanged.some(x=>x.kind==='branches'));
 r=run(outsideBase,outsideHead,all,all,{outside:true,missingOutside:cash});assert.ok(r.modules[cash].regressions.some(x=>x.reason==='production module not observed in coverage run'));
 console.log('R2-02k OUTSIDE CHANGED SOURCE GATE SELFTEST PASS');
 // Full production gate may not quietly omit even unchanged builder or maps.
 fs.writeFileSync(path.join(root,'src/json-editor.js'),source);
 fs.writeFileSync(path.join(root,'build.py'),'print(1)\n');
 const fullRef=commit('full fixture inventory');
 r=run(fullRef,fullRef,all,all,{full:true});
 assert.equal(r.pass,false);assert.ok(Object.values(r.modules).every(m=>!m.uncoveredChanged.length&&!m.regressions.length));
 run(fullRef,fullRef,all,all,{full:true,missingEditorMap:true,inventoryFailure:true});
 console.log('O1 FULL INVENTORY AND UNCHANGED BUILDER REFUSAL PASS');
 console.log('N49-A02 COVERAGE GATE SELFTEST PASS: unchanged branch loss, compensation, implicit else, shifted coordinates, missing samples, source hash, new module');
}finally{fs.rmSync(root,{recursive:true,force:true});}
