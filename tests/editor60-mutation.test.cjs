'use strict';
// Mutation witnesses: exact source, one isolated semantic change per module.
// A mutant must load and run; an unrelated syntax/runtime failure is not a kill.
const db=require('../src/core-node.cjs'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
async function create(api,S){const s=api.newStore(),g=await api.genesis(s,S);api.commit(s,g.stage);return {s,h:g.head};}
async function pointer(api){
 const {s,h}=await create(api,{'a/b':{'~1':17}}),v=api.beginView(s,h);
 let n;assert.doesNotThrow(()=>{n=api.resolvePointer(v.view,'/a~1b/~01');});assert.equal(api.viewReadText(v.view,n),'17');
 assert.equal(api.nodePointer(v.view,n),'/a~1b/~01');api.endView(v.view);
}
async function move(api){
 const {s,h}=await create(api,{a:[0,1,2,3]}),d=api.beginDraft(s,h);
 api.appendDraft(d,'[{"op":"move","from":"/a/0","path":"/a/3"}]');
 const v=api.beginView(s,h,d);assert.deepEqual(JSON.parse(api.viewReadText(v.view,v.root)),{a:[1,2,3,0]});api.discardDraft(d);
}
async function stale(api){
 const {s,h}=await create(api,{a:0}),d=api.beginDraft(s,h),v=api.beginView(s,h,d);
 api.appendDraft(d,'[{"op":"replace","path":"/a","value":1}]');
 assert.throws(()=>api.nodeInfo(v.view,v.root),{code:'STALE_TRANSACTION'});api.discardDraft(d);
}
async function cap(api){
 const {s,h}=await create(api,{a:0}),d=api.beginDraft(s,h),op={op:'test',path:'/a',value:0};
 api.appendDraft(d,JSON.stringify(Array(10000).fill(op)));
 assert.throws(()=>api.appendDraft(d,JSON.stringify([op])),{code:'RESOURCE_LIMIT'});
 assert.equal(api.draftInfo(d).operations,10000);api.discardDraft(d);
}
async function accounting(api){
 const {s,h}=await create(api,{a:0}),d=api.beginDraft(s,h),old=api.draftInfo(d);
 assert.throws(()=>api.appendDraft(d,'[{"op":"remove","path":"/missing"}]'),{code:'INVALID_POINTER'});
 assert.ok(api.draftInfo(d).work>old.work);assert.equal(api.draftInfo(d).operations,0);api.discardDraft(d);
}
(async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../src/core.js'),'utf8'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'n60-mutants-'));
 const cases=[
  ['pointer',pointer,".replace(/~1/g,'/').replace(/~0/g,'~')",".replace(/~0/g,'~').replace(/~1/g,'/')"],
  ['move',move,"if(op.op==='move')change(src,null,null,'remove','from');","if(op.op==='move'){}"],
  ['stale',stale,"spend(t.work,16*G.length);\n const v=activeView();if(views.get(v)?.draft===draft)endView(v);","spend(t.work,16*G.length);\n const v=activeView();"],
  ['operation-cap',cap,"resource(count<=MAX_PATCH,'Draft operation count');","resource(true,'Draft operation count');"],
  ['failed-work',accounting,"parent:t.work,retained:proofReservation(t.proof)+old","parent:{work:0,limit:LIMITS.patchWork},retained:proofReservation(t.proof)+old"]
 ];
 // The final mutant must suppress all work charged before a rejected append,
 // not just the inner patch model. Use a dedicated replacement of the parent
 // budget with a scratch budget at the draft entry instead.
 cases.pop();
 cases.push(['failed-work',accounting,"const t=editorCurrent(drafts.get(draft)),old=draftReserve(t);","const original=editorCurrent(drafts.get(draft)),t={...original,work:{...original.work}},old=draftReserve(t);"]);
 try{
  for(const [name,witness,from,to] of cases){
   await witness(db);assert.equal(source.split(from).length,2,'mutation seam '+name);
   const file=path.join(tmp,name+'.mjs');fs.writeFileSync(file,source.replace(from,to));
   const mutant=require(file);assert.equal(mutant.VERSION,db.VERSION);
   await assert.rejects(async()=>witness(mutant),e=>e.code==='ERR_ASSERTION','mutant survived or failed for unrelated reason '+name);
   console.log('N60 MUTANT KILLED',name);
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
