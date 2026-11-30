'use strict';
const assert=require('node:assert/strict');
const {parseMinor,minorAmount,validateMoneyRows,formatMinor,calculateLedger,calculateReport}=require('../examples/cash/cash-entry.js');
const {sourceAmountMinor,loadFixture}=require('../examples/cash/import-model.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cash-lexemes-'));
try{
 const file=path.join(tmp,'fixture.json');
 for(const raw of ['1.0000000000000000001','1e2','0.29']){
  fs.writeFileSync(file,'{"amount":'+raw+'}');assert.throws(()=>loadFixture(file));
 }
 fs.writeFileSync(file,'{"amount":"0.29"}');assert.equal(loadFixture(file).amount,'0.29');
 fs.writeFileSync(file,'{"amount":100}');assert.equal(loadFixture(file).amount,100);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
for(const [text,n] of [['0.1',10],['0,29',29],['-0.01',-1],['-0',0],[' 000.20 ',20],['90071992547409.91',Number.MAX_SAFE_INTEGER],['-90071992547409.91',-Number.MAX_SAFE_INTEGER]]){
 assert.equal(parseMinor(text),n);assert.ok(!Object.is(parseMinor(text),-0));
}
for(const x of ['', ' ', '1.005','1e2','Infinity','NaN','+1','1,2.3','1 000','1.','90071992547409.92','-90071992547409.92',null,0.1])assert.throws(()=>parseMinor(x));
assert.equal(sourceAmountMinor(123),12300);assert.equal(sourceAmountMinor('0.29'),29);assert.throws(()=>sourceAmountMinor(.29));
assert.equal(formatMinor(10n+20n),'0,30 ₽');assert.equal(formatMinor(-1n),'-0,01 ₽');
assert.equal(formatMinor(9007199254740991n*2n),'180\u00a0143\u00a0985\u00a0094\u00a0819,82 ₽');
for(const row of [{},{amount:0},{amount:1,amountMinor:100},{amountMinor:'1'},{amountMinor:NaN},{amountMinor:Infinity},{amountMinor:1.005},{amountMinor:9007199254740992},{amountMinor:-0}])assert.throws(()=>minorAmount(row));
const ids=Array.from({length:33},(_,i)=>'c'+i),catalog=order=>({order,entries:Object.fromEntries(order.map(id=>[id,{name:id}]))});
const docs={transactionTypes:catalog(ids),participants:catalog(['p']),entityTypes:{order:['f','pType'],entries:{f:{name:'Фонд',documentAlias:'funds'},pType:{name:'Участник',documentAlias:'participants'}}}};
const row=(amountMinor,typeId,toTypeId='f',fromTypeId='pType',extra={})=>({amountMinor,typeId,toTypeId,fromTypeId,toId:toTypeId==='f'?'fund':'p',fromId:fromTypeId==='f'?'fund':'p',dd:'Да',date:1,...extra});
const max=Number.MAX_SAFE_INTEGER;
const rows=[row(max,ids[0]),row(max,ids[31]),row(max,ids[0],'pType','f'),row(max-1,ids[32],'pType','f'),row(20,ids[32]),row(-20,ids[32]),row(100,ids[32],'f','f'),row(5,ids[0],'f','pType',{dd:'Нет'}),row(8,ids[0],'f','pType',{date:2})];
const period={fromSerial:1,toSerial:1},r={mode:'entityType'};
const t=calculateReport(rows,r,'f',ids,period,docs);
assert.equal(t.incoming,2n*BigInt(max)+100n);assert.equal(t.outgoing,2n*BigInt(max)+99n);assert.equal(t.balance,1n);
assert.equal(t.rows[31].incoming,BigInt(max));assert.equal(t.rows[32].outgoing,BigInt(max-1)+100n);
assert.equal(t.rows.reduce((s,x)=>s+x.balance,0n),1n);
assert.equal(calculateReport(rows.slice().reverse(),r,'f',ids.slice().reverse(),period,docs).balance,1n);
assert.throws(()=>calculateReport(rows,r,'f',ids.slice(0,31),period,docs));
assert.throws(()=>calculateReport([...rows,row(1,'omitted','f','pType',{date:99})],r,'f',ids,period,docs));
assert.throws(()=>calculateReport([...rows,{...row(0,ids[0], 'f','pType',{date:99}),amountMinor:null}],r,'f',ids,period,docs));
const ledger=calculateLedger(rows.filter(x=>x.date===1),'f');assert.equal(ledger.balance,6n);
assert.equal(calculateLedger(Array.from({length:10000},()=>row(1,ids[0])),'f').incoming,10000n);
validateMoneyRows(rows);
console.log('CASH MONEY PASS: strict decimal, canonical zero, safe storage, unbounded exact aggregates, 33 categories, signed self-transfer, invalid excluded row, ledger DD difference');

// Reject historical and existing output even when invoked explicitly; no fixture is read on this path.
{
 const cp=require('node:child_process'),crypto=require('node:crypto');
 const builder=path.resolve(__dirname,'../examples/cash/build-demo.cjs'),history=path.resolve(__dirname,'../dist/html_dbms_cash_demo.html');
 const digest=()=>crypto.createHash('sha256').update(fs.readFileSync(history)).digest('hex'),before=digest();
 const rejected=cp.spawnSync(process.execPath,[builder,'missing-fixture.json',history],{encoding:'utf8'});
 assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/historical snapshots/);assert.equal(digest(),before);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cash-output-'));
 try{const file=path.join(dir,'existing.html');fs.writeFileSync(file,'sentinel');const res=cp.spawnSync(process.execPath,[builder,'missing-fixture.json',file],{encoding:'utf8'});assert.notEqual(res.status,0);assert.equal(fs.readFileSync(file,'utf8'),'sentinel');}finally{fs.rmSync(dir,{recursive:true,force:true});}
 const created=cp.spawnSync(process.execPath,[builder],{encoding:'utf8',env:{...process.env,TMPDIR:os.tmpdir()}});assert.equal(created.status,0,created.stderr);const match=created.stdout.match(/CASH DEMO BUILD PASS: (.+) bytes /);assert.ok(match);assert.notEqual(path.resolve(match[1]),history);assert.equal(digest(),before);fs.rmSync(path.dirname(match[1]),{recursive:true,force:true});
 console.log('CASH HISTORICAL ARTIFACT PASS: default isolated, explicit existing path rejected, original SHA unchanged');
}
// R2-02c: direct exported contracts and independent expected results.
{
 const cash=require('../examples/cash/cash-entry.js'),model=require('../examples/cash/import-model.cjs'),{syntheticFixture}=require('../examples/cash/synthetic-pages.cjs');
 const inputs=[[undefined,''],[null,''],['  ФОНД  ','фонд'],['Ёж','ёж'],['İ','i\u0307'],[123,'123'],[-0,'0'],[false,'false'],[[],''],[[1,2],'1,2'],[{},'[object object]'],[Symbol('a'),'symbol(a)'],[10n,'10'],[{toString(){return ' Ёж ';}},'ёж']];
 for(const [x,expected] of inputs){assert.equal(model.fold(x),expected);assert.equal(cash.norm(x),expected);}
 assert.equal(model.fold.name,'fold');assert.equal(model.fold.length,1);
 for(const f of [model.fold,cash.norm])assert.throws(()=>f(Object.create(null)),TypeError);
 // C06 HOLD: equal frozen values, distinct exported object identities.
 assert.notEqual(model.TYPE_DOCUMENTS,cash.TYPE_DOCUMENTS);assert.deepEqual(model.TYPE_DOCUMENTS,cash.TYPE_DOCUMENTS);assert.ok(Object.isFrozen(model.TYPE_DOCUMENTS));assert.ok(Object.isFrozen(cash.TYPE_DOCUMENTS));
 for(const [v,expected] of [[0n,'0'],[100n,'1'],[10n,'0.1'],[-29n,'-0.29'],[1001n,'10.01'],[9007199254740991n,'90071992547409.91'],[-9007199254740991n,'-90071992547409.91']])assert.equal(cash.decimalMinor(v),expected);
 assert.throws(()=>cash.formatMinor(1),/BigInt/);assert.throws(()=>cash.validateMoneyRows({}),/журнал/);assert.throws(()=>cash.validateMoneyRows([{amountMinor:1},{}]),/строка 2/);
 const fixture=syntheticFixture(),{transactions,catalogs}=model.createModel(fixture),first=transactions.rows[0],source=fixture.entries[0];
 const described=cash.describeTransaction(first,catalogs);
 for(const k of ['toType','to','type','fromType','from'])assert.equal(described[k],source[k]);
 for(const [k,v] of Object.entries(first))assert.equal(described[k],v);
 const fallback=cash.describeTransaction({...first,toTypeId:'unknown',toId:'missing',typeId:'bad'},{entityTypes:{entries:{}},transactionTypes:{entries:{}}});
 assert.equal(fallback.toType,'⚠ unknown');assert.equal(fallback.to,'⚠ missing');assert.equal(fallback.type,'⚠ bad');
 assert.equal(cash.idByLabel(undefined,'x'),null);assert.equal(cash.idByLabel(catalogs.entityTypes,'  ФОНД '),catalogs.entityTypes.order.find(k=>catalogs.entityTypes.entries[k].name==='Фонд'));
 assert.deepEqual(cash.validateReferences([first],catalogs),[]);
 assert.deepEqual(cash.validateReferences([{...first,toTypeId:'bad',toId:'absent',typeId:'bad',fromId:'absent'}],catalogs),['Строка 0: toTypeId=bad','Строка 0: typeId=bad','Строка 0: toId=absent','Строка 0: fromId=absent']);
 const fund=Object.keys(catalogs.entityTypes.entries).find(k=>catalogs.entityTypes.entries[k].name==='Фонд');
 assert.equal(cash.entityAlias({entityTypes:{entries:{[fund]:{name:'Фонд'}}}},fund),'funds');
 assert.equal(cash.entityAlias({entityTypes:{entries:{[fund]:{name:'Фонд',documentAlias:'custom'}}}},fund),'custom');
 const fresh=()=>structuredClone(fixture);
 const decorated=fresh();decorated.dictionaries['Служебный'].push(null,[],['  '],['Дополнение',null,'',42]);decorated.entries[0].type=' '+decorated.entries[0].type.toUpperCase()+' ';
 const amended=model.createModel(decorated),d=amended.catalogs.service;
 assert.equal(d.order.length,2);assert.deepEqual(d.entries[d.order[1]].extra,[null,'',42]);assert.equal(amended.transactions.source.caseVariants[decorated.entries[0].type],1);assert.equal(amended.transactions.rows[0].typeId,first.typeId);
 const duplicate=fresh();duplicate.dictionaries['Фонды'].push([' '+duplicate.dictionaries['Фонды'][1][0].toUpperCase()+' ']);assert.throws(()=>model.createModel(duplicate),/Duplicate normalized name/);
 const missing=fresh();missing.entries[0].to='not present';assert.throws(()=>model.createModel(missing),/Unmapped reference/);
 const unknown=fresh();unknown.dictionaries['Типы Сущностей'].push(['Неизвестный тип']);unknown.entries[0].toType='Неизвестный тип';assert.throws(()=>model.createModel(unknown),/Unknown entity type/);
 assert.throws(()=>sourceAmountMinor(null),/Источник суммы/);
 assert.equal(fixture.sourceSha256,require('../examples/cash/pages-approval.json').fixtureSha256);
 assert.deepEqual(model.createModel(syntheticFixture()),{transactions,catalogs,typeDocuments:model.TYPE_DOCUMENTS});
 // Read-only historical lexeme path; no historical demo creation or changes.
 const historical=path.resolve(__dirname,'fixtures/cash_excel_extracted.json'),original=fs.readFileSync(historical),loaded=model.loadFixture(historical);
 assert.equal(loaded.entries.length,JSON.parse(original).entries.length);assert.ok(loaded.entries.every(x=>typeof x.amount==='string'&&/^-?\d+(?:\.\d+)?$/.test(x.amount)));assert.deepEqual(fs.readFileSync(historical),original);
 console.log('R2-02c CASH DIRECT CONTRACTS PASS: fold/norm, identity HOLD, decimal, reference and import boundaries');
}
// R2-02f: direct report contracts, independently specified signed totals.
{
 const types={order:['f','p','o'],entries:{f:{name:'Фонд',documentAlias:'funds'},p:{name:'Участник',documentAlias:'participants'},o:{name:'Прочее',documentAlias:'other'}}};
 const d={entityTypes:types,transactionTypes:catalog(['x','y','z']),participants:catalog(['p1','p2','p3'])};
 const endpoints={F:['f','F'],F2:['f','F2'],A:['p','p1'],B:['p','p2'],O:['o','o1']};
 const tx=(from,to,n,typeId,date,dd='Да')=>({fromTypeId:endpoints[from][0],fromId:endpoints[from][1],toTypeId:endpoints[to][0],toId:endpoints[to][1],amountMinor:n,typeId,date,dd});
 const data=[tx('A','F',100,'x',1),tx('F','A',35,'x',2),tx('A','F',-20,'x',2),tx('B','F',0,'y',1),tx('F','B',90,'y',2),tx('B','O',200,'y',1),tx('O','F',150,'y',1),tx('F','O',-5,'y',2),tx('B','F',999,'x',1,'Нет'),tx('B','F',800,'x',0),tx('F','A',600,'x',3),tx('B','F2',400,'x',1),tx('F2','A',60,'x',2)];
 const range={fromSerial:1,toSerial:2},expected=(cells,incoming,outgoing)=>({rows:cells.map(([id,a,b])=>({id,incoming:a,outgoing:b,balance:a-b})),incoming,outgoing,balance:incoming-outgoing});
 const e=expected([['x',80n,35n],['y',150n,85n],['z',0n,0n]],230n,120n);
 const t=expected([['x',480n,95n],['y',150n,85n],['z',0n,0n]],630n,180n);
 const p=expected([['p1',80n,35n],['p2',0n,90n],['p3',0n,0n]],80n,125n);
 const pristine=structuredClone({data,d});
 const calc=(mode,id,cats,rows=data,documents=d)=>calculateReport(rows,{mode},id,cats,range,documents);
 assert.deepEqual(calc('entity','F',['x','y','z']),e);assert.deepEqual(calc('entityType','f',['x','y','z']),t);assert.deepEqual(calc('participants','F',['p1','p2','p3']),p);
 assert.deepEqual(calc('participants','F',['p3','p2','p1'],data.slice().reverse()),{...p,rows:p.rows.slice().reverse()});
 const fallback=structuredClone(d);fallback.entityTypes.entries.p.documentAlias='other';assert.deepEqual(calc('participants','F',['p1','p2','p3'],data,fallback),p);
 assert.deepEqual(calc('entity','F',['x','y','z'],data,{...d,entityTypes:undefined}),e);
 assert.throws(()=>calc('unknown','F',['x','y','z']),/Неизвестный режим отчёта/);
 for(const ids of [['x','x','z'],['x','y'],['x','y','unknown']])assert.throws(()=>calc('entity','F',ids),/Неполный или повторяющийся набор категорий/);
 const duplicate=structuredClone(d);duplicate.transactionTypes.order.push('z');assert.throws(()=>calc('entity','F',['x','y','z'],data,duplicate),/Неполный или повторяющийся набор категорий/);
 assert.throws(()=>calc('participants','F',['p1','p2','p3'],[{...data[0],fromId:'missing'}]),/Категория операции отсутствует в отчёте/);
 assert.throws(()=>calc('entity','F',['x','y','z'],[{...data[0],typeId:'missing',date:99}]),/Тип операции отсутствует/);
 assert.throws(()=>parseMinor('100000000000000'),/Сумма вне допустимого диапазона/);
 assert.deepEqual({data,d},pristine);
 console.log('R2-02f CASH REPORT CONTRACTS PASS: signed exact cells, three modes, participant fallback, category rejection, nonmutation');
}
