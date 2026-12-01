'use strict';
// Test-only Istanbul: original source locations, no counters in shipped dist.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
if(require.main!==module){
 const dir=process.env.HDBMS_COVERAGE_NODE;
 if(dir){process.on('exit',()=>{if(globalThis.__coverage__)fs.writeFileSync(path.join(dir,'node-'+process.pid+'.json'),JSON.stringify(globalThis.__coverage__));});return;}
}
const {createInstrumenter}=require('istanbul-lib-instrument'),{createFileCoverage}=require('istanbul-lib-coverage');
const required=['src/core.js','src/browser-core.js','src/app.js','src/sandbox.js'];
const files=[...required,'src/json-editor.js'];
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
function instrument(root,output,ref){
 const meta={ref,files:{}};
 // The cash entry generator extracts the strict parser source by text.
 // Preserve the original parser slice; the cash entry module itself is
 // instrumented in the same pass as the trusted core.
 const originalCore=fs.readFileSync(path.join(root,'src/core.js'),'utf8');
 fs.writeFileSync(path.join(root,'src/core-coverage-original.txt'),originalCore);
 for(const file of [...files,...outsideFiles]){
  const p=path.join(root,file),original=fs.readFileSync(p,'utf8');
  assert.equal(sha(original),sha(cp.execFileSync('git',['show',ref+':'+file])),'exact original source '+file);
  let input=original,prefix='',suffix='';
  if(file==='src/core.js'){
   const m=/^export \{[A-Za-z0-9_,]+\};\n?$/.exec(original.slice(original.lastIndexOf('\nexport ')+1));
   assert.ok(m&&original.endsWith(m[0]),'core ESM seam');
   suffix='\n'+m[0];input=original.slice(0,-m[0].length);
  }else if(file==='src/browser-core.js'){
   const m=/^import \{[A-Za-z0-9_,]+\} from '\.\/core\.js';\n/m.exec(original);
   assert.ok(m,'browser seam');prefix=m[0];input=original.slice(0,m.index)+m[0].replace(/[^\n]/g,' ')+original.slice(m.index+m[0].length);
  }
  const tool=createInstrumenter({esModules:true,compact:false,preserveComments:true,coverageGlobalScope:'globalThis',coverageGlobalScopeFunc:false});
  let code=tool.instrumentSync(input,file);
  if(file==='src/app.js'){
   const re=/(['"])\/\* SANDBOX_DOCUMENT \*\/\1/g;assert.equal([...code.matchAll(re)].length,1,'sandbox seam');
   code=code.replace(re,"'/* SANDBOX_DOCUMENT */'");
   if(fs.existsSync(path.join(root,'src/json-editor.js')))assert.equal(code.split('/* JSON_EDITOR */').length,2,'editor source seam');
  }
  // Istanbul adds the runtime hash when initializing coverageData, not
  // to lastFileCoverage(). Bind the report to that exact generated hash.
  const hash=/\b(?:var|let|const)\s+hash\s*=\s*['"]([a-f0-9]{40})['"]\s*;/.exec(code);
  assert.ok(hash,'Missing Istanbul runtime hash '+file);
  const coverage=tool.lastFileCoverage();coverage.hash=hash[1];
  meta.files[file]={sha256:sha(original),coverage,lines:original.split('\n').length};
  if(file==='examples/cash/entry-source.cjs'){
   // The map and runtime hash above describe the original generator, not
   // the test-only path redirection to the uninstrumented parser source.
   const seam=/(['"])\.\.\/\.\.\/src\/core\.js\1/g;
   assert.equal([...code.matchAll(seam)].length,1,'cash strict-parser generated seam');
   code=code.replace(seam,"'../../src/core-coverage-original.txt'");
  }
  fs.writeFileSync(p,prefix+code+suffix);
 }
 fs.writeFileSync(output,JSON.stringify(meta,null,2));
}
// R2-02h: supplemental original-source observations; the existing changed-code gate is unchanged.
const outsideFiles=['src/core-node.cjs','examples/cash/build-demo.cjs','examples/cash/build-pages.cjs','examples/cash/cash-entry.js','examples/cash/entry-source.cjs','examples/cash/import-model.cjs','examples/cash/synthetic-pages.cjs'];
function reportOutside(dir,output){
 const data=load(dir),result={head:data.ref,method:'Supplemental original-source Istanbul samples; not full coverage gate',modules:{}};
 assert.deepEqual(Object.keys(data.files).sort(),[...files,...outsideFiles].sort());
 for(const file of outsideFiles){
  const m=data.files[file];assert.equal(m.sha256,sha(cp.execFileSync('git',['show',data.ref+':'+file])));assert.ok(data.observed[file],file+' not observed');
  const byKind=elements(m.coverage),metrics={},gaps=[];
  for(const [kind,rows] of Object.entries(byKind)){metrics[kind]=count(rows);gaps.push(...rows.filter(x=>!x.hit).map(x=>({kind,...x})));}
  result.modules[file]={sha256:m.sha256,hash:m.coverage.hash,samples:data.observed[file],metrics,gaps};
  console.log('SUPPLEMENTAL COVERAGE',file,JSON.stringify(metrics),'gaps',gaps.length);
 }
 fs.writeFileSync(output,JSON.stringify(result,null,2));
}
function load(dir){
 const meta=JSON.parse(fs.readFileSync(path.join(dir,'meta.json'),'utf8')),observed={};
 for(const name of Object.keys(meta.files))observed[name]=0;
 for(const file of fs.readdirSync(dir).filter(n=>/^(node-|browser-).*\.json$/.test(n))){
  const sample=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
  for(const [name,data] of Object.entries(sample)){
   assert.ok(meta.files[name],'unexpected coverage source '+name);
   const target=meta.files[name].coverage;assert.equal(data.hash,target.hash,'instrumentation hash mismatch');
   observed[name]++;
   for(const type of ['s','f','b']){
    assert.deepEqual(Object.keys(data[type]).sort(),Object.keys(target[type]).sort(),name+' '+type+' IDs');
    for(const k of Object.keys(target[type])){
     if(type==='b'){assert.equal(data.b[k].length,target.b[k].length);target.b[k]=target.b[k].map((v,i)=>Math.max(v,data.b[k][i]));}
     else target[type][k]=Math.max(target[type][k],data[type][k]);
    }
   }
  }
 }
 meta.observed=observed;return meta;
}
function hunks(base,head,file,oldLines,newLines){
 const diff=cp.execFileSync('git',['diff','--unified=0',base,head,'--',file],{encoding:'utf8'}),changed=new Set(),mapping=new Map();let o=1,n=1;
 for(const m of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)){
  const oc=m[2]===undefined?1:Number(m[2]),nc=m[4]===undefined?1:Number(m[4]),os=Number(m[1])+Number(oc===0),ns=Number(m[3])+Number(nc===0);
  while(o<os&&n<ns){mapping.set(o++,n++);}assert.equal(o,os);assert.equal(n,ns);
  for(let i=0;i<nc;i++)changed.add(n+i);
  o+=oc;n+=nc;
 }
 while(o<=oldLines&&n<=newLines)mapping.set(o++,n++);
 return {changed,mapping};
}
const validLoc=loc=>Number.isInteger(loc?.start?.line)&&Number.isInteger(loc?.end?.line)&&Number.isInteger(loc?.start?.column)&&Number.isInteger(loc?.end?.column);
function elements(data){
 const result={statements:[],lines:[],functions:[],branches:[]};
 const add=(kind,id,loc,count,group=loc,label='')=>result[kind].push({id,loc,group,label,hit:count>0});
 for(const [k,v] of Object.entries(data.statementMap))add('statements',k,v,data.s[k]);
 for(const [k,v] of Object.entries(data.fnMap))add('functions',k,v.loc,data.f[k],v.loc,/^\(anonymous_\d+\)$/.test(v.name)?'anonymous':v.name);
 // Неявный else не имеет собственных координат, но имеет родителя и ordinal.
 for(const [k,v] of Object.entries(data.branchMap)){
  assert.ok(validLoc(v.loc),'missing branch parent '+k);
  assert.equal(v.locations.length,data.b[k].length,'branch arity');
  for(let i=0;i<v.locations.length;i++){
   const loc=v.locations[i],implicit=!validLoc(loc);
   if(implicit)assert.ok(loc&&Object.keys(loc.start||{}).length===0&&Object.keys(loc.end||{}).length===0,'invalid branch coordinates');
   add('branches',k+':'+i,implicit?v.loc:loc,data.b[k][i],v.loc,v.type+':'+i+(implicit?':implicit':''));
  }
 }
 for(const [k,v] of Object.entries(createFileCoverage(data).getLineCoverage())){const loc={start:{line:Number(k),column:0},end:{line:Number(k),column:0}};add('lines',k,loc,v);}
 return result;
}
const count=arr=>({covered:arr.filter(x=>x.hit).length,total:arr.length});
const intersects=(loc,set)=>{for(let line=loc.start.line;line<=loc.end.line;line++)if(set.has(line))return true;return false;};
function translate(loc,map){
 const a=map.get(loc.start.line),b=map.get(loc.end.line);if(!a||!b||b-a!==loc.end.line-loc.start.line)return null;
 for(let i=loc.start.line;i<=loc.end.line;i++)if(map.get(i)!==a+i-loc.start.line)return null;
 return {start:{...loc.start,line:a},end:{...loc.end,line:b}};
}
const sig=(loc,group,label)=>JSON.stringify([loc,group,label]);
function elementKey(kind,x,loc=x.loc,group=x.group){return kind==='branches'?JSON.stringify([group,x.label]):sig(loc,group,x.label);}
function report(baseDir,headDir,output,outsideBaseDir,outsideHeadDir,full=false){
 const base=load(baseDir),head=load(headDir),scope=[...files];
 if(full){
  assert.ok(!outsideBaseDir&&!outsideHeadDir,'unified gate requires one sample inventory per tree');
  scope.push(...outsideFiles);
  for(const data of [base,head])assert.deepEqual(Object.keys(data.files).sort(),scope.slice().sort(),'complete unified inventory');
 }
 assert.equal(!!outsideBaseDir,!!outsideHeadDir,'both outside BASE/HEAD samples are required');
 if(outsideBaseDir){
  for(const [target,dir] of [[base,outsideBaseDir],[head,outsideHeadDir]]){
   const supplemental=load(dir);assert.equal(supplemental.ref,target.ref,'outside exact ref');
   assert.deepEqual(Object.keys(supplemental.files).sort(),outsideFiles.slice().sort(),'outside exact inventory');
   for(const file of outsideFiles){assert.ok(!target.files[file],'duplicate coverage module '+file);target.files[file]=supplemental.files[file];target.observed[file]=supplemental.observed[file];}
  }
  scope.push(...outsideFiles);
 }
 const result={base:base.ref,head:head.ref,method:'Istanbul instrumented test-only original JS locations; exact production artifacts verified separately',scope,modules:{},pass:true};
 // Refuse silently omitted new or modified production JS modules. Broader
 // inventory must be explicitly measured on both exact trees.
 const changedFiles=cp.execFileSync('git',['diff','--name-only',base.ref,head.ref],{encoding:'utf8'}).trim().split('\n');
 // The Python builder has its own original-source maps and mandatory gate.
 const builderPath=path.join(path.dirname(output),'builder-report.json');
 const builderChanged=changedFiles.includes('build.py');
 let builderVerified=false;
 if(fs.existsSync(builderPath)){
  const b=JSON.parse(fs.readFileSync(builderPath,'utf8'));
  assert.equal(b.base,base.ref);assert.equal(b.head,head.ref);
  assert.equal(b.baselineSha256,sha(cp.execFileSync('git',['show',base.ref+':build.py'])));
  assert.equal(b.headSha256,sha(cp.execFileSync('git',['show',head.ref+':build.py'])));
  assert.equal(b.pass,b.uncoveredChanged.length===0&&b.regressions.length===0);
  for(const kind of ['statements','lines','functions','branches']){
   const m=b.metrics[kind];assert.equal(m.head.total,m.changed.total+m.unchanged.total);
   if(m.changed.covered!==m.changed.total)assert.equal(b.pass,false);
  }
  result.scope=[...result.scope,'build.py'];result.modules['build.py']=b;
  builderVerified=true;if(!b.pass)result.pass=false;
 }
 if((builderChanged||full)&&!builderVerified)result.pass=false;
 const outside=changedFiles.filter(f=>/^src\/.*\.(?:js|cjs|mjs)$|^examples\/cash\/.*\.(?:js|cjs|mjs)$|^build\.py$/.test(f)&&!scope.includes(f)&&!(f==='build.py'&&builderVerified));
 if(outside.length){result.unmeasuredChanged=outside;result.pass=false;console.error('COVERAGE SCOPE MUST BE EXTENDED',outside);}
 const exists=(ref,file)=>cp.spawnSync('git',['cat-file','-e',ref+':'+file],{stdio:'ignore'}).status===0;
 for(const file of scope){
  const presentBase=exists(base.ref,file),presentHead=exists(head.ref,file),old=base.files[file],now=head.files[file];
  assert.equal(!!old,presentBase,'missing/extra BASE map '+file);assert.equal(!!now,presentHead,'missing/extra HEAD map '+file);
  if(required.includes(file))assert.ok(presentBase&&presentHead,'required production module '+file);
  if(!presentBase&&!presentHead)continue;
  // Removing an inventory module needs explicit independent review, not an
  // implicit exclusion. A genuinely new module has no BASE elements/samples.
  assert.ok(presentHead,'removed measured production module '+file);
  const a=old?elements(old.coverage):{statements:[],lines:[],functions:[],branches:[]},b=elements(now.coverage);
  const {changed,mapping}=hunks(base.ref,head.ref,file,old?old.lines:0,now.lines);
  for(const m of [base,head])if(m.files[file])assert.equal(m.files[file].sha256,sha(cp.execFileSync('git',['show',m.ref+':'+file])));
  const item={baselineSha256:old?old.sha256:null,headSha256:now.sha256,samples:{base:old?base.observed[file]:null,head:head.observed[file]},metrics:{},uncoveredChanged:[],regressions:[]};
  const inverse=new Map([...mapping].map(([o,n])=>[n,o]));
  for(const kind of Object.keys(a)){
   const prior=new Map();
   for(const x of a[kind]){
    const key=elementKey(kind,x),group=prior.get(key)||[];group.push(x);prior.set(key,group);
   }
   const selected=[],unchanged=[],headIdentities=new Map();
   for(const x of b[kind]){const key=elementKey(kind,x);headIdentities.set(key,(headIdentities.get(key)||0)+1);}
   for(const x of b[kind]){
    const loc=translate(x.loc,inverse),group=translate(x.group,inverse);
    // A HEAD element is unchanged only if its entire location AND parent
    // map contiguously to BASE and the original structural identity exists.
    const candidates=loc&&group?prior.get(elementKey(kind,x,loc,group)):undefined;
    const old=candidates?.length===1&&sig(candidates[0].loc,candidates[0].group,candidates[0].label)===sig(loc,group,x.label)?candidates[0]:undefined;
    if(old&&headIdentities.get(elementKey(kind,x))===1&&!intersects(x.group,changed)&&!intersects(x.loc,changed))unchanged.push({x,old});
    else selected.push(x);
   }
   assert.equal(selected.length+unchanged.length,b[kind].length,'complete HEAD partition');

   const oldCount=count(a[kind]),newCount=count(b[kind]),changedCount=count(selected);
   item.metrics[kind]={base:oldCount,head:newCount,changed:changedCount,unchanged:count(unchanged.map(v=>v.x))};
   for(const {x,old} of unchanged)if(old.hit&&!x.hit)item.regressions.push({kind,old,expected:{loc:x.loc,group:x.group},reason:'not hit'});
   for(const x of selected.filter(x=>!x.hit))item.uncoveredChanged.push({kind,...x});
   const index=new Map();for(const x of b[kind]){const key=elementKey(kind,x);if(kind==='branches')assert.ok(!index.has(key),'ambiguous branch identity '+key);index.set(key,x);}
   for(const x of a[kind].filter(x=>x.hit)){
    const loc=translate(x.loc,mapping),group=translate(x.group,mapping);if(!group||kind!=='branches'&&!loc)continue;
    const match=index.get(elementKey(kind,x,loc,group));
    if(!match)item.regressions.push({kind,old:x,expected:{loc,group},reason:'no matching unchanged element'});
   }
   if(newCount.covered*oldCount.total<oldCount.covered*newCount.total)item.regressions.push({kind,reason:'module coverage ratio decreased',base:oldCount,head:newCount});
  }
  if((old&&!item.samples.base)||!item.samples.head)item.regressions.push({reason:'production module not observed in coverage run'});
  result.modules[file]=item;if(item.uncoveredChanged.length||item.regressions.length)result.pass=false;
  console.log('STRUCTURAL COVERAGE',file,JSON.stringify(item.metrics),'uncoveredChanged',item.uncoveredChanged.length,'regressions',item.regressions.length);
 }
 fs.writeFileSync(output,JSON.stringify(result,null,2));
 console.log('STRUCTURAL CHANGED CODE GATE',result.pass?'PASS':'FAIL');
 if(!result.pass)process.exitCode=1;
}
// One-time O1 A/B check on exact same refs. Never union old hits into B.
function compareAB(aDir,bDir,output){
 const result={trees:{},pass:true};
 for(const label of ['base','head']){
  const a=load(path.join(aDir,label)),extra=load(path.join(aDir,label==='base'?'outside-base':'outside')),b=load(path.join(bDir,label));
  assert.equal(a.ref,extra.ref);assert.equal(a.ref,b.ref);
  assert.deepEqual(Object.keys(extra.files).sort(),outsideFiles.slice().sort());
  for(const file of outsideFiles){assert.ok(!a.files[file]);a.files[file]=extra.files[file];a.observed[file]=extra.observed[file];}
  assert.deepEqual(Object.keys(a.files).sort(),[...files,...outsideFiles].sort());
  assert.deepEqual(Object.keys(b.files).sort(),Object.keys(a.files).sort());
  const differences={lost:[],added:[]};
  for(const [file,x] of Object.entries(a.files)){
   const y=b.files[file];assert.equal(x.sha256,y.sha256);assert.equal(x.lines,y.lines);
   assert.equal(x.sha256,sha(cp.execFileSync('git',['show',a.ref+':'+file])));
   for(const k of ['hash','statementMap','fnMap','branchMap'])assert.deepEqual(x.coverage[k],y.coverage[k],file+' '+k);
   assert.ok(a.observed[file]&&b.observed[file],file+' missing samples');
   const old=elements(x.coverage),now=elements(y.coverage);
   for(const kind of Object.keys(old)){
    assert.equal(old[kind].length,now[kind].length);
    for(let i=0;i<old[kind].length;i++){
     const {hit:before,...identity}=old[kind][i],{hit:after,...actual}=now[kind][i];
     assert.deepEqual(identity,actual);
     if(before!==after)differences[before?'lost':'added'].push({file,kind,id:identity.id});
    }
   }
  }
  for(const file of ['builder-map.json','builder-coverage.json']){
   const read=d=>JSON.parse(fs.readFileSync(path.join(d,label,file),'utf8'));
   const x=read(aDir),y=read(bDir);
   if(file==='builder-map.json')assert.deepEqual(x,y);
   else {
    assert.equal(Object.keys(x.files).length,1);assert.equal(Object.keys(y.files).length,1);
    assert.deepEqual(Object.values(x.files),Object.values(y.files),'raw builder lines/arcs');
   }
  }
  result.trees[label]={ref:a.ref,...differences};
  if(differences.lost.length)result.pass=false;
 }
 const a=JSON.parse(fs.readFileSync(path.join(aDir,'report.json'),'utf8')),b=JSON.parse(fs.readFileSync(path.join(bDir,'report.json'),'utf8'));
 assert.equal(a.base,b.base);assert.equal(a.head,b.head);assert.ok(a.pass&&b.pass);
 assert.deepEqual(a.scope,b.scope);
 for(const file of a.scope)for(const kind of Object.keys(a.modules[file].metrics)){
  const x=a.modules[file].metrics[kind],y=b.modules[file].metrics[kind];
  assert.equal(x.changed.total,y.changed.total);assert.equal(x.changed.covered,y.changed.covered);
 }
 fs.writeFileSync(output,JSON.stringify(result,null,2));
 console.log('O1 EXACT A/B HIT IDENTITY',JSON.stringify(result));
 if(!result.pass)process.exitCode=1;
}
if(require.main===module){const [mode,...args]=process.argv.slice(2);
 if(mode==='instrument')instrument(...args);else if(mode==='report')report(...args);else if(mode==='report-all'){assert.equal(args.length,3);report(...args,undefined,undefined,true);}else if(mode==='report-outside')reportOutside(...args);else if(mode==='compare-ab')compareAB(...args);else throw Error('coverage mode');
}else module.exports={elements,hunks,report,elementKey,translate};
