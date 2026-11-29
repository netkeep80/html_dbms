'use strict';
// Обязательная эксплуатационная синтетика N3: 7200 операций, пакеты по 10.
// Независимый новый генератор, не исходная книга и не архив супераудитора.
const db=require('../src/core-node.cjs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process'),fs=require('node:fs');
const {createModel,SHEETS}=require('../examples/cash/import-model.cjs'),{entrySource}=require('../examples/cash/entry-source.cjs');
const {syntheticFixture}=require('../examples/cash/synthetic-pages.cjs');
const t0=performance.now(),stamp='2026-01-01T00:00:00.000Z';
function fixture(){
 const f=syntheticFixture(),types=['Участник','Поставщик','Покупатель','Госструктура','Арендатор','Фонд','Прочее'],sheets=['Участники','Поставщики','Покупатели','Госструктуры','Арендаторы','Фонды','Прочие'],entityCounts=[68,68,68,68,68,68,68];
 const values=entityCounts.map((n,i)=>Array.from({length:n},(_,j)=>'Учебная сущность '+i+'-'+String(j).padStart(3,'0'))),labels=Array.from({length:14},(_,i)=>'Учебная категория '+i);
 for(let i=0;i<types.length;i++)f.dictionaries[sheets[i]]=[['Название'],...values[i].map(x=>[x])];
 f.dictionaries['Типы Транзакций']=[['Название'],...labels.map(x=>[x])];
 let seed=7200;function random(n){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;}
 f.entries=Array.from({length:7200},(_,i)=>{const a=i%7,b=random(7);return {excelRow:null,n:i+1,date:f.period.fromSerial+Math.floor(i*365/7200),toType:types[a],to:values[a][random(68)],type:labels[i%14],fromType:types[b],from:values[b][random(68)],amount:1+random(100000),note:'Синтетическое назначение '+String(i%5725).padStart(5,'0')+' / '+['поставка','резерв','учебная аренда','транспорт'][(i%5725)%4],dd:i%13?'Да':'Нет'};});
 f.sourceFile='synthetic-n3-7200';delete f.sourceSha256;f.sourceSha256=crypto.createHash('sha256').update(JSON.stringify(f)).digest('hex');return f;
}
function unseal(s,h){
 const raw=Buffer.from(h,'base64url'),id=raw.subarray(0,16),H=raw.subarray(16),ct=Buffer.from(db.readCipher(s,id.toString('base64url')),'base64url'),a=crypto.createDecipheriv('aes-256-gcm',H,id.subarray(0,12));a.setAuthTag(ct.subarray(-16));
 const M=Buffer.concat([a.update(ct.subarray(0,-16)),a.final()]);assert.deepEqual(crypto.createHash('sha256').update(M).digest(),H);return M;
}
(async()=>{
 const f=fixture();assert.equal(f.entries.length,7200);assert.equal(new Set(f.entries.map(x=>x.note)).size,5725);
 const {transactions,catalogs}=createModel(f),rows=transactions.rows;transactions.rows=[];
 const S={entry:{type:'application/javascript',export:'main',source:entrySource()},transactions,...catalogs},s=db.newStore(),heads=[],checkpoints={};
 let t=await db.genesis(s,S,{publish:true});db.commit(s,t.stage);let h=t.head;heads.push(h);
 const saveCheckpoint=(i)=>{const p=db.proofInfo(s,h);checkpoints[i]={S:db.readState(s,h),dictionary:Buffer.from(p.dictionary,'base64url').toString('hex'),counters:p.counters};};
 saveCheckpoint(0);const start=performance.now();
 for(let i=0;i<rows.length;i+=10){
  t=await db.preparePatch(s,h,rows.slice(i,i+10).map(value=>({op:'add',path:'/transactions/rows/-',value})),{timestamp:stamp});h=db.commit(s,t.stage);heads.push(h);
  if([990,3590,7190].includes(i))saveCheckpoint((i+10)/10);
 }
 const writeMs=performance.now()-start,snapshot=db.snapshot(s),final=db.readState(s,h);assert.deepEqual(final.transactions.rows,rows);assert.equal(db.storeInfo(s).count,721);
 const independentStart=performance.now(),detached=db.adoptStore(snapshot),report=await db.openDatabase(detached,h),openMs=performance.now()-independentStart;assert.equal(report.status,'complete');assert.deepEqual(db.readState(detached,h),final);assert.deepEqual(db.proofInfo(detached,h).counters,db.proofInfo(s,h).counters);
 for(const [i,p] of Object.entries(checkpoints)){const hh=heads[Number(i)];assert.equal((await db.openDatabase(detached,hh)).status,'complete');assert.deepEqual(db.readState(detached,hh),p.S);const proof=db.proofInfo(detached,hh);assert.equal(Buffer.from(proof.dictionary,'base64url').toString('hex'),p.dictionary);assert.deepEqual(proof.counters,p.counters);}
 // Independent OpenSSL AES-GCM and SHA-256 for every exact M, then Python grammar/decode/RFC replay.
 const events=heads.map(head=>({head,M:unseal(s,head).toString('hex')})),independent=JSON.parse(cp.execFileSync('python3',['tests/n3-oracle.py','replay'],{input:JSON.stringify({events,checkpoints,final}),encoding:'utf8',maxBuffer:8*1024*1024,timeout:180000}));
 assert.equal(independent.rows,7200);assert.equal(independent.events,721);
 const storeText=JSON.stringify(snapshot),sizes={};for(const kind of ['html','xml']){
  const template=fs.readFileSync('dist/html_dbms.'+kind,'utf8'),tag=/<script id="db-store" type="application\/json">[\s\S]*?<\/script>/;
  assert.ok(tag.test(template));const html=template.replace(tag,()=>'<script id="db-store" type="application/json">'+(kind==='xml'?'<![CDATA['+storeText+']]>':storeText)+'</script>');sizes[kind]=Buffer.byteLength(html);
 }
 // Editor history witness on the same independently authenticated 721-event
 // chain (no change to synthetic fixtures, wire or accepted N3 oracle).
 const historyStart=performance.now(),hist=await db.historyOpen(s,h);
 assert.equal(hist.report.status,'complete');assert.equal(hist.count,721);
 const historyOpenMs=performance.now()-historyStart,meter=db.measureOperations(),metadataStart=performance.now();
 const metadata=[];for(let at=0;at<hist.count;at+=64)metadata.push(...db.historyPage(hist.history,at).items);
 const metadataMs=performance.now()-metadataStart;assert.deepEqual(metadata.map(x=>x.head),heads);
 assert.deepEqual(meter(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
 const detailStart=performance.now(),ev=await db.historyEvent(hist.history,720,'debug');assert.equal(ev.detailStatus,'complete');
 const detailMs=performance.now()-detailStart,detail=JSON.parse(db.viewReadText(ev.view,ev.root));
 assert.equal(detail.head,h);assert.equal(detail.previous,heads[719]);assert.deepEqual(detail.payload,rows.slice(-10).map(value=>({op:'add',path:'/transactions/rows/-',value})));
 db.endHistory(hist.history);assert.deepEqual(db.snapshot(s),snapshot);assert.deepEqual(db.readState(s,h),final);
 console.log('N60 CASH HISTORY 721 PASS',JSON.stringify({historyOpenMs,metadataMs,detailMs,events:hist.count,maxRSSKiB:process.resourceUsage().maxRSS,heapUsed:process.memoryUsage().heapUsed}));
 // C1 uses the exact same independently authenticated financial fixture; no fixture change.
 async function compactCash(source,selected,sourceEvents,label){
  const old=db.snapshot(source),oldProof=db.proofInfo(source,selected),rev=db.revision(source),S=db.readState(source,selected);
  const samples=[];let exact;
  for(let i=0;i<5;i++){
   const start=performance.now(),meter=db.measureOperations();
   const r=await db.prepareCompact(source,selected,{publish:true});
   const prepareMs=performance.now()-start,counts=meter();
   assert.deepEqual(counts,{sha:4,encrypt:1,decrypt:1,headDecode:1,storeScan:0});
   const x=db.compactExport(r.candidate,{format:'html',templateBytes:150000,templateNodes:256});
   const done=db.measureOperations();db.finishCompact(r.candidate,x.expectedBytes);assert.deepEqual(done(),{sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0});
   db.cancelCompact(r.candidate);const target=db.adoptStore(x.data),openStart=performance.now(),v=await db.openDatabase(target,r.info.head),reopenMs=performance.now()-openStart;
   assert.equal(v.status,'complete');assert.equal(v.events,1);assert.deepEqual(db.readState(target,r.info.head),S);
   if(i===0){
    const result=JSON.parse(cp.execFileSync('python3',['tests/compact58-oracle.py'],{input:JSON.stringify({source:sourceEvents,candidate:[{head:r.info.head,M:unseal(target,r.info.head).toString('hex')}]}),encoding:'utf8',maxBuffer:8*1024*1024,timeout:180000}));
    assert.equal(result.events,sourceEvents.length);exact=x.data;
   }else assert.deepEqual(x.data,exact);
   samples.push({prepareMs,reopenMs,counts,heapUsed:process.memoryUsage().heapUsed,rss:process.memoryUsage().rss});
  }
  assert.deepEqual(db.snapshot(source),old);assert.deepEqual(db.proofInfo(source,selected),oldProof);assert.equal(db.revision(source),rev);
  const bytes=Buffer.byteLength(JSON.stringify(exact)),beforeBytes=Buffer.byteLength(JSON.stringify(old));
  const report={label,events:oldProof.counters.events,physicalBefore:Object.keys(old.records).length,physicalAfter:1,beforeBytes,afterBytes:bytes,deltaBytes:bytes-beforeBytes,samples};
  console.log('C1 CASH BENCH',JSON.stringify(report));return report;
 }
 const largeCompact=await compactCash(s,h,events,'cash7200');
 const f720=syntheticFixture(),m720=createModel(f720),r720=m720.transactions.rows;m720.transactions.rows=[];
 const s720=db.newStore(),gen720=await db.genesis(s720,{entry:{type:'application/javascript',export:'main',source:entrySource()},transactions:m720.transactions,...m720.catalogs},{publish:true});
 let h720=db.commit(s720,gen720.stage),heads720=[h720];
 for(let i=0;i<r720.length;i+=10){const stage=await db.preparePatch(s720,h720,r720.slice(i,i+10).map(value=>({op:'add',path:'/transactions/rows/-',value})),{timestamp:stamp});h720=db.commit(s720,stage.stage);heads720.push(h720);}
 const smallCompact=await compactCash(s720,h720,heads720.map(head=>({head,M:unseal(s720,head).toString('hex')})),'cash720');
 if(process.env.HDBMS_COMPACT_EVIDENCE){const path=require('node:path');fs.mkdirSync(process.env.HDBMS_COMPACT_EVIDENCE,{recursive:true});fs.writeFileSync(path.join(process.env.HDBMS_COMPACT_EVIDENCE,'cash.json'),JSON.stringify([smallCompact,largeCompact],null,2));}
 const p=db.proofInfo(s,h);console.log('N3 CASH 7200 PRODUCTION PASS',JSON.stringify({fixture:f.sourceSha256,rows:7200,entities:476,types:14,notes:5725,records:721,storeBytes:Buffer.byteLength(storeText),containers:sizes,writeMs:Math.round(writeMs),openMs:Math.round(openMs),totalMs:Math.round(performance.now()-t0),maxRSSKiB:process.resourceUsage().maxRSS,heapUsed:process.memoryUsage().heapUsed,counters:p.counters,dictionaryBytes:Buffer.from(p.dictionary,'base64url').length,checkpoints:Object.keys(checkpoints),independent:{events:independent.events,rows:independent.rows,states:independent.states}}));
})().catch(e=>{console.error(e);process.exitCode=1;});
