'use strict';
// Temporary analysis of exact BASE; only writes to isolated copies and report dir.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createInstrumenter}=require('istanbul-lib-instrument'),{createFileCoverage}=require('istanbul-lib-coverage');
const BASE='5c624bb45e9affacf70ccc9edc0163af0898776f';
const files=['src/core-node.cjs','examples/cash/build-demo.cjs','examples/cash/build-pages.cjs','examples/cash/cash-entry.js','examples/cash/entry-source.cjs','examples/cash/import-model.cjs','examples/cash/synthetic-pages.cjs'];
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
function instrument(root,output){
 const meta={base:BASE,parser:require('istanbul-lib-instrument/package.json').version,files:{}};
 for(const name of files){
  const p=path.join(root,name),raw=fs.readFileSync(p);
  assert.deepEqual(raw,cp.execFileSync('git',['show',BASE+':'+name]),'not exact baseline');
  const tool=createInstrumenter({esModules:name.endsWith('.js'),compact:false,preserveComments:true,coverageGlobalScope:'globalThis',coverageGlobalScopeFunc:false});
  const code=tool.instrumentSync(raw.toString('utf8'),name),coverage=tool.lastFileCoverage();
  const hash=/\b(?:var|let|const)\s+hash\s*=\s*['"]([a-f0-9]{40})['"]\s*;/.exec(code);
  assert.ok(hash,name);coverage.hash=hash[1];
  meta.files[name]={sha256:digest(raw),coverage};
  fs.writeFileSync(p,code);
 }
 fs.writeFileSync(path.join(output,'outside-meta.json'),JSON.stringify(meta,null,2));
}
function report(output){
 const meta=JSON.parse(fs.readFileSync(path.join(output,'outside-meta.json'),'utf8')),samples=[];
 const raw=fs.readdirSync(output).filter(x=>/^(node-|browser-).*\.json$/.test(x)).sort();
 for(const name of raw)samples.push({name,data:JSON.parse(fs.readFileSync(path.join(output,name),'utf8'))});
 const modules={},gaps=[];
 for(const [name,item] of Object.entries(meta.files)){
  assert.equal(item.sha256,digest(cp.execFileSync('git',['show',BASE+':'+name])));
  const c=item.coverage,observed=[];
  for(const sample of samples){
   const data=sample.data[name];if(!data)continue;
   assert.equal(data.hash,c.hash);observed.push(sample.name);
   for(const k of ['s','f','b']){
    assert.deepEqual(Object.keys(data[k]).sort(),Object.keys(c[k]).sort());
    for(const id of Object.keys(c[k])){
     if(k==='b'){assert.equal(data.b[id].length,c.b[id].length);c.b[id]=c.b[id].map((n,i)=>Math.max(n,data.b[id][i]));}
     else c[k][id]=Math.max(c[k][id],data[k][id]);
    }
   }
  }
  const all={statements:[],lines:[],functions:[],branches:[]};
  function add(kind,id,hit,loc,label,parent=loc){
   const row={path:name,kind,id,loc,parent,label,hit:hit>0};
   all[kind].push(row);if(!row.hit)gaps.push({...row,classification:observed.length?'observed-zero-in-this-supplemental-run':'no-sample'});
  }
  for(const [id,n] of Object.entries(c.s))add('statements',id,n,c.statementMap[id],'');
  for(const [id,n] of Object.entries(c.f))add('functions',id,n,c.fnMap[id].loc,c.fnMap[id].name);
  for(const [id,v] of Object.entries(c.b))v.forEach((n,i)=>{
   const br=c.branchMap[id],l=br.locations[i];add('branches',id+':'+i,n,Number.isInteger(l.start?.line)?l:br.loc,br.type+':'+i,br.loc);
  });
  for(const [id,n] of Object.entries(createFileCoverage(c).getLineCoverage()))add('lines',id,n,{start:{line:Number(id),column:0},end:{line:Number(id),column:0}},'statement-start line');
  modules[name]={sourceSha256:item.sha256,samples:observed,metrics:Object.fromEntries(Object.entries(all).map(([k,v])=>[k,{covered:v.filter(x=>x.hit).length,total:v.length}])),elements:all};
 }
 const result={base:BASE,method:'Supplemental original-source Istanbul 6.0.3 maps, separate test copy; no modification to current structural gate; observed union only. Cash application source-as-data instrumented only in this research copy; not release identity.',modules,gaps};
 fs.writeFileSync(path.join(output,'outside-report.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify(Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,{samples:v.samples.length,metrics:v.metrics}]))));
}
const [mode,...args]=process.argv.slice(2);if(mode==='instrument')instrument(...args);else if(mode==='report')report(...args);else throw Error('mode');
