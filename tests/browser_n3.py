"""Native file:// production HTML; no shim; isolated synthetic data."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
from browser_editor_helpers import create_database,fill_patch,submit_patch,read_value,debug_value,close_editor,save_current,help_roundtrip
import json
ROOT=Path(__file__).resolve().parents[1]

# #48: deterministic inert-import corpus with expected decisions by construction.
def import48_cases(packed):
    import random
    node='<script id="db-store" type="application/json">'+packed+'</script>'
    cases=[('valid',True,node),
           ('entity-id',True,node.replace('id="db-store"','id="db&#45;store"')),
           ('nested',True,'<template><template>'+node+'</template></template>'),
           ('absent',False,'<div>Учебный😀</div>'),
           ('duplicate',False,node+node),
           ('nested-duplicate',False,node+'<template><template>'+node+'</template></template>'),
           ('wrong-type',False,node.replace('application/json','text/javascript')),
           ('src-attribute',False,node.replace('type="application/json"','type="application/json" src="https://n48.invalid/data"')),
           ('foreign-store',False,'<svg>'+node+'</svg>'),
           ('wrong-element',False,'<div id="db-store">'+packed+'</div>'),
           ('malformed-json',False,node.replace(packed,'{"format":')),
           ('duplicate-json-key',False,node.replace(packed,packed[:-1]+',"head":null}')),
           ('invalid-b64',False,node.replace(packed,'{"format":"HTML_DBMS/5","head":"'+('+'*64)+'","records":{}}'))]
    rng=random.Random(486248)
    result=[]
    for variant in range(3):
        shuffled=cases[:];rng.shuffle(shuffled)
        for name,accepted,body in shuffled:
            if variant==0:
                prefix='<!doctype html><html><body>';suffix='</body></html>'
            elif variant==1:
                prefix=' \n<HTML><body><section>';suffix='</section></body></HTML>'
            else:
                prefix='<!DOCTYPE HTML><html><body><div>Учебный😀 &amp; &#60;</div>';suffix='</body></html>'
            noise='<script>globalThis.__n48Executed=true;new WebSocket("wss://n48.invalid/import");</script><img src="https://n48.invalid/import">'
            raw=prefix+body+(noise if rng.randrange(2) else '')+suffix
            result.append((name,variant,accepted,raw,'<!doctype html><html><body>'+body+'</body></html>'))
    return result

def import48_upload(page,raw):
    return page.locator('#input-html').evaluate('''async(e,raw)=>{
        const dt=new DataTransfer();dt.items.add(new File([raw],'n48.html'));
        e.files=dt.files;await e.onchange();const status=document.getElementById('status');
        return {ok:!status.classList.contains('error') && status.textContent.includes('БД проверена'),
                error:status.classList.contains('error'),status:status.textContent,files:e.files.length,
                executed:globalThis.__n48Executed===true};
    }''',raw)

def import48_assert(page,raw,accepted,head):
    result=import48_upload(page,raw)
    assert result['ok']==accepted and result['error']==(not accepted),result
    assert result['files']==0 and not result['executed'],result
    expect(page.locator('#current-root')).to_have_text(head)
    assert read_value(page,'/secret')=='N3_PRIVATE_SENTINEL_728193'

def import48_run(page,ctx,tmp,full,physical,download,packed,network):
    cases=import48_cases(packed)
    before=len(network)
    for name,variant,accepted,raw,minimal in cases:
        try:
            import48_assert(page,raw,accepted,full['head'])
            target=Path(tmp)/'n48-roundtrip.html';download('#save',target)
            assert physical(target,'html')==full,(486248,name,variant)
            target.unlink()
            assert len(network)==before,(486248,name,variant,'network')
        except AssertionError as original:
            # Remove generated wrappers/noise; retain the semantic mutation.
            restore='<!doctype html><html><body><script id="db-store" type="application/json">'+packed+'</script></body></html>'
            import48_upload(page,restore)
            try:import48_assert(page,minimal,accepted,full['head'])
            except AssertionError as reduced:raise AssertionError(('N48',486248,name,variant,'reduced',minimal)) from reduced
            raise AssertionError(('N48',486248,name,variant,'full',raw)) from original
    print('N48 IMPORT FUZZ PASS',json.dumps({'seed':486248,'cases':len(cases),'accepted':sum(x[2] for x in cases),'rejected':sum(not x[2] for x in cases)}),flush=True)
    # Mutated test copy is excluded from structural coverage observations.
    import os
    if os.environ.get('HDBMS_COVERAGE_BROWSER'):return
    source=(ROOT/'dist'/'html_dbms.html').read_text('utf8')
    seam="||nodes[0].hasAttribute('src')"
    assert source.count(seam)==1
    target=Path(tmp)/'n48-import-mutant.html';target.write_text(source.replace(seam,''),encoding='utf8')
    mutant=ctx.new_page();errors=[];mutant.on('pageerror',lambda e:errors.append(str(e)))
    try:
        mutant.goto(target.as_uri());mutant.wait_for_function('!!globalThis.HTML_DBMS && isSecureContext && !!crypto.subtle')
        normal=next(x[4] for x in cases if x[0]=='valid')
        bad=next(x[4] for x in cases if x[0]=='src-attribute')
        import48_assert(mutant,normal,True,full['head'])
        import48_assert(page,bad,False,full['head'])
        result=import48_upload(mutant,bad)
        assert result['ok'] and not result['error'] and result['files']==0 and not result['executed'],result
        assert read_value(mutant,'/secret')=='N3_PRIVATE_SENTINEL_728193'
        expect(mutant.locator('#current-root')).to_have_text(full['head'])
        assert not errors,errors
        assert len(network)==before,network[before:]
        print('N48 IMPORT MUTANT KILLED src-attribute (real accepted otherwise rejected case)',flush=True)
    finally:mutant.close()

def cash_default_arguments_witness(ctx,model):
    # R2-02ah: test the exact private default-argument behavior in an opaque
    # iframe. Every shipped caller supplies these arguments explicitly.
    # Expose only function references in an ephemeral module; no body changes.
    import re
    source_path=ROOT/'examples/cash/cash-entry.js'
    source=source_path.read_text('utf8')
    main=r'\bexport\s+async\s+function\s+main\s*\(\s*db\s*,\s*mount\s*\)\s*\{'
    inner=r'\bconst\s+inner\s*='
    assert len(re.findall(main,source))==len(re.findall(inner,source))==1 and '__r2CashDefaults' not in source
    probe=re.sub(main,lambda m:m[0]+"\n globalThis.__r2CashDefaults={row:dictionaryRowForm};\n",source)
    probe=re.sub(inner,lambda m:"globalThis.__r2CashDefaults.ns=ns;\n "+m[0],probe)
    fixture={k:v for k,v in model.items() if k!='entry'}
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    try:
        page.set_content('<iframe sandbox="allow-scripts" srcdoc="&lt;div id=&quot;app&quot;&gt;&lt;/div&gt;"></iframe>')
        assert len(page.frames)==2;frame=page.frames[1]
        expect(frame.locator('#app')).to_have_count(1)
        assert frame.evaluate("()=>{try{parent.document;return false}catch(e){return e.name==='SecurityError'}}")
        frame.evaluate("""async ({source,model})=>{
          const original=JSON.stringify(model),writes=[],rejections=[];
          addEventListener('unhandledrejection',e=>rejections.push(String(e.reason)));
          const db=Object.freeze({read:async p=>{
            if(!p)return structuredClone(model);
            const key=p.slice(1).replace(/~1/g,'/').replace(/~0/g,'~');
            if(!Object.hasOwn(model,key))throw Error('missing fixture path');
            return structuredClone(model[key]);
          },patch:async p=>{writes.push(p);throw Error('unexpected write');}});
          Object.defineProperty(globalThis,'__r2CashFixture',{value:{doc:model.agencies,writes,rejections,unchanged:()=>JSON.stringify(model)===original}});
          const url=URL.createObjectURL(new Blob([source],{type:'application/javascript'}));
          try{const mod=await import(url);await mod.main(db,document.querySelector('#app'));}finally{URL.revokeObjectURL(url);}
        }""",{'source':probe,'model':fixture})
        frame.get_by_role('button',name='Операции(Госструктуры)',exact=True).click()
        expect(frame.locator('.report h2')).to_have_text('Операции(Госструктуры) · Организация_C001')
        svg=frame.evaluate("""()=>{
          const svg=document.querySelector('.histogram svg'),before=svg.outerHTML,count=svg.childNodes.length;
          const node=__r2CashDefaults.ns('g');
          const result={namespace:node.namespaceURI,tag:node.localName,attrs:node.attributes.length,children:node.childNodes.length,
            appended:svg.lastChild===node&&svg.childNodes.length===count+1};node.remove();
          return {...result,restored:svg.outerHTML===before};
        }""")
        assert svg=={'namespace':'http://www.w3.org/2000/svg','tag':'g','attrs':0,'children':0,'appended':True,'restored':True}
        frame.get_by_role('button',name='Справочники',exact=True).click()
        frame.locator('.dict-nav').get_by_role('button',name='Госструктуры',exact=True).click()
        expect(frame.locator('#cash-content .ledger')).to_have_count(1)
        form=frame.evaluate("""()=>{
          const a=document.createElement('div'),b=document.createElement('div'),d=__r2CashFixture.doc;
          __r2CashDefaults.row(a,d);__r2CashDefaults.row(b,d,null);
          return {same:a.innerHTML===b.innerHTML,heading:a.querySelector('h2').textContent,
            name:a.querySelector('[name=name]').value,required:a.querySelector('[name=name]').required,
            extra:a.querySelector('[name=extra]').value,buttons:Array.from(a.querySelectorAll('button'),x=>x.textContent),
            errors:a.querySelector('.form-error').textContent,association:a.querySelector('[name=documentAlias]')!==null,
            detached:!a.isConnected&&!b.isConnected};
        }""")
        assert form=={'same':True,'heading':'Новая запись справочника','name':'','required':True,'extra':'[]',
                      'buttons':['Добавить запись','Отмена'],'errors':'','association':False,'detached':True}
        assert frame.evaluate('()=>__r2CashFixture.unchanged()&&__r2CashFixture.writes.length===0&&__r2CashFixture.rejections.length===0')
        assert source_path.read_text('utf8')==source and not errors,errors
        print('R2-02ah CASH PRIVATE DEFAULT ARGUMENTS / EXACT SVG AND FORM / ZERO WRITES PASS',flush=True)
    finally:page.close()

def cash_report_witness(frame):
    # Independent integer oracle over raw public synthetic fixture, not calculateReport.
    import subprocess
    from datetime import date
    fixture=json.loads(subprocess.check_output(['node','examples/cash/synthetic-pages.cjs'],cwd=ROOT))
    assert fixture['sourceSha256']==json.loads((ROOT/'examples/cash/pages-approval.json').read_text())['fixtureSha256']
    def button(name):return frame.get_by_role('button',name=name,exact=True)
    def money(n):return ('-' if n<0 else '')+format(abs(n)//100,',').replace(',','\u00a0')+','+str(abs(n)%100).zfill(2)+' ₽'
    def serial(s):return (date.fromisoformat(s)-date(1899,12,30)).days
    def check_ledger(rows):
        inc=sum(r['amount']*100 for r in rows if r['toType']=='Фонд')
        out=sum(r['amount']*100 for r in rows if r['fromType']=='Фонд')
        expect(frame.locator('.ledger tbody tr')).to_have_count(len(rows))
        assert frame.locator('.metric strong').all_text_contents()==[money(inc),money(out),money(inc-out),str(len(rows))]
    def set_date(index,value):
        frame.locator('input[type=date]').nth(index).evaluate('(e,v)=>{e.value=v;e.dispatchEvent(new Event("change",{bubbles:true}));}',value)
    def choose_mode(value):frame.locator('.controls select').filter(has=frame.locator('option[value="Нарастающий"]')).select_option(value)
    check_ledger(fixture['entries'])
    search=frame.get_by_placeholder('Поиск в транзакциях');search.fill('Учебная операция №0001');search.press('Tab');check_ledger(fixture['entries'][:1])
    search=frame.get_by_placeholder('Поиск в транзакциях');search.fill('no-synthetic-match');search.press('Tab');check_ledger([])
    search=frame.get_by_placeholder('Поиск в транзакциях');search.fill('');search.press('Tab')
    set_date(0,'2026-03-01');set_date(1,'2026-03-31')
    lo,hi=serial('2026-03-01'),serial('2026-03-31')
    check_ledger([r for r in fixture['entries'] if lo<=r['date']<=hi])
    choose_mode('Нарастающий');check_ledger([r for r in fixture['entries'] if r['date']<=hi])
    choose_mode('По периоду')
    reports=[('Операции(ТипСущности)','Фонд','entityType','Типы Транзакций'),('Операции(Фонд)','Фонд_F011','entity','Типы Транзакций'),('Операции(Участник)','Участник_A003','entity','Типы Транзакций'),('Операции(Поставщик)','Поставщик_B012','entity','Типы Транзакций'),('Операции(Госструктуры)','Организация_C001','entity','Типы Транзакций'),('Участники(Фонд)','Фонд_F002','participants','Участники')]
    def check_report(tab,selector,mode,dictionary,lower,upper):
        categories=[row[0] for row in fixture['dictionaries'][dictionary][1:]]
        values={name:[0,0] for name in categories}
        for r in fixture['entries']:
            if not lower<=r['date']<=upper or r['dd']!='Да':continue
            n=r['amount']*100
            if mode=='participants':
                if r['to']==selector and r['fromType']=='Участник':values[r['from']][0]+=n
                if r['from']==selector and r['toType']=='Участник':values[r['to']][1]+=n
            elif mode=='entityType':
                if r['toType']==selector:values[r['type']][0]+=n
                if r['fromType']==selector:values[r['type']][1]+=n
            else:
                if r['to']==selector:values[r['type']][0]+=n
                if r['from']==selector:values[r['type']][1]+=n
        inc=sum(x[0] for x in values.values());out=sum(x[1] for x in values.values())
        expected=[['ИТОГО',money(inc),money(out),money(inc-out)]]+[[name,money(a),money(b),money(a-b)] for name,(a,b) in values.items()]
        expect(frame.locator('.report h2')).to_have_text(tab+' · '+selector)
        actual=frame.locator('.report tbody tr').evaluate_all('(rs)=>rs.map(r=>Array.from(r.cells,c=>c.textContent))')
        assert actual==expected,(tab,selector,actual,expected)
        assert frame.locator('.histogram svg title').all_text_contents()==[name+': '+money(a-b) for name,(a,b) in values.items()]
        assert frame.locator('.histogram svg').get_attribute('aria-label')=='Гистограмма остатков '+tab
    for tab,selector,mode,dictionary in reports:
        button(tab).click();check_report(tab,selector,mode,dictionary,lo,hi)
    button('Операции(Фонд)').click()
    frame.locator('.controls select').first.select_option(label='Фонд_F001')
    check_report('Операции(Фонд)','Фонд_F001','entity','Типы Транзакций',lo,hi)
    choose_mode('Нарастающий');check_report('Операции(Фонд)','Фонд_F001','entity','Типы Транзакций',-10**9,hi)
    button('Транзакции').click();choose_mode('По периоду');set_date(0,'2026-01-01');set_date(1,'2026-12-31');check_ledger(fixture['entries'])
    print('R2-02g CASH SIX REPORTS, CATEGORY TOTALS, HISTOGRAMS, PERIOD AND SEARCH PASS',flush=True)

def cash_dictionary_witness(page,frame,accept_preview):
    def button(name):return frame.get_by_role('button',name=name,exact=True)
    def head():return page.locator('#head').evaluate('e=>e.value')
    def field(name):return frame.locator('.form [name="'+name+'"]')
    def reject(action,error):
        before=head()
        button(action).click()
        expect(frame.locator('.form-error')).to_contain_text(error)
        assert head()==before and page.locator('#tx-preview').count()==0
        expect(button(action)).to_be_enabled()
    def commit(action,success):
        before=head()
        button(action).click();accept_preview()
        expect(frame.locator('#cash-msg')).to_contain_text(success)
        assert head()!=before
        expect(frame.locator('.form')).to_have_count(0)
    # Verify the original transaction and edited fund through authenticated replay.
    row=read_value(page,'/transactions/rows/720')
    assert row['amountMinor']==1234 and 'amount' not in row and row['note']=='N3_CASH_CRUD_728193'
    assert row['n']==721 and row['dd']=='Да'
    funds=read_value(page,'/funds')
    ids=[k for k in funds['order'] if funds['entries'][k]['name']=='N3_CASH_FUND_UPDATED_728193']
    assert len(ids)==1 and funds['entries'][ids[0]]=={'id':ids[0],'name':'N3_CASH_FUND_UPDATED_728193','extra':[]}
    button('+ Справочник').click()
    field('alias').fill('bad/alias');field('title').fill('R2 projects')
    reject('Создать справочник','ID справочника:')
    field('alias').fill('r2projects');field('title').fill(' ')
    reject('Создать справочник','Укажите название')
    field('title').fill('R2 projects')
    for reserved in ('transactions','funds','entry'):
        field('alias').fill(reserved);reject('Создать справочник','ID справочника уже существует')
    field('alias').fill('r2projects')
    commit('Создать справочник','Справочник «R2 projects» создан')
    empty={'sourceSheet':'R2 projects','alias':'r2projects','entries':{},'order':[]}
    assert read_value(page,'/r2projects')==empty
    button('+ Запись').click()
    # R2 KEEP: a real input-boundary exception without a message. The
    # handler must report String(error), release the button and not write.
    field('name').evaluate("e=>Object.defineProperty(e,'value',{configurable:true,get(){throw new Error()}})")
    try:
        reject('Добавить запись','Error')
        expect(frame.locator('.form-error')).to_have_text('Error')
        expect(frame.locator('#cash-msg')).to_have_text('Error')
        expect(frame.locator('#cash-msg')).to_have_class('error')
    finally:field('name').evaluate("e=>{delete e.value}")
    field('name').fill(' ')
    reject('Добавить запись','Название не может быть пустым')
    field('name').fill(' R2 Alpha ')
    field('extra').fill('{')
    reject('Добавить запись','корректным JSON-массивом')
    field('extra').fill('{}')
    reject('Добавить запись','должны быть JSON-массивом')
    extra=[None,'',42,{'active':True}]
    field('extra').fill(json.dumps(extra))
    before=head()
    field('name').press('Enter');accept_preview()
    expect(frame.locator('#cash-msg')).to_contain_text('Добавлена запись')
    assert head()!=before
    key='r2projects-0001';record={'id':key,'name':'R2 Alpha','extra':extra}
    expected={**empty,'order':[key],'entries':{key:record}}
    assert read_value(page,'/r2projects')==expected
    button('+ Запись').click();field('name').fill(' r2 ALPHA ')
    reject('Добавить запись','уже есть запись с таким названием')
    before=head();button('Отмена').click()
    expect(frame.locator('.form')).to_have_count(0);assert head()==before
    frame.locator('tr',has_text='R2 Alpha').get_by_role('button',name='Изменить').click()
    field('name').fill('R2 Beta');field('extra').fill('')
    commit('Сохранить изменения','Изменена запись')
    expected['entries'][key]={'id':key,'name':'R2 Beta','extra':[]}
    assert read_value(page,'/r2projects')==expected
    # Exercise optional document association without introducing a dangling transaction reference.
    frame.locator('.dict-nav').get_by_role('button',name='Типы Сущностей',exact=True).click()
    original=read_value(page,'/entityTypes')
    button('+ Запись').click();field('name').fill('R2 Custom Type')
    field('documentAlias').select_option('r2projects')
    commit('Добавить запись','Добавлена запись')
    types=read_value(page,'/entityTypes');added=types['order'][-1]
    assert types['order']==original['order']+[added]
    assert types['entries']=={**original['entries'],added:{'id':added,'name':'R2 Custom Type','extra':[],'documentAlias':'r2projects'}}
    frame.locator('tr',has_text='R2 Custom Type').get_by_role('button',name='Изменить').click()
    field('documentAlias').select_option('')
    commit('Сохранить изменения','Изменена запись')
    del types['entries'][added]['documentAlias']
    assert read_value(page,'/entityTypes')==types
    print('R2-02j CASH DICTIONARY CREATE, VALIDATION, ENTER, EDIT, ASSOCIATION AND EXACT REPLAY PASS',flush=True)

def cash_focus_witness(page,frame,errors):
    # A single real pointer gesture, without Playwright locator-click retries
    # after blur has potentially replaced the intended click target.
    def button(name):return frame.get_by_role('button',name=name,exact=True)
    def one_click(target):
        target.scroll_into_view_if_needed()
        box=target.bounding_box()
        assert box and box['width']>0 and box['height']>0
        observation=target.evaluate_handle("""button=>{
            const trace=[],types=['pointerdown','mousedown','change','blur','focusout','pointerup','mouseup','click'];
            const listener=e=>trace.push({type:e.type,trusted:e.isTrusted,original:button.contains(e.target),
                connected:button.isConnected,target:e.target.tagName,text:(e.target.textContent||'').slice(0,40)});
            for(const type of types)document.addEventListener(type,listener,true);
            return {finish(){for(const type of types)document.removeEventListener(type,listener,true);
                return {trace,oldConnected:button.isConnected};}};
        }""")
        try:
            page.mouse.click(box['x']+box['width']/2,box['y']+box['height']/2)
            result=observation.evaluate('o=>o.finish()')
        finally:observation.dispose()
        assert any(e['type']=='pointerdown' and e['trusted'] and e['original'] for e in result['trace']),result
        return result
    def search(value):
        q=frame.get_by_placeholder('Поиск в транзакциях')
        q.fill(value)
        assert q.evaluate('e=>e===document.activeElement && e.value!==e.defaultValue')
        return q
    def active():return frame.locator('#cash-tabs button.active').text_content()
    before=page.locator('#head').evaluate('e=>e.value')
    n=len(errors)
    button('Транзакции').click()
    search('N3_CASH_CRUD_728193')
    tab_trace=one_click(button('Операции(Фонд)'))
    actual_tab=active()
    tab_errors=errors[n:]
    print('R2-02k FOCUS TAB',json.dumps({'active':actual_tab,'errors':tab_errors,**tab_trace},ensure_ascii=False),flush=True)
    # Reset for the independent second scenario, without counting this reset
    # as a successful first gesture.
    if active()!='Транзакции':button('Транзакции').click()
    q=frame.get_by_placeholder('Поиск в транзакциях')
    q.fill('');q.press('Tab')
    n=len(errors)
    search('N3_CASH_CRUD_728193')
    control_trace=one_click(button('+ Транзакция'))
    opened=frame.locator('.form').count()==1
    control_errors=errors[n:]
    print('R2-02k FOCUS CONTROL',json.dumps({'opened':opened,'errors':control_errors,**control_trace},ensure_ascii=False),flush=True)
    if opened:button('Отмена').click()
    q=frame.get_by_placeholder('Поиск в транзакциях')
    q.fill('');q.press('Tab')
    assert page.locator('#head').evaluate('e=>e.value')==before
    passed=actual_tab=='Операции(Фонд)' and opened and not tab_errors and not control_errors
    if passed:
        for observation in (tab_trace,control_trace):
            assert any(e['type']=='click' and e['trusted'] and e['original'] and e['connected'] for e in observation['trace']),observation
        print('R2-02k SINGLE GESTURE TAB AND CONTROL PASS',flush=True)
    return {'passed':passed,'active':actual_tab,'opened':opened,'tabErrors':tab_errors,'controlErrors':control_errors,'tabTrace':tab_trace,'controlTrace':control_trace}

def cash_control_identity_witness(page,frame,errors):
    # Result-only refresh must preserve the live controls and unsaved draft.
    def button(name):return frame.get_by_role('button',name=name,exact=True)
    def remember(locators):return [loc.evaluate_handle('e=>e') for loc in locators]
    def unchanged(handles):
        try:
            for handle in handles:assert handle.evaluate('e=>e.isConnected')
        finally:
            for handle in handles:handle.dispose()
    before=page.locator('#head').evaluate('e=>e.value')
    count=len(errors)
    button('+ Транзакция').click()
    amount=frame.locator('.form input[name=amount]')
    note=frame.locator('.form textarea')
    amount.fill('7.89');note.fill('R2 unsaved draft')
    q=frame.get_by_placeholder('Поиск в транзакциях')
    handles=remember([q,amount,note,button('Операции(Фонд)'),button('Записать транзакцию')])
    q.fill('N3_CASH_CRUD_728193');q.press('Tab')
    expect(frame.locator('.ledger tbody tr')).to_have_count(1)
    expect(frame.locator('.ledger tbody tr')).to_contain_text('12,34')
    unchanged(handles)
    period=frame.locator('.controls input[type=date]')
    start=period.first.input_value()
    mode=frame.locator('.controls select').filter(has=frame.locator('option[value="Нарастающий"]'))
    handles=remember([q,amount,note,period.first,period.nth(1),mode,button('Записать транзакцию')])
    period.first.fill('')
    expect(period.first).to_have_value('')
    expect(frame.locator('.ledger tbody tr')).to_have_count(1)
    period.first.fill(start)
    period.first.fill('2026-03-01')
    mode.select_option('Нарастающий')
    period.first.fill(start);mode.select_option('По периоду')
    unchanged(handles)
    expect(amount).to_have_value('7.89');expect(note).to_have_value('R2 unsaved draft')
    expect(frame.locator('.ledger tbody tr')).to_have_count(1)
    q.fill('');q.press('Tab')
    button('Отмена').click()
    expect(frame.locator('.ledger tbody tr')).to_have_count(721)
    button('Операции(Фонд)').click()
    subject=frame.locator('.controls select').first
    period=frame.locator('.controls input[type=date]')
    mode=frame.locator('.controls select').filter(has=frame.locator('option[value="Нарастающий"]'))
    handles=remember([subject,period.first,period.nth(1),mode,button('Транзакции')])
    subject.select_option(label='Фонд_F001')
    expect(frame.locator('.report h2')).to_have_text('Операции(Фонд) · Фонд_F001')
    period.first.fill('2026-03-01');mode.select_option('Нарастающий')
    period.first.fill(start);mode.select_option('По периоду')
    unchanged(handles)
    button('Транзакции').click()
    expect(frame.locator('.ledger tbody tr')).to_have_count(721)
    assert page.locator('#head').evaluate('e=>e.value')==before
    assert page.locator('#tx-preview').count()==0 and len(errors)==count
    print('R2-02k RESULT REFRESH CONTROL IDENTITY, DRAFT AND NO-WRITE PASS',flush=True)

def empty_shell_guard_witness(ctx,kind,tmp):
    # R2-02af: R1-approved direct calls in a disposable native test copy.
    # Expose only the two exact private functions; no replacement of their
    # bodies, no private-state writes, no coverage-counter manipulation.
    import re
    original=ROOT/'dist'/f'html_dbms.{kind}'
    source=original.read_text('utf8')
    anchor='init().catch(err);'
    hook="Object.defineProperty(globalThis,'__r2EmptyShell',{value:Object.freeze({syncUrl,renderEntry})});"
    assert source.count(anchor)==1 and '__r2EmptyShell' not in source
    fixture=Path(tmp)/f'empty-shell-guards.{kind}'
    fixture.write_text(source.replace(anchor,hook+'\n'+anchor),encoding='utf8')
    page=ctx.new_page();errors=[];dialogs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def dialog(d):dialogs.append(d.message);d.dismiss()
    page.on('dialog',dialog)
    def physical(name):
        target=Path(tmp)/f'empty-shell-guards-{name}.{kind}'
        with page.expect_download() as dl:page.locator('#save').click()
        dl.value.save_as(target)
        raw=target.read_text('utf8')
        return json.loads(re.search(r'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)[1])
    try:
        page.goto(fixture.as_uri())
        expect(page.locator('#status')).to_contain_text('Пустой или приватный контейнер')
        expect(page.locator('#current-root')).to_have_text('Не открыта')
        page.locator('#info-toggle').click()
        before=physical('before')
        assert before['head'] is None and before['records']=={}
        result=page.evaluate("""()=>{
          const get=id=>document.getElementById(id),host=get('entry-area'),field=get('head');
          const snapshot=()=>({field:field.value,root:get('current-root').textContent,
            report:get('validation-report').textContent,summary:get('store-summary').textContent,
            status:get('status').textContent,statusClass:get('status').className});
          const old=snapshot(),base=location.href,initialEmpty=host.childNodes.length===0;
          history.replaceState(null,'',base+'#head='+'A'.repeat(64));
          const installed=location.hash;
          globalThis.__r2EmptyShell.syncUrl();
          const afterSync=snapshot(),sameUrl=location.href===base;
          const sentinel=document.createTextNode('R2_EMPTY_SENTINEL');host.appendChild(sentinel);
          const hadSentinel=host.firstChild===sentinel;
          globalThis.__r2EmptyShell.renderEntry();
          return {old,afterSync,afterRender:snapshot(),initialEmpty,installed,sameUrl,hadSentinel,
            cleared:host.childNodes.length===0&&!sentinel.isConnected&&get('entry-area')===host,
            noSession:!document.querySelector('#entry-area iframe')};
        }""")
        assert result['installed']=='#head='+'A'*64 and result['sameUrl']
        assert result['initialEmpty'] and result['hadSentinel'] and result['cleared'] and result['noSession']
        assert result['old']==result['afterSync']==result['afterRender']
        assert result['old']['field']=='' and result['old']['root']=='Не открыта'
        assert physical('after')==before
        assert original.read_text('utf8')==source and not errors and not dialogs
        print('R2-02af EMPTY SHELL PRIVATE GUARDS / EXACT STORE PASS',kind,flush=True)
    finally:page.close()

def settled_core_delivery_witness(ctx,kind,tmp):
    # R2-02ag: hold only delivery of fulfilled, genuine core results to the
    # trusted shell. Preserve the frozen API surface and every result object.
    # No replacement replay, state writes, counter writes, or production edits.
    import re
    page=ctx.new_page();errors=[];dialogs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def dialog(d):dialogs.append(d.type);d.accept()
    page.on('dialog',dialog)
    page.add_init_script("""(()=>{
      Object.defineProperty(globalThis,'HTML_DBMS',{configurable:true,set(api){
        let pending=null;
        const arm=method=>{
          if(pending)throw Error('delivery gate already armed');
          let notify,release;
          const ready=new Promise(r=>notify=r),hold=new Promise(r=>release=r);
          pending={method,ready,hold,notify,release};return pending;
        };
        const wrap=method=>(...args)=>{
          if(!pending||pending.method!==method)return api[method](...args);
          const t=pending;pending=null;
          return api[method](...args).then(async v=>{
            t.result={status:v.status,head:v.head};
            if(method==='openDatabase'&&v.status==='complete')t.state=api.readState(args[0],args[1],'');
            t.notify();await t.hold;return v;
          });
        };
        const surface=Object.freeze({...api,openDatabase:wrap('openDatabase'),verifyDatabase:wrap('verifyDatabase')});
        Object.defineProperty(globalThis,'HTML_DBMS',{value:surface,writable:true,configurable:true,enumerable:true});
        Object.defineProperty(globalThis,'__r2SettledDelivery',{value:Object.freeze({arm})});
      }});
    })();""")
    def physical(name):
        dest=Path(tmp)/f'settled-delivery-{name}.{kind}'
        with page.expect_download() as dl:page.locator('#save').click()
        dl.value.save_as(dest)
        raw=dest.read_text('utf8')
        return dest,json.loads(re.search(r'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)[1])
    try:
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        expect(page.locator('#status')).to_contain_text('Пустой или приватный контейнер')
        page.locator('#info-toggle').click()
        page.locator('#new-db').click()
        expect(page.locator('#status')).to_have_text('Genesis создан.')
        g=page.locator('#head').evaluate('e=>e.value')
        original,before=physical('before');original_bytes=original.read_bytes()
        assert len(g)==64 and before['head']==g and len(before['records'])==1
        stale_open=page.evaluate("""async g=>{
          const get=id=>document.getElementById(id),field=get('head'),button=get('open-head');
          const report=get('validation-report'),status=get('status'),root=get('current-root');
          const gate=__r2SettledDelivery.arm('openDatabase');
          const old=button.onclick();
          try{
            await Promise.race([gate.ready,Promise.resolve(old).then(()=>{throw Error('open settled before delivery gate');})]);
            const unpublished=root.textContent==='Не открыта';
            field.value=g;await button.onclick();
            const node=report.firstChild,text=report.textContent,diagnostic=status.textContent,cls=status.className;
            gate.release();await old;
            return {result:gate.result,state:gate.state,unpublished,root:root.textContent,field:field.value,
                    report:JSON.parse(text),unchanged:node===report.firstChild&&text===report.textContent&&diagnostic===status.textContent&&cls===status.className};
          }finally{gate.release();}
        }""",g)
        assert stale_open['result']=={'status':'complete','head':g} and stale_open['state']=={'entry':None}
        assert stale_open['unpublished'] and stale_open['unchanged'] and stale_open['root']==stale_open['field']==g
        assert stale_open['report']['status']=='complete' and stale_open['report']['head']==g
        assert read_value(page)=={'entry':None}
        assert physical('after-open')[1]==before
        page.locator('#external').evaluate("""(e,p)=>{const dt=new DataTransfer();dt.items.add(new File([p.raw],p.name));e.files=dt.files;}""",{'raw':original_bytes.decode('utf8'),'name':original.name})
        for action in ('verify','verify-file'):
            outcome=page.evaluate("""async action=>{
              const get=id=>document.getElementById(id),field=get('head'),oldField=field.value;
              const report=get('validation-report'),status=get('status'),root=get('current-root');
              const gate=__r2SettledDelivery.arm('verifyDatabase'),node=report.firstChild,text=report.textContent;
              const diagnostic=status.textContent,cls=status.className,rootBefore=root.textContent;
              const operation=get(action).onclick();
              try{
                await Promise.race([gate.ready,Promise.resolve(operation).then(()=>{throw Error('verify settled before delivery gate');})]);
                field.value='bad';gate.release();await operation;
                const unchanged=node===report.firstChild&&text===report.textContent&&diagnostic===status.textContent&&cls===status.className&&root.textContent===rootBefore;
                field.value=oldField;await get(action).onclick();
                return {result:gate.result,unchanged,replaced:report.firstChild!==node,report:JSON.parse(report.textContent),root:root.textContent,field:field.value};
              }finally{gate.release();field.value=oldField;}
            }""",action)
            assert outcome['result']=={'status':'complete','head':g} and outcome['unchanged'] and outcome['replaced'],(action,outcome)
            assert outcome['report']['status']=='complete' and outcome['report']['head']==g and outcome['root']==outcome['field']==g
            assert read_value(page)=={'entry':None} and physical(action)[1]==before
        assert original.read_bytes()==original_bytes and dialogs==['confirm'] and not errors,errors
        print('R2-02ag FULFILLED STALE OPEN/INTERNAL/EXTERNAL VERIFY / EXACT STORE PASS',kind,flush=True)
    finally:page.close()

def shell_controls_witness(ctx,kind,tmp):
    # Isolated real container. Only the clipboard service boundary is fault-injected.
    page=ctx.new_page();errors=[];dialogs=[];choice={'accept':False}
    page.on('pageerror',lambda e:errors.append(str(e)))
    def dialog(d):
        dialogs.append({'type':d.type,'message':d.message,'default':d.default_value})
        if d.type=='confirm' and not choice['accept']:d.dismiss()
        else:d.accept()
    page.on('dialog',dialog)
    def click(id):page.locator('#'+id).click()
    def head():return page.locator('#head').evaluate('e=>e.value')
    def physical(path):
        import re
        raw=path.read_text('utf8')
        return json.loads(re.search(r'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)[1])
    def save(name):
        path=Path(tmp)/f'shell-{kind}-{name}.{kind}'
        with page.expect_download() as dl:click('save')
        dl.value.save_as(path)
        return path
    try:
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        expect(page.locator('#status')).to_contain_text('Пустой или приватный контейнер')
        click('info-toggle')
        empty=physical(save('empty'))
        assert empty['head'] is None and empty['records']=={}
        click('new-db')
        assert len(dialogs)==1 and dialogs[0]['type']=='confirm' and head()==''
        assert physical(save('cancelled'))==empty
        # R2-02ae: finish a real native encryption but invalidate only the
        # captured shell field before genesis returns. No core/stage substitution.
        choice['accept']=True
        stale=page.evaluate("""async()=>{
          const sub=crypto.subtle, original=sub.encrypt, own=Object.getOwnPropertyDescriptor(sub,'encrypt');
          const field=document.getElementById('head'), previous=field.value;
          let completed=0,bytes=0;
          sub.encrypt=async function(...args){
            const result=await original.apply(this,args);completed++;bytes=result.byteLength;
            field.value='bad';return result;
          };
          try{
            await document.getElementById('new-db').onclick();
            return {completed,bytes,field:field.value,root:document.getElementById('current-root').textContent,
                    status:document.getElementById('status').textContent};
          }finally{if(own)Object.defineProperty(sub,'encrypt',own);else delete sub.encrypt;field.value=previous;}
        }""")
        assert stale['completed']==1 and stale['bytes']>16 and stale['field']=='bad'
        assert stale['root']=='Не открыта' and stale['status']=='STALE_TRANSACTION: Контекст операции изменился'
        expect(page.locator('#status')).to_have_class('notice error')
        assert head()=='' and len(dialogs)==2 and dialogs[-1]['type']=='confirm'
        assert physical(save('stale-genesis'))==empty
        # The next real genesis must succeed, proving release of the stage lease.
        click('new-db')
        expect(page.locator('#status')).to_contain_text('Genesis создан.')
        g=head();assert len(g)==64 and read_value(page)=={'entry':None}
        before_path=save('before');before=physical(before_path)
        assert before['head']==g and len(before['records'])==1
        print('R2-02ae STALE GENESIS REFUSAL / EXACT EMPTY STORE / RETRY PASS',kind,flush=True)
        n=len(dialogs);click('new-db')
        expect(page.locator('#status')).to_contain_text('Genesis только в новом пустом контейнере')
        assert len(dialogs)==n and head()==g
        # Deterministic service boundary: no OS clipboard access or permission assumption.
        page.evaluate("""()=>{const state={mode:'success',calls:[]};window.__r2Copy=state;
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText(v){
              state.calls.push(v);if(state.mode==='reject')return Promise.reject(Error('R2 clipboard denied'));
              if(state.mode==='hold')return new Promise(r=>state.release=r);
              return Promise.resolve();
            }}});
        }""")
        expected=page.url.split('#')[0]+'#head='+g
        click('copy-head');page.wait_for_function('__r2Copy.calls.length===1')
        click('copy-link');page.wait_for_function('__r2Copy.calls.length===2')
        assert page.evaluate('__r2Copy.calls')==[g,expected] and len(dialogs)==n
        page.evaluate("__r2Copy.mode='reject'")
        click('copy-head');page.wait_for_function('__r2Copy.calls.length===3')
        assert dialogs[-1]=={'type':'prompt','message':'IDH','default':g}
        click('copy-link');page.wait_for_function('__r2Copy.calls.length===4')
        assert dialogs[-1]=={'type':'prompt','message':'Ссылка','default':expected}
        assert len(dialogs)==n+2 and page.evaluate('__r2Copy.calls')==[g,expected,g,expected]
        page.evaluate("__r2Copy.mode='hold'")
        click('copy-link');page.wait_for_function('typeof __r2Copy.release==="function"')
        click('copy-head')
        assert page.evaluate('__r2Copy.calls')==[g,expected,g,expected,expected]
        page.evaluate("async()=>{__r2Copy.mode='success';__r2Copy.release();await Promise.resolve();}")
        click('copy-head');page.wait_for_function('__r2Copy.calls.length===6')
        assert page.evaluate('__r2Copy.calls.at(-1)')==g
        page.locator('#head').fill('bad')
        click('copy-head');expect(page.locator('#status')).to_contain_text('Откройте выбранный IDH')
        assert page.evaluate('__r2Copy.calls.length')==6
        page.locator('#head').fill(g);click('open-head')
        expect(page.locator('#status')).to_contain_text('БД проверена и открыта.')
        with page.expect_file_chooser() as picker:click('import')
        picker.value.set_files(str(before_path))
        page.wait_for_function("document.getElementById('input-html').value==='' && document.getElementById('status').textContent.includes('БД проверена и открыта.')")
        assert head()==g and read_value(page)=={'entry':None}
        assert physical(save('after'))==before and not errors,errors
        print('R2-02m SHELL GENESIS CANCEL/REFUSAL, CLIPBOARD, BUSY, IMPORT AND EXACT STORE PASS',kind,flush=True)
    finally:page.close()

def sandbox_protocol_witness(ctx,tmp):
    # Controlled peer of the exact bootstrap, not the trusted production shell.
    # Real native sandbox, MessagePort and Blob-module loading; deliberate malformed
    # peer messages and synthetic pagehide exercise defensive protocol boundaries.
    page=ctx.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    path=Path(tmp)/'sandbox-protocol-host.html'
    path.write_text('<!doctype html><html><body></body></html>',encoding='utf8')
    bootstrap=(ROOT/'src/sandbox.js').read_text('utf8')
    def start():
        page.goto(path.as_uri())
        page.evaluate("""source=>{
          const f=document.createElement('iframe');f.setAttribute('sandbox','allow-scripts');
          const state=window.peer={received:[],ready:0,port:null};
          addEventListener('message',e=>{
            if(e.source!==f.contentWindow||e.data?.kind!=='html-dbms-ready'||e.ports.length!==1)return;
            state.ready++;state.port=e.ports[0];state.port.onmessage=e=>state.received.push(e.data);
          });
          f.srcdoc='<html><body><div id="app"></div><script>'+source.replace(/<\\/script/gi,'<\\\\/script')+'</'+'script></body></html>';
          document.body.appendChild(f);
        }""",bootstrap)
        page.wait_for_function('peer.ready===1 && peer.port!==null')
        frame=page.frames[1]
        assert page.locator('iframe').get_attribute('sandbox')=='allow-scripts'
        assert frame.evaluate("()=>{try{parent.document;return false}catch(e){return e.name==='SecurityError'}}")
        return frame
    def send(message):page.evaluate('m=>peer.port.postMessage(m)',message)
    def received():return page.evaluate('peer.received')
    def count(n):page.wait_for_function('n=>peer.received.length>=n',arg=n)
    try:
        frame=start()
        send(None);send('malformed scalar')
        source="""export async function main(api,host){
          const h=await api.getHead();const v=await api.read('/x');
          host.textContent=JSON.stringify([h,v]);
        }"""
        send({'kind':'html-dbms-start','source':source})
        count(1)
        assert received()==[{'kind':'html-dbms-rpc','id':1,'method':'getHead','payload':{}}]
        send({'kind':'html-dbms-start','source':"export function main(){throw Error('duplicate start executed')}"})
        send({'kind':'html-dbms-reply','id':999,'ok':True,'value':'orphan'})
        send({'kind':'html-dbms-reply','id':1,'ok':True,'value':'test-head'})
        count(3)
        messages=received()
        assert len(messages)==3
        assert {'kind':'html-dbms-ack','id':1} in messages[1:]
        assert {'kind':'html-dbms-rpc','id':2,'method':'read','payload':{'pointer':'/x'}} in messages[1:]
        send({'kind':'html-dbms-reply','id':2,'ok':True,'value':42})
        count(4);expect(frame.locator('#app')).to_have_text('["test-head",42]')
        assert received()[3]=={'kind':'html-dbms-ack','id':2}
        # Controlled lifecycle fault: invoke the real pagehide listener, not a claim
        # about delivery of pagehide during real cross-document navigation.
        frame.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))")
        count(5)
        assert received()[4]=={'kind':'html-dbms-revoke'}
        frame.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))")
        assert len(received())==5 and not errors,errors
        for source,name,error in [
            ('export const main=42','main','Не найден export main'),
            ("export function main(){throw 'R2 primitive rejection'}",'main','R2 primitive rejection')]:
            frame=start()
            send({'kind':'html-dbms-start','source':source,'exportName':name})
            count(1)
            assert received()==[{'kind':'html-dbms-error','error':error}]
            expect(frame.locator('#app')).to_have_text('Ошибка запуска entry: '+error)
            assert not errors,errors
        print('R2-02n SANDBOX CONTROLLED PEER INVALID/ORPHAN/DUPLICATE, DEFAULT EXPORT, ERROR AND PAGEHIDE PASS',flush=True)
    finally:page.close()

def handshake_witness(ctx,kind):
    # Hold the first real ready event at the host's native capture boundary.
    # No host listener, session, epoch or proof variable is assigned by the test.
    page=ctx.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    try:
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        entry={'type':'application/javascript','source':"export async function main(api,mount){mount.textContent=JSON.stringify([await api.getHead(),await api.read('/a')]);}"}
        root={'entry':entry,'a':7}
        create_database(page,json.dumps(root));close_editor(page)
        h=page.locator('#current-root').text_content()
        page.evaluate("""()=>{
          const state=window.__r2Handshake={held:null,good:0,wrong:0,starts:0};
          const native=MessagePort.prototype.postMessage;
          MessagePort.prototype.postMessage=function(m,...args){
            if(m?.kind==='html-dbms-start')state.starts++;
            return native.call(this,m,...args);
          };
          const capture=e=>{
            if(e.data?.kind!=='html-dbms-ready'||e.ports.length!==1||!e.isTrusted)return;
            if(!state.held){
              state.held={source:e.source,data:e.data,port:e.ports[0]};
              e.stopImmediatePropagation();return;
            }
            // These deliberately malformed synthetic boundary messages do not
            // replace the subsequent real ready event or its transferred port.
            const fake=new MessageChannel(),extra=new MessageChannel();
            const cases=[
              {source:e.source,data:{kind:'wrong-ready'},ports:[fake.port1]},
              {source:window,data:e.data,ports:[fake.port1]},
              {source:e.source,data:e.data,ports:[]},
              {source:e.source,data:e.data,ports:[fake.port1,extra.port1]},
              {source:state.held.source,data:state.held.data,ports:[state.held.port]}
            ];
            for(const init of cases){window.dispatchEvent(new MessageEvent('message',init));state.wrong++;}
            fake.port1.close();fake.port2.close();extra.port1.close();extra.port2.close();
            state.held.port.close();state.good++;
          };
          window.addEventListener('message',capture,true);
          state.cleanup=()=>{window.removeEventListener('message',capture,true);MessagePort.prototype.postMessage=native;if(state.held)state.held.port.close();};
        }""")
        page.locator('#launch-entry').click()
        page.wait_for_function('__r2Handshake.held!==null')
        expect(page.locator('#entry-area iframe')).to_have_count(1)
        assert page.evaluate('__r2Handshake.starts')==0
        # A normal open clears the pending handshake and authenticates the
        # same history. The old ready cannot launch an entry in the new frame.
        page.locator('#open-head').click()
        expect(page.locator('#status')).to_have_text('БД проверена и открыта.')
        expect(page.locator('#entry-area iframe')).to_have_count(0)
        expect(page.locator('#launch-entry')).to_be_visible()
        assert page.locator('#current-root').text_content()==h
        page.locator('#launch-entry').click()
        page.wait_for_function('__r2Handshake.good===1')
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1
        expect(children[0].locator('#app')).to_have_text(json.dumps([h,7],separators=(',',':')))
        assert page.evaluate('({wrong:__r2Handshake.wrong,starts:__r2Handshake.starts})')=={'wrong':5,'starts':1}
        assert page.locator('#current-root').text_content()==h
        assert read_value(page)==root
        assert not errors,errors
        print('R2-02z NATIVE READY HOLD / STALE AND INVALID READY REFUSAL / ONE SESSION PASS',kind,flush=True)
    finally:
        if not page.is_closed():
            page.evaluate("()=>{if(window.__r2Handshake)window.__r2Handshake.cleanup();}")
            page.close()

def iframe_load_witness(ctx,kind):
    # Observe the real first native load of each iframe. Then deliberately
    # dispatch a late load on the detached old element and a second load on
    # the current element. These last events are defensive boundary witnesses,
    # not a claim that a real navigation beats the bootstrap pagehide revoke.
    page=ctx.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    try:
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        entry={'type':'application/javascript','source':"export async function main(api,mount){const b=document.createElement('button');b.textContent='Read';b.onclick=async()=>{mount.querySelector('p').textContent=JSON.stringify([await api.getHead(),await api.read('/a')]);};mount.appendChild(b);mount.appendChild(document.createElement('p'));b.click();}"}
        root={'entry':entry,'a':29}
        create_database(page,json.dumps(root));close_editor(page)
        h=page.locator('#current-root').text_content()
        page.evaluate("""()=>{
          const s=window.__r2Loads={frames:[]};
          const capture=e=>{if(e.isTrusted&&e.target.localName==='iframe')s.frames.push(e.target);};
          document.addEventListener('load',capture,true);
          s.cleanup=()=>document.removeEventListener('load',capture,true);
        }""")
        expected=json.dumps([h,29],separators=(',',':'))
        def launch(count):
            page.locator('#launch-entry').click()
            page.wait_for_function('n=>__r2Loads.frames.length===n',arg=count)
            for _ in range(200):
                children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
                if len(children)==1:break
                page.wait_for_timeout(50)
            assert len(children)==1
            expect(children[0].locator('#app p')).to_have_text(expected)
            return children[0]
        launch(1)
        page.locator('#open-head').click()
        expect(page.locator('#status')).to_have_text('БД проверена и открыта.')
        expect(page.locator('#entry-area iframe')).to_have_count(0)
        child=launch(2)
        assert page.evaluate("""()=>{
          const [old,current]=__r2Loads.frames;
          return old!==current&&!old.isConnected&&current.isConnected;
        }""")
        page.evaluate("()=>__r2Loads.frames[0].dispatchEvent(new Event('load'))")
        expect(page.locator('#entry-area iframe')).to_have_count(1)
        child.locator('#app p').evaluate("e=>e.textContent=''")
        child.get_by_role('button',name='Read',exact=True).click()
        expect(child.locator('#app p')).to_have_text(expected)
        assert page.locator('#current-root').text_content()==h
        page.evaluate("()=>__r2Loads.frames[1].dispatchEvent(new Event('load'))")
        expect(page.locator('#entry-area iframe')).to_have_count(0)
        expect(page.locator('#launch-entry')).to_be_visible()
        assert page.locator('#current-root').text_content()==h
        assert read_value(page)==root
        assert not errors,errors
        print('R2-02ac NATIVE FIRST LOAD / SYNTHETIC LATE LOAD / CURRENT REVOKE PASS',kind,flush=True)
    finally:
        if not page.is_closed():
            page.evaluate("()=>{if(window.__r2Loads)window.__r2Loads.cleanup();}")
            page.close()

def export79_witness(ctx,kind):
    # Actual production host and sandbox; no private store hooks or test RPC in runtime.
    import re
    page=ctx.new_page();errors=[];downloads=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    page.on('download',lambda d:downloads.append(d.suggested_filename))
    # Install fault injection before the bootstrap binds its native send.
    # Observe the actual pending Map; never clear it or synthesize RPC replies.
    page.add_init_script("""(()=>{
      if(window===window.top)return;
      const Native=MessageChannel,post=MessagePort.prototype.postMessage,set=Map.prototype.set;
      const fault=window.__exportFault={enabled:false,blocked:0,forwarded:0,error:Error('EXPORT79_SEND_FAULT'),pending:null};
      window.MessageChannel=class extends Native{constructor(...a){super(...a);window.__exportRaw=this.port1;}};
      Map.prototype.set=function(k,v){if(typeof k==='number'&&typeof v?.resolve==='function'&&typeof v?.reject==='function')fault.pending=this;return set.call(this,k,v);};
      MessagePort.prototype.postMessage=function(m,...a){
        if(m?.kind==='html-dbms-rpc'&&m.method==='exportJson'){
          if(fault.enabled){fault.blocked++;throw fault.error;}
          fault.forwarded++;
        }
        return post.call(this,m,...a);
      };
    })()""")
    try:
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        source="""export function main(api,mount){window.__exportApi=api;const b=document.createElement('button');b.id='direct';b.textContent='direct';b.onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['null'],{type:'application/json'}));a.download='direct.json';mount.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);};mount.appendChild(b);}"""
        root={'entry':{'type':'application/javascript','source':source},'projects':{'P1':{'n':1.25},'P2':{'n':2}}}
        create_database(page,json.dumps(root));close_editor(page)
        h=page.locator('#current-root').text_content()
        def snapshot():
            with TemporaryDirectory(prefix='export79-store-') as tmp:
                with page.expect_download() as d:page.locator('#save').click()
                path=Path(tmp)/'copy.html';d.value.save_as(path)
                raw=path.read_text('utf8')
                assert 'id="json-export-preview"' not in raw and 'EXPORT79_ONLY_PAYLOAD' not in raw
                return json.loads(re.search(r'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)[1])
        initial=snapshot()
        page.evaluate("""()=>{const native=MessagePort.prototype.postMessage;window.__exportReplies=[];MessagePort.prototype.postMessage=function(m,...a){const result=native.call(this,m,...a);if(m?.kind==='html-dbms-reply')__exportReplies.push(structuredClone(m));return result;};}""")
        def launch():
            page.locator('#launch-entry').click()
            expect(page.frame_locator('iframe').locator('#direct')).to_be_visible()
            assert page.locator('iframe').get_attribute('sandbox')=='allow-scripts'
            return page.frames[1]
        child=launch()
        n=len(downloads)
        child.locator('#direct').click();page.wait_for_timeout(350);assert len(downloads)==n
        def ask(text,name):
            child.evaluate("""a=>{const done=document.getElementById('app');delete done.dataset.exportDone;const record=v=>{window.__exportResult=v;done.dataset.exportDone='yes';};__exportApi.exportJson(...a).then(v=>record({ok:true,value:v}),e=>record({ok:false,error:e.message}));}""",[text,name])
        def result():
            expect(child.locator('#app')).to_have_attribute('data-export-done','yes')
            return child.evaluate('()=>window.__exportResult')
        def reject(text,name,reason):
            ask(text,name);r=result();assert not r['ok'] and reason in r['error'],r
            expect(page.locator('#json-export-preview')).to_have_count(0)
            assert len(downloads)==n
        # P2: valid export arguments, synchronous send failure, exact slot recovery.
        assert child.evaluate("()=>__exportApi.getHead()")==h
        replies=page.evaluate('__exportReplies.length')
        observed=child.evaluate("""async()=>{
          const s=window.__exportFault,initial=s.pending.size,errors=[],sizes=[];
          s.enabled=true;
          try{
            for(let i=0;i<9;i++){
              try{await __exportApi.exportJson('null','project.json');errors.push(false);}
              catch(e){errors.push(e===s.error);}
              sizes.push(s.pending.size);
            }
          }finally{s.enabled=false;}
          return {initial,errors,sizes,blocked:s.blocked,forwarded:s.forwarded};
        }""")
        assert observed=={'initial':0,'errors':[True]*9,'sizes':[0]*9,'blocked':9,'forwarded':0},observed
        assert page.evaluate('__exportReplies.length')==replies
        expect(page.locator('#json-export-preview')).to_have_count(0)
        assert len(downloads)==n
        assert child.evaluate("()=>__exportApi.getHead()")==h
        assert child.evaluate("()=>__exportFault.pending.size")==0
        print('HDBMS-43 RPC SEND FAULT 9/9 / EXACT PENDING RESTORED / SAME SESSION PASS',flush=True)
        reject(42,'project.json','Требуются')
        reject('null',42,'Требуются')
        reject('null','../project.json','Недопустимое')
        reject('null','CON.json','Недопустимое')
        reject('null','project.html','Недопустимое')
        reject('null','project.json\n','Недопустимое')
        reject('{"a":1,"a":2}','project.json','INVALID_JSON')
        reject('-0','project.json','INVALID_NUMBER')
        reject('\ufeffnull','project.json','INVALID_JSON')
        child.evaluate("""()=>{window.__exportRaw.postMessage({kind:'html-dbms-rpc',id:9123,method:'exportJson',payload:{text:'null',filename:'project.json',extra:true}});}""")
        page.wait_for_function('__exportReplies.some(r=>r.id===9123)')
        assert page.evaluate('__exportReplies.find(r=>r.id===9123).ok') is False
        for expr in ["'x'.repeat(8*1024*1024+1)","String.fromCharCode(34)+'я'.repeat(4*1024*1024)+String.fromCharCode(34)"]:
            child.evaluate("()=>{const done=document.getElementById('app');delete done.dataset.exportDone;const record=v=>{window.__exportResult=v;done.dataset.exportDone='yes';};__exportApi.exportJson("+expr+",'large.json').then(v=>record({ok:true}),e=>record({ok:false,error:e.message}));}")
            r=result();assert not r['ok'] and 'RESOURCE_LIMIT' in r['error'],r
        prefix='{"projects":{"P1":{"text":"'
        text=prefix+'a'*(4095-len(prefix))+'😀EXPORT79_ONLY_PAYLOAD","n":1.25}}}\n'
        ask(text,'project-P1.json');expect(page.locator('#json-export-preview')).to_be_visible()
        assert 'project-P1.json' in page.locator('#json-export-info').text_content()
        assert str(len(text.encode('utf8'))) in page.locator('#json-export-info').text_content()
        first=page.locator('#json-export-text').text_content()
        page.locator('#json-export-next').click();second=page.locator('#json-export-text').text_content()
        assert first+second==text
        page.locator('#json-export-prev').click();assert page.locator('#json-export-text').text_content()==first
        assert child.evaluate("()=>__exportApi.exportJson('null','other.json').catch(e=>e.message)")=='Операция уже выполняется'
        assert child.evaluate("()=>__exportApi.patch([{op:'add',path:'/bad',value:true}]).catch(e=>e.message)")=='Запись уже выполняется'
        assert child.evaluate("()=>__exportApi.getHead()")==h
        assert child.evaluate("()=>__exportApi.read('/projects')")==root['projects']
        old_yes=page.locator('#json-export-confirm').element_handle();old_no=page.locator('#json-export-cancel').element_handle()
        page.locator('#json-export-cancel').click();r=result();assert not r['ok'] and 'CANCELLED' in r['error']
        old_yes.evaluate('e=>e.onclick()');old_no.evaluate('e=>e.onclick()');old_yes.dispose();old_no.dispose()
        assert len(downloads)==n
        # A stale field without an input event is detected by guard at the host click.
        ask('null','stale.json');expect(page.locator('#json-export-preview')).to_be_visible()
        page.locator('#head').evaluate("e=>e.value='A'.repeat(64)")
        page.locator('#json-export-confirm').click();r=result();assert not r['ok'] and 'STALE_TRANSACTION' in r['error']
        page.locator('#head').evaluate('(e,h)=>e.value=h',h)
        assert len(downloads)==n
        # Simulated browser/DOM delivery faults exercise cleanup, not fake download success.
        page.evaluate("""()=>{const main=document.querySelector('main'),old=main.insertBefore;main.insertBefore=function(n,...a){if(n.id==='json-export-preview')throw Error('EXPORT79_DOM_FAULT');return old.call(this,n,...a);};window.__restoreExport=()=>{main.insertBefore=old;};}""")
        reject('null','fault.json','EXPORT79_DOM_FAULT');page.evaluate('__restoreExport()')
        ask('null','fault.json');expect(page.locator('#json-export-preview')).to_be_visible()
        page.evaluate("""()=>{const old=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download==='fault.json')throw Error('EXPORT79_ANCHOR_FAULT');return old.call(this);};window.__restoreExport=()=>{HTMLAnchorElement.prototype.click=old;};}""")
        page.locator('#json-export-confirm').click();r=result();assert not r['ok'] and 'EXPORT79_ANCHOR_FAULT' in r['error'];page.evaluate('__restoreExport()')
        assert len(downloads)==n
        ask(text,'project-P1.json');expect(page.locator('#json-export-preview')).to_be_visible()
        assert len(downloads)==n
        with page.expect_download() as dl:page.locator('#json-export-confirm').click()
        assert dl.value.suggested_filename=='project-P1.json' and dl.value.path().read_bytes()==text.encode('utf8')
        r=result();assert r=={'ok':True,'value':{'filename':'project-P1.json','bytes':len(text.encode('utf8')),'initiated':True}},r
        assert len(downloads)==n+1;n=len(downloads)
        # Revoke the real session while awaiting confirmation.
        ask('null','revoked.json');expect(page.locator('#json-export-preview')).to_be_visible()
        old_yes=page.locator('#json-export-confirm').element_handle()
        page.locator('#head').evaluate("e=>e.dispatchEvent(new Event('input',{bubbles:true}))")
        expect(page.locator('#json-export-preview')).to_have_count(0);expect(page.locator('iframe')).to_have_count(0)
        old_yes.evaluate('e=>e.onclick()');old_yes.dispose();assert len(downloads)==n
        page.locator('#open-head').click();expect(page.locator('#current-root')).to_have_text(h)
        child=launch();assert child.evaluate("()=>__exportApi.read('')")==root
        assert child.evaluate("()=>__exportApi.getHead()")==h
        assert snapshot()==initial
        assert not errors,errors
        print('HDBMS-43 EXACT DERIVED JSON / CANCEL / STALE / REVOKE / PHYSICAL STORE PASS',kind,flush=True)
    finally:page.close()

def raw_rpc_witness(ctx,kind):
    # Test-only capture of the actual bootstrap's native channel. The production
    # shell/bootstrap stay unchanged; the raw peer bypasses the public API limit.
    page=ctx.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    page.add_init_script("""(()=>{
      if(window===window.top)return;
      const Native=window.MessageChannel;
      window.MessageChannel=class extends Native{
        constructor(...args){super(...args);window.__r2RawPeer=this.port1;}
      };
    })()""")
    try:
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        entry={'type':'application/javascript','source':"export function main(api,mount){mount.textContent='raw-ready';}"}
        create_database(page,json.dumps({'entry':entry,'a':1}));close_editor(page)
        initial=page.locator('#current-root').text_content()
        # Exact physical envelopes, saved via the native UI, never a private
        # counter or store hook. Save is invoked only after RPC has settled.
        import re
        def snapshot():
            with TemporaryDirectory(prefix='rpc-burst-store-') as tmp:
                target=Path(tmp)/('store.'+kind)
                with page.expect_download() as dl:page.locator('#save').click()
                dl.value.save_as(target)
                raw=target.read_text('utf8')
                return json.loads(re.search(r'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)[1])
        genesis_store=snapshot()
        assert genesis_store['head']==initial and len(genesis_store['records'])==1
        # Observe delivery at the real host port; forward every message unchanged.
        page.evaluate("""()=>{
          const native=MessagePort.prototype.postMessage;window.__r2Replies=[];
          MessagePort.prototype.postMessage=function(m,...args){
            const result=native.call(this,m,...args);
            if(m?.kind==='html-dbms-reply')window.__r2Replies.push(structuredClone(m));
            return result;
          };
          window.__r2Restore=()=>{MessagePort.prototype.postMessage=native;};
        }""")
        page.locator('#launch-entry').click()
        expect(page.locator('#entry-area iframe')).to_have_count(1)
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1
        child=children[0]
        expect(child.locator('#app')).to_have_text('raw-ready')
        assert child.evaluate('window.__r2RawPeer instanceof MessagePort')
        def send(i,method,payload=None):
            m={'kind':'html-dbms-rpc','id':i,'method':method}
            if payload is not None:m['payload']=payload
            child.evaluate('m=>window.__r2RawPeer.postMessage(m)',m)
        def reply(i):
            page.wait_for_function('i=>__r2Replies.some(m=>m.id===i)',arg=i)
            matches=page.evaluate('i=>__r2Replies.filter(m=>m.id===i)',i)
            assert len(matches)==1
            return matches[0]
        send(9001,'getHead')
        assert reply(9001)=={'kind':'html-dbms-reply','id':9001,'ok':True,'value':initial}
        send(9002,'patch',{'operations':[{'op':'add','path':'/first','value':2}]})
        expect(page.locator('#tx-preview')).to_be_visible()
        assert page.locator('#current-root').text_content()==initial
        send(9003,'patch',{'operations':[{'op':'add','path':'/second','value':3}]})
        assert reply(9003)=={'kind':'html-dbms-reply','id':9003,'ok':False,'error':'Запись уже выполняется'}
        expect(page.locator('#tx-preview')).to_have_count(1)
        assert page.locator('#current-root').text_content()==initial
        # R2-02x: one raw native burst, not 128 sequential round trips.
        # This bypasses only bootstrap pending.size; never alter host pendingRpc,
        # busy, RPC replies, cryptography, scheduling, or stage/proof objects.
        def burst(start,h,root,active_id):
            requests=[];expected=[]
            for j in range(128):
                i=start+j
                if j%4==0:
                    m={'method':'getHead'}
                    answer={'ok':True,'value':h}
                elif j%4==1:
                    m={'method':'read','payload':{'pointer':'/a'}}
                    answer={'ok':True,'value':root['a']}
                elif j%4==2:
                    m={'method':'read','payload':{'pointer':''}}
                    answer={'ok':True,'value':root}
                else:
                    m={'method':'patch','payload':{'operations':[{'op':'add','path':'/forbidden-'+str(i),'value':i}]}}
                    answer={'ok':False,'error':'Запись уже выполняется'}
                requests.append({'kind':'html-dbms-rpc','id':i,**m})
                expected.append({'kind':'html-dbms-reply','id':i,**answer})
            candidate=page.locator('#tx-candidate').text_content()
            child.evaluate('ms=>{for(const m of ms)window.__r2RawPeer.postMessage(m);}',requests)
            page.wait_for_function('end=>__r2Replies.some(m=>m.id===end)',arg=start+127)
            actual=page.evaluate('start=>__r2Replies.filter(m=>m.id>=start&&m.id<start+128)',start)
            assert actual==expected
            assert not page.evaluate('i=>__r2Replies.some(m=>m.id===i)',active_id)
            expect(page.locator('#tx-preview')).to_have_count(1)
            assert page.locator('#tx-candidate').text_content()==candidate
            assert page.locator('#current-root').text_content()==h
        burst(10000,initial,{'entry':entry,'a':1},9002)
        page.locator('#tx-confirm').click()
        first=reply(9002)
        assert first['ok'] is True and first['value']['head']!=initial
        assert page.locator('#current-root').text_content()==first['value']['head']
        expect(page.locator('#entry-area iframe')).to_have_count(1)
        send(9004,'read',{'pointer':''})
        assert reply(9004)=={'kind':'html-dbms-reply','id':9004,'ok':True,'value':{'entry':entry,'a':1,'first':2}}
        committed_store=snapshot()
        assert len(committed_store['records'])==2
        assert all(committed_store['records'][k]==v for k,v in genesis_store['records'].items())
        # Cancel a second preview after another full burst: no write, no new
        # physical event. Its finally must release busy for the next patch.
        send(9006,'patch',{'operations':[{'op':'add','path':'/cancelled','value':True}]})
        expect(page.locator('#tx-preview')).to_be_visible()
        burst(11000,first['value']['head'],{'entry':entry,'a':1,'first':2},9006)
        page.locator('#tx-cancel').click()
        assert reply(9006)=={'kind':'html-dbms-reply','id':9006,'ok':False,'error':'Отменено'}
        expect(page.locator('#tx-preview')).to_have_count(0)
        assert snapshot()==committed_store
        # Raw ID is absent from bootstrap pending map: no ACK is emitted.
        # The host must deliver committed success and revoke on its own timer.
        send(9005,'patch',{'operations':[{'op':'replace','path':'/entry','value':None}]})
        expect(page.locator('#tx-preview')).to_be_visible()
        page.locator('#tx-confirm').click()
        second=reply(9005)
        assert second['ok'] is True and second['value']['head']!=first['value']['head']
        expect(page.locator('#entry-area iframe')).to_have_count(0,timeout=10000)
        assert page.locator('#current-root').text_content()==second['value']['head']
        assert read_value(page)=={'entry':None,'a':1,'first':2}
        final_store=snapshot()
        assert len(final_store['records'])==3
        assert all(final_store['records'][k]==v for k,v in committed_store['records'].items())
        # Reopen the two earlier IDHs through the real core, proving the
        # preserved slots still authenticate and materialize the exact roots.
        for h,root in [(initial,{'entry':entry,'a':1}),
                       (first['value']['head'],{'entry':entry,'a':1,'first':2})]:
            page.locator('#head').fill(h);page.locator('#open-head').click()
            expect(page.locator('#current-root')).to_have_text(h)
            assert read_value(page)==root
        assert snapshot()==final_store
        print('R2-02x HOST RPC BURST 2x128 / PREVIEW COMMIT-CANCEL / EXACT HISTORY PASS',kind,flush=True)
        assert not errors,errors
        print('R2-02w RAW RPC OMITTED PAYLOAD / BUSY REFUSAL / NO-ACK REVOKE PASS',kind,flush=True)
    finally:
        if not page.is_closed():
            page.evaluate("()=>{if(window.__r2Restore)window.__r2Restore();}")
            page.close()

def shell_recovery_witness(ctx,kind,tmp):
    # Real verified histories built using the trusted public core; no core fault seam.
    import re
    page=ctx.new_page();errors=[];dialogs=[];choice={'accept':False}
    page.on('pageerror',lambda e:errors.append(str(e)))
    def dialog(d):
        dialogs.append(d.message)
        if choice['accept']:d.accept()
        else:d.dismiss()
    page.on('dialog',dialog)
    def save(name):
        p=Path(tmp)/f'recovery-{kind}-{name}.{kind}'
        with page.expect_download() as dl:page.locator('#save').click()
        dl.value.save_as(p)
        raw=p.read_text('utf8')
        return json.loads(re.search(r'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)[1])
    try:
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        expect(page.locator('#status')).to_contain_text('Пустой или приватный контейнер')
        fixture=page.evaluate("""async()=>{
          const db=HTML_DBMS,s=db.newStore(),g=db.commit(s,(await db.genesis(s,{entry:null,a:1},{publish:true})).stage);
          const append=async(h,path,value,overwrite=false)=>db.commit(s,(await db.preparePatch(s,h,[{op:'add',path,value}],{timestamp:'2026-01-01T00:00:00.000Z'})).stage,{overwrite});
          const old=await append(g,'/old',2),tail=await append(old,'/tail',3);
          if((await db.openDatabase(s,g)).status!=='complete')throw Error('fixture genesis');
          const replacement=await append(g,'/new',4,true);
          return {g,old,tail,replacement,store:db.snapshot(s)};
        }""")
        g,old,tail,replacement=[fixture[x] for x in ('g','old','tail','replacement')]
        store=fixture['store']
        assert store['head']==tail and len(store['records'])==3
        assert old[:22]!=tail[:22] and old[:21]==replacement[:21] and old!=replacement
        packed=json.dumps(store,separators=(',',':'))
        path=Path(tmp)/f'recovery-input-{kind}.{kind}'
        path.write_text(re.sub(r'(<script id="db-store" type="application/json">)[\s\S]*?(</script>)',lambda m:m[1]+packed+m[2],(ROOT/'dist'/f'html_dbms.{kind}').read_text('utf8'),count=1),encoding='utf8')
        page.goto(path.as_uri())
        expect(page.locator('#status')).to_contain_text('broken:')
        page.locator('#validation-toggle').click()
        report=json.loads(page.locator('#validation-report').text_content())
        assert report['status']=='broken' and report['failedHead']==old and report['authenticatedDescendants']==1
        page.locator('#recovery-head').fill(g)
        page.locator('#recover').click()
        assert len(dialogs)==1 and 'Удалить только аутентифицированных' in dialogs[0]
        assert save('cancel')==store
        choice['accept']=True
        page.locator('#recover').click()
        expect(page.locator('#current-root')).to_have_text(g)
        expect(page.locator('#validation-report')).to_contain_text('"deleted"')
        # First 16 bytes of the IDH, independently encoded without core physicalId.
        import base64
        def slot(h):return base64.urlsafe_b64encode(base64.urlsafe_b64decode(h)[:16]).decode().rstrip('=')
        assert slot(old)==slot(replacement) and slot(tail)!=slot(old)
        actual=json.loads(page.locator('#validation-report').text_content())
        assert actual=={'head':g,'deleted':[slot(tail)],'keptInvalidSlot':slot(old)}
        expected=json.loads(json.dumps(store));expected['head']=g;del expected['records'][slot(tail)]
        assert save('recovered')==expected
        assert read_value(page)=={'entry':None,'a':1}
        page.locator('#head').fill(replacement);page.locator('#open-head').click()
        expect(page.locator('#current-root')).to_have_text(replacement)
        assert read_value(page)=={'entry':None,'a':1,'new':4}
        assert save('replacement')==expected and len(dialogs)==2 and not errors,errors
        print('R2-02o SHELL RECOVERY CANCEL, EXACT AUTHENTICATED TAIL REMOVAL AND REPLACEMENT REPLAY PASS',kind,flush=True)
    finally:page.close()

def cash_selector_witness(page,frame,accept_preview):
    def button(name):return frame.get_by_role('button',name=name,exact=True)
    def field(name):return frame.locator('.form [name="'+name+'"]')
    def head():return page.locator('#head').evaluate('e=>e.value')
    before=head()
    button('Транзакции').click()
    button('+ Транзакция').click()
    catalogs={alias:read_value(page,'/'+alias) for alias in ('entityTypes','suppliers','funds')}
    selector_mismatches=[]
    def options(name,catalog):
        d=catalogs[catalog]
        actual=field(name).locator('option').evaluate_all('(xs)=>xs.map(x=>[x.value,x.textContent])')
        assert actual==[[k,d['entries'][k]['name']] for k in d['order']]
        selection=field(name).evaluate('s=>({value:s.value,index:s.selectedIndex})')
        expected={'value':d['order'][0],'index':0}
        observation={'field':name,'catalog':catalog,'actual':selection,'expected':expected}
        print('R2-02p SELECTOR DEFAULT',json.dumps(observation,ensure_ascii=False),flush=True)
        if selection!=expected:selector_mismatches.append(observation)
    field('toTypeId').select_option(label='Поставщик')
    options('toId','suppliers')
    field('fromTypeId').select_option(label='Фонд')
    options('fromId','funds')
    # Change an ordinary dropdown, not its detached temporary replacement.
    field('toId').select_option(catalogs['suppliers']['order'][-1])
    field('fromId').select_option(catalogs['funds']['order'][-1])
    assert field('toId').input_value()==catalogs['suppliers']['order'][-1]
    assert field('fromId').input_value()==catalogs['funds']['order'][-1]
    assert head()==before
    # Controlled invalid DOM input, not a normally selectable user value.
    field('toId').evaluate("""s=>{const o=document.createElement('option');o.value='R2_DANGLING_ID';o.textContent='fault';s.appendChild(o);s.value=o.value;}""")
    field('amount').fill('12,34')
    button('Записать транзакцию').click()
    expect(frame.locator('.form-error')).to_contain_text('toId=R2_DANGLING_ID')
    assert page.locator('#tx-preview').count()==0 and head()==before
    button('Отмена').click()
    expect(frame.locator('.form')).to_have_count(0)
    button('Справочники').click()
    button('+ Справочник').click();expect(frame.locator('.form')).to_have_count(1)
    button('+ Справочник').click();expect(frame.locator('.form')).to_have_count(0)
    button('+ Справочник').click();field('alias').fill('r2cancel')
    button('Отмена').click();expect(frame.locator('.form')).to_have_count(0)
    button('+ Запись').click();expect(frame.locator('.form')).to_have_count(1)
    button('+ Запись').click();expect(frame.locator('.form')).to_have_count(0)
    assert head()==before and 'r2cancel' not in read_value(page)
    frame.locator('.dict-nav').get_by_role('button',name='Типы Сущностей',exact=True).click()
    original=read_value(page,'/entityTypes')
    key=next(k for k in original['order'] if original['entries'][k]['name']=='R2 Custom Type')
    assert 'documentAlias' not in original['entries'][key]
    frame.locator('tr',has_text='R2 Custom Type').get_by_role('button',name='Изменить').click()
    field('documentAlias').select_option('r2projects')
    old=head();button('Сохранить изменения').click();accept_preview()
    expect(frame.locator('#cash-msg')).to_contain_text('Изменена запись')
    assert head()!=old
    original['entries'][key]['documentAlias']='r2projects'
    assert read_value(page,'/entityTypes')==original
    print('R2-02p CASH OPTIONS, EXPLICIT SELECTION, CONTROLLED DANGLING ID, FORM TOGGLE AND ASSOCIATION UPDATE PASS',flush=True)
    return selector_mismatches

def cash_reload_commit_witness(page,frame,accept_preview):
    # Ordinary user selections in valid empty/nonempty catalogs, no forged option.
    from datetime import date
    def button(name):return frame.get_by_role('button',name=name,exact=True)
    def field(name):return frame.locator('.form [name="'+name+'"]')
    def head():return page.locator('#head').evaluate('e=>e.value')
    types=read_value(page,'/entityTypes')
    original_rows=read_value(page,'/transactions/rows')
    frame.locator('.dict-nav').get_by_role('button',name='Типы Сущностей',exact=True).click()
    button('+ Запись').click();field('name').fill('R2 Empty Type')
    field('documentAlias').select_option('r2raw')
    old=head();button('Добавить запись').click();accept_preview()
    expect(frame.locator('#cash-msg')).to_contain_text('Добавлена запись')
    assert head()!=old
    updated=read_value(page,'/entityTypes')
    key=updated['order'][-1]
    assert key not in types['entries'] and updated['order']==types['order']+[key]
    assert updated['entries']=={**types['entries'],key:{'id':key,'name':'R2 Empty Type','extra':[],'documentAlias':'r2raw'}}
    before=head()
    button('Транзакции').click();button('+ Транзакция').click()
    def exact_options(name,catalog):
        d=read_value(page,'/'+catalog)
        assert field(name).locator('option').evaluate_all('(xs)=>xs.map(x=>[x.value,x.textContent])')==[[k,d['entries'][k]['name']] for k in d['order']]
        expected={'value':d['order'][0] if d['order'] else '', 'index':0 if d['order'] else -1}
        assert field(name).evaluate('s=>({value:s.value,index:s.selectedIndex})')==expected
    recipient=field('toId').evaluate_handle('e=>e')
    source=field('fromId').evaluate_handle('e=>e')
    try:
        field('toTypeId').select_option(key);exact_options('toId','r2raw')
        field('fromTypeId').select_option(key);exact_options('fromId','r2raw')
        field('amount').fill('1,23')
        button('Записать транзакцию').click()
        expect(frame.locator('.form-error')).to_contain_text('toId=')
        assert head()==before and page.locator('#tx-preview').count()==0
        field('toTypeId').select_option(label='Поставщик');exact_options('toId','suppliers')
        button('Записать транзакцию').click()
        expect(frame.locator('.form-error')).to_contain_text('fromId=')
        assert head()==before and page.locator('#tx-preview').count()==0
        field('fromTypeId').select_option(label='Фонд');exact_options('fromId','funds')
        assert recipient.evaluate('e=>e.isConnected') and source.evaluate('e=>e.isConnected')
        note='R2_DEFAULT_RELOADED_IDS'
        frame.locator('.form textarea').fill(note)
        expected={'excelRow':None,'n':max(r['n'] for r in original_rows)+1,
                  'date':(date.fromisoformat(field('date').input_value())-date(1899,12,30)).days,
                  'amountMinor':123,'note':note}
        for name in ('toTypeId','toId','typeId','fromTypeId','fromId','dd'):
            expected[name]=field(name).input_value()
        assert expected['toId']=='su-0001' and expected['fromId']=='fu-0001'
        button('Записать транзакцию').click();accept_preview()
        expect(frame.locator('#cash-msg')).to_contain_text('Транзакция добавлена')
        assert head()!=before
        assert read_value(page,'/transactions/rows')==original_rows+[expected]
    finally:
        recipient.dispose();source.dispose()
    print('R2-02p LIVE SELECT IDENTITY, EMPTY CATALOG REFUSAL AND DEFAULT-ID EXACT COMMIT PASS',flush=True)

def help_private_witness(ctx,kind,tmp,original_template_max):
    # Separate disposable copy: read-only lexical observers, never shipped.
    # Match both the original and Istanbul-formatted script boundaries.
    import re
    source=(ROOT/'dist'/f'html_dbms.{kind}').read_text('utf8')
    def insert(pattern,code,after=False):
        nonlocal source
        matches=list(re.finditer(pattern,source,re.M));assert len(matches)==1,pattern
        m=matches[0];i=m.end() if after else m.start()
        source=source[:i]+'\n'+code+'\n'+source[i:]
    assert '__r2HelpState' not in source
    insert(r'^\s*globalThis\.HTML_DBMS\s*=\s*Object\.freeze\(', """globalThis.__r2HelpCore=s=>{
      const m=meta(s),p=m.proof,d=activeDraft(),v=activeView(),h=activeHistory(),a=stageLease?.deref(),c=compactLease?.deref();
      const dt=drafts.get(d),st=stages.get(a),ct=compactions.get(c);
      return {refs:[m,m.raw,m.head,m.rev,m.count,m.bytes,m.openSeq,p,p?.S,p?.D,p?.size,p?.counters,
        ...Object.values(p?.counters||{}),d,dt,dt?.X,dt?.ops,dt?.ops.length,dt?.work.work,v,views.get(v),h,histories.get(h),
        a,st,st?.proof,st?.preview,st?.sealed,c,ct,ct?.phase,ct?.data,ct?.info,ct?.expectedBytes,heavy],
        proof:!!p,draft:!!dt,stage:!!st,compact:ct?.phase||null,history:histories.has(h),expected:ct?.expectedBytes||null};
    };""")
    insert(r'function createJsonEditor\s*\(db,\s*\$,\s*element,\s*host\)\s*\{\s*[\'\"]use strict[\'\"];', """globalThis.__r2HelpEditor=()=>[ctx,view,root,selected,history,draft,mode,source,generation,working,clipboard,branch,offset,events,query,matches,anchor,selectedEvent,textEdit,known,known.size,pageNodes,pageNodes.length,documentNodes,documentNodes.length,trail,trail.length];""",True)
    insert(r'^\s*init\(\)\.catch\(err\);', """globalThis.__r2HelpState=()=>{const c=globalThis.__r2HelpCore(store),g=globalThis.__r2HelpGate;return {...c,
      refs:[...c.refs,...globalThis.__r2HelpEditor(),store,head,epoch,session,session?.port,frame,listener,busy,pendingRpc,pendingPreview,pendingPreview?.stage,pendingCompact,lastReport,exportTemplate,templateBytes,compactTemplateNodes,g?.calls,g?.lastBlob,location.hash,$('head').value],session:!!session};};
    globalThis.__r2HelpAdmission=async T=>{
      const max=db.LIMITS.containerBytes,base=db.storeInfo(db.newStore()).bytes,result=[];
      for(const delta of [-1,0,1]){
        const E=max+delta-T,L=E-base-55;
        let n=32*1024*1024;while(n%4===1||(L-n)%4===1)n++;
        const s=db.adoptStore({format:db.VERSION,head:null,records:{['A'.repeat(22)]:'A'.repeat(n),['B'+'A'.repeat(21)]:'A'.repeat(L-n)}});
        const actual=db.storeInfo(s).bytes;if(actual!==E)throw Error('Incorrect physical boundary');
        let code=null;try{checkSize(T+actual);}catch(e){code=e.code;}
        result.push({delta,actual,total:T+actual,code});
      }
      let reads=0,code=null;const file=new File([new Uint8Array(max+1)],'oversize.html');
      const original=file.arrayBuffer;file.arrayBuffer=function(){reads++;return original.call(this);};
      try{await containerText(file);}catch(e){code=e.code;}
      return {result,reads,code,max};
    };""")
    fixture=Path(tmp)/f'help-private-{kind}.{kind}';fixture.write_text(source,'utf8')
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    def same(trigger,flag=None,expected=True):
        old=page.evaluate_handle('()=>__r2HelpState()')
        try:
            if flag:assert old.evaluate('(s,k)=>s[k]',flag)==expected
            page.locator(trigger).click();expect(page.locator('#help-panel')).to_be_visible()
            assert page.evaluate('s=>{const t=__r2HelpState();return s.refs.length===t.refs.length&&s.refs.every((v,i)=>Object.is(v,t.refs[i]));}',old)
            page.locator('#help-close').click();expect(page.locator('#help-panel')).to_be_hidden()
            assert page.evaluate('s=>{const t=__r2HelpState();return s.refs.length===t.refs.length&&s.refs.every((v,i)=>Object.is(v,t.refs[i]));}',old)
            assert page.evaluate('document.activeElement.id')==trigger[1:]
        finally:old.dispose()
    try:
        page.goto(fixture.as_uri());expect(page.locator('#status')).to_contain_text('Пустой или приватный контейнер')
        same('#help-toggle','proof',False)
        entry={'type':'application/javascript','source':"export async function main(db,mount){mount.textContent='ready';mount.onclick=async()=>{try{await db.patch([{op:'add',path:'/rpc',value:true}]);mount.textContent='done'}catch(e){mount.textContent=e.message}}}"}
        create_database(page,json.dumps({'entry':entry,'a':1}));close_editor(page)
        g=page.locator('#current-root').text_content();same('#help-toggle','proof')
        page.evaluate("""()=>{const gate=globalThis.__r2HelpGate={calls:0,hold:false,entered:false};const sub=crypto.subtle;
          for(const k of ['digest','encrypt','decrypt']){const f=sub[k];sub[k]=async function(...args){gate.calls++;const out=await f.apply(this,args);
            if(k==='encrypt'&&gate.hold){gate.entered=true;await new Promise(r=>gate.release=r);gate.hold=false;}return out;};}
          const B=Blob;window.Blob=function(...args){const b=new B(...args);gate.lastBlob=b;return b;};
        }""")
        fill_patch(page,'[{"op":"replace","path":"/a","value":2}]');page.locator('#ed-append').click();expect(page.locator('#ed-apply')).to_be_enabled()
        page.locator('#ed-pointer').fill('/a');page.locator('#ed-read').click();expect(page.locator('#ed-exact')).to_be_visible()
        same('#ed-help','draft');page.locator('#ed-apply').click();expect(page.locator('#tx-preview')).to_be_visible()
        same('#tx-help','stage');page.locator('#tx-confirm').click();expect(page.locator('#tx-preview')).to_have_count(0);close_editor(page)
        h=page.locator('#current-root').text_content();assert h!=g and read_value(page,'/a')==2
        from browser_editor_helpers import open_editor
        open_editor(page,'history');same('#ed-help','history');close_editor(page)
        open_editor(page,'debug');same('#ed-help');close_editor(page)
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[f for f in page.frames if f!=page.main_frame and not f.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1,[(f.url,f.name) for f in page.frames]
        f=children[0];expect(f.locator('#app')).to_have_text('ready')
        same('#help-toggle','session');f.locator('#app').click();expect(page.locator('#tx-preview')).to_be_visible()
        same('#tx-help','stage');page.locator('#tx-cancel').click();expect(f.locator('#app')).to_contain_text('Отменено')
        assert page.locator('#current-root').text_content()==h
        f.locator('#app').click();expect(page.locator('#tx-preview')).to_be_visible();same('#tx-help','session')
        page.locator('#tx-confirm').click();expect(f.locator('#app')).to_have_text('done')
        assert read_value(page,'/rpc') is True
        page.locator('#head').fill(g);page.locator('#open-head').click();expect(page.locator('#current-root')).to_have_text(g)
        same('#help-toggle','proof');assert read_value(page,'/a')==1
        page.evaluate('__r2HelpGate.hold=true');page.locator('#compact').click();page.locator('#compact-private').click()
        page.wait_for_function('__r2HelpGate.entered');same('#help-toggle','compact','preparing')
        page.evaluate('__r2HelpGate.release()');expect(page.locator('#compact-confirm')).to_be_visible(timeout=20000)
        same('#help-toggle','compact','exported')
        assert page.evaluate('__r2HelpState().expected===__r2HelpGate.lastBlob.size')
        page.locator('#compact-cancel').click();expect(page.locator('#compact-preview')).to_have_count(0)
        page.wait_for_function('__r2HelpState().compact===null');assert read_value(page,'/a')==1
        # Actual canonical ciphertext strings in two orphan slots, not a
        # fabricated resource counter or a claim that the slots authenticate.
        # T is measured on the unmodified original container, not this probe.
        b=page.evaluate('T=>__r2HelpAdmission(T)',original_template_max)
        assert [x['total'] for x in b['result']]==[b['max']-1,b['max'],b['max']+1]
        assert [x['code'] for x in b['result']]==[None,None,'RESOURCE_LIMIT']
        assert b['reads']==0 and b['code']=='RESOURCE_LIMIT'
        assert not errors,errors
        print('R2 HELP PRIVATE IDENTITY / REAL PHYSICAL ADMISSION / NO OVERSIZE READ PASS',kind,json.dumps(b),flush=True)
    finally:page.close()

def help_shell_witness(ctx,kind,tmp):
    page=ctx.new_page();errors=[];dialogs=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:(dialogs.append(d.type),d.accept()))
    H=(ROOT/'src/architecture.txt').read_bytes().decode('utf8')+'\nЛИЦЕНЗИЯ (оригинал):\n'+(ROOT/'LICENSE').read_bytes().decode('utf8')
    def save(button,name):
        # Invoking the genuine command while the help overlays it tests export
        # isolation; it does not pretend the obscured button is clickable.
        with page.expect_download() as dl:page.locator(button).evaluate('e=>e.click()')
        dest=Path(tmp)/f'help-{name}-{kind}';dl.value.save_as(dest);return dest.read_bytes()
    def verify(raw,fmt,publication):
        result=page.evaluate("""({raw,fmt,H})=>{const d=new DOMParser().parseFromString(raw,'text/html'),n=d.querySelectorAll('#help-text'),p=d.getElementById('help-panel');return {exact:n.length===1&&n[0].textContent===H&&n[0].childNodes.length===1&&n[0].firstChild.nodeType===3,closed:p.hasAttribute('hidden'),error:!!d.querySelector('parsererror'),head:JSON.parse(d.getElementById('db-store').textContent).head};}""",{'raw':raw.decode('utf8'),'fmt':fmt,'H':H})
        assert result=={'exact':True,'closed':True,'error':False,'head':publication},result
        # Independent byte count from the actual serialized store payload.
        return page.evaluate("""({raw,fmt})=>new TextEncoder().encode(new DOMParser().parseFromString(raw,'text/html').getElementById('db-store').textContent).length""",{'raw':raw.decode('utf8'),'fmt':fmt})
    try:
        page.set_viewport_size({'width':360,'height':640});page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        expect(page.locator('#status')).to_contain_text('Пустой или приватный контейнер')
        assert page.evaluate('isSecureContext&&!!crypto.subtle')
        expect(page.locator('#help-panel')).to_be_hidden();assert page.locator('#help-text').text_content()==H
        page.locator('#help-toggle').focus();page.keyboard.press('Enter');expect(page.locator('#help-panel')).to_be_visible()
        assert page.evaluate('document.activeElement.id')=='help-close'
        assert page.locator('#help-text').evaluate('e=>e.scrollHeight>e.clientHeight&&e.scrollWidth<=e.clientWidth+1')
        page.locator('#help-close').click();assert page.evaluate('document.activeElement.id')=='help-toggle'
        help_roundtrip(page);empty=save('#save','empty');T=len(empty)-verify(empty,kind,None)
        empty_site=save('#publish-site','empty-site');Th=len(empty_site)-verify(empty_site,'html',None)
        page.set_viewport_size({'width':1440,'height':900});page.locator('#new-db').click();expect(page.locator('#status')).to_have_text('Genesis создан.')
        g=page.locator('#current-root').text_content();assert len(g)==64
        page.locator('#info-toggle').click();expect(page.locator('#publish-site')).to_be_visible()
        before=save('#save','before');assert len(before)==T+verify(before,kind,g)
        site=save('#publish-site','site-before');assert len(site)==Th+verify(site,'html',None)
        help_roundtrip(page);page.locator('#help-toggle').click();expect(page.locator('#help-panel')).to_be_visible()
        assert save('#save','during')==before and save('#publish-site','site-during')==site
        page.locator('#help-close').click();assert save('#save','after')==before and save('#publish-site','site-after')==site
        # Reopen the private HTML export from either original format by IDH.
        target=Path(tmp)/f'help-site-reopen-{kind}.html';target.write_bytes(site)
        other=ctx.new_page();other.on('pageerror',lambda e:errors.append(str(e)))
        try:
            other.goto(target.as_uri()+'#head='+g);expect(other.locator('#current-root')).to_have_text(g)
            help_roundtrip(other);assert read_value(other)=={'entry':None}
        finally:other.close()
        assert not errors,errors
        print('R2 HELP SHELL KEYBOARD/NARROW/EXACT TEXT/PRIVATE EXPORT PASS',kind,{'template':T,'htmlTemplate':Th},flush=True)
        return max(T,Th)
    finally:page.close()

with TemporaryDirectory(prefix='hdbms-n3-') as tmp,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True);network=[];probe_url='https://n31.invalid/replacement';probe_frames=[]
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) and r.url!=probe_url else None)
    ctx.route('http**/*',lambda r:r.abort())
    block_service_workers(ctx,network)
    def block_websocket(ws):
        network.append(ws.url);ws.close()
    ctx.route_web_socket('**/*',block_websocket)
    focus_failures=[];selector_failures=[]
    sandbox_protocol_witness(ctx,tmp)
    for kind in ('html',):
        template_max=help_shell_witness(ctx,kind,tmp)
        help_private_witness(ctx,kind,tmp,template_max)
        shell_controls_witness(ctx,kind,tmp)
        empty_shell_guard_witness(ctx,kind,tmp)
        settled_core_delivery_witness(ctx,kind,tmp)
        shell_recovery_witness(ctx,kind,tmp)
        raw_rpc_witness(ctx,kind)
        export79_witness(ctx,kind)
        handshake_witness(ctx,kind)
        iframe_load_witness(ctx,kind)
        page=ctx.new_page();errors=[];dialogs=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
        def probe(route):
            probe_frames.append(route.request.frame)
            route.fulfill(content_type='text/html',body='<script>const c=new MessageChannel();parent.postMessage({kind:"html-dbms-ready"},"*",[c.port2]);parent.postMessage({kind:"html-dbms-rpc",id:901,method:"patch",payload:{operations:[{op:"add",path:"/FORGED",value:true}]}},"*");</script>')
        page.route(probe_url,probe)
        def accept_preview():
            expect(page.locator('#tx-preview')).to_be_visible()
            assert page.locator('#tx-preview').get_attribute('role')=='dialog'
            page.locator('#tx-confirm').click()
            expect(page.locator('#tx-preview')).to_have_count(0)
            close_editor(page)
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri());page.wait_for_function('!!globalThis.HTML_DBMS')
        assert page.evaluate('isSecureContext && !!crypto.subtle && HTML_DBMS.VERSION==="HTML_DBMS/5"')
        # Direct trusted API witnesses, on the real uninstrumented container too.
        checks=page.evaluate(r"""()=>{
          const db=HTML_DBMS,code=f=>{try{f();return null}catch(e){return e.code}};
          const head='A'.repeat(64),envelope={format:db.VERSION,head:null,records:{}};
          return {mime:document.contentType,valid:db.validHead(head),invalid:[null,1,'',head+'A',head.slice(0,-1)+'+'].map(db.validHead),
            json:db.assertJson({a:[null,true,1.25,'😀']})===undefined,
            surrogate:code(()=>db.assertJson('\ud800')),number:code(()=>db.assertJson(-0)),
            store:db.validateStore(envelope),badStore:code(()=>db.validateStore({...envelope,extra:1})),
            privateExports:['packHead','unpackHead','rootId','successorId','measureOperations','writePhysical'].filter(k=>Object.hasOwn(db,k))};
        }""")
        assert checks['mime']=='text/html'
        assert checks['valid'] is True and checks['invalid']==[False]*5
        assert checks['json'] is True and checks['surrogate']=='INVALID_JSON' and checks['number']=='INVALID_NUMBER'
        assert checks['store']=={'count':0,'bytes':0} and checks['badStore']=='INVALID_RECORD'
        assert checks['privateExports']==[]
        create_database(page,'{"a":[1],"b":{"":null},"entry":null}')
        g=page.locator('#head').evaluate('e=>e.value')
        fill_patch(page,'[{"op":"add","path":"/a/-","value":2},{"op":"replace","path":"/b/","value":true}]')
        submit_patch(page);accept_preview();page.wait_for_function('g=>document.getElementById("head").value!==g && document.getElementById("head").value.length===64',arg=g)
        h=page.locator('#head').evaluate('e=>e.value');assert read_value(page)=={'a':[1,2],'b':{'':True},'entry':None}
        fill_patch(page,'[{"op":"add","path":"/bad","value":9007199254740993}]')
        submit_patch(page);page.wait_for_function("document.getElementById('status').textContent.includes('INVALID_NUMBER')")
        assert page.locator('#head').evaluate('e=>e.value')==h
        assert 'dictionaryPatch' in debug_value(page,close=False)
        with page.expect_download() as dl:save_current(page)
        saved=Path(tmp)/f'saved.{kind}';dl.value.save_as(saved)
        assert 'id="ed-tree" aria-label="Дерево JSON"></section>' in saved.read_text('utf8')
        other=ctx.new_page();other.on('dialog',lambda d:d.accept());other.goto(saved.as_uri());expect(other.locator('#current-root')).to_have_text(h)
        assert read_value(other)['a']==[1,2]
        other.locator('#head').fill(g);other.locator('#open-head').click();expect(other.locator('#current-root')).to_have_text(g)
        assert read_value(other)['a']==[1]
        other.close();assert not errors,errors
        # Native whole-DB sandbox, only four methods, denied direct access and explicit launch.
        code="export async function main(db,mount){let blocked=false;try{void parent.document}catch(e){blocked=true}let v=await db.read('/a');let r=await db.patch([{op:'add',path:'/a/-',value:3}]);mount.textContent=JSON.stringify({keys:Object.keys(db).sort(),blocked,v,head:r.head})}"
        fill_patch(page,json.dumps([{'op':'replace','path':'/entry','value':{'type':'application/javascript','source':code}}]))
        submit_patch(page);accept_preview();page.locator('#launch-entry').wait_for();assert page.locator('iframe').count()==0
        page.locator('#launch-entry').click();page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[f for f in page.frames if f!=page.main_frame and not f.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1,[(f.url,f.name) for f in page.frames]
        f=children[0]
        accept_preview()
        expect(f.locator('#app')).to_contain_text('blocked',timeout=20000)
        v=json.loads(f.locator('#app').inner_text());assert v['keys']==['exportJson','getHead','patch','read'] and v['blocked'] and v['v']==[1,2]
        assert read_value(page)['a']==[1,2,3]
        assert not errors,errors
        # Active WindowProxy is not the document-bound MessagePort.
        f.evaluate("""()=>parent.postMessage({kind:'html-dbms-rpc',id:900,method:'patch',payload:{operations:[{op:'add',path:'/FORGED',value:true}]}},'*')""")
        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        assert 'FORGED' not in read_value(page)
        # Delay actual Web Crypto during a write, then navigate that very iframe.
        def install_entry(code):
            fill_patch(page,json.dumps([{'op':'replace','path':'/entry','value':{'type':'application/javascript','source':code}}]))
            submit_patch(page);accept_preview()
            expect(page.locator('#launch-entry')).to_be_visible()
            page.locator('#launch-entry').click()
            page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
            for _ in range(200):
                children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
                if len(children)==1:break
                page.wait_for_timeout(50)
            assert len(children)==1
            expect(children[0].locator('#app')).to_have_text('ready')
            return children[0]
        # Actual sandbox API: eight concurrent requests, rejection of the ninth,
        # default root pointer, explicit head, and invalid pointer without writes.
        rpc=install_entry("export async function main(db,mount){mount.textContent='ready';mount.onclick=async()=>{const v=await Promise.allSettled(Array.from({length:9},()=>db.getHead()));const root=await db.read();let error=null;try{await db.read(7)}catch(e){error=e.message}mount.textContent=JSON.stringify({heads:v.map(x=>x.status==='fulfilled'?x.value:x.reason.message),a:root.a,error})}}")
        rpc_head=page.locator('#head').evaluate('e=>e.value')
        rpc.locator('#app').click()
        expect(rpc.locator('#app')).to_contain_text('"heads"')
        rpc_result=json.loads(rpc.locator('#app').text_content())
        assert rpc_result['heads'][:8]==[rpc_head]*8 and rpc_result['heads'][8]=='RESOURCE_LIMIT: RPC concurrency limit exceeded'
        assert rpc_result['a']==[1,2,3] and rpc_result['error']=='Pointer required'
        assert page.locator('#head').evaluate('e=>e.value')==rpc_head
        child=install_entry("export async function main(db,mount){mount.textContent='ready';mount.onclick=async()=>{try{const r=await db.patch([{op:'add',path:'/stale',value:true}]);mount.textContent=r.head}catch(e){mount.textContent=e.message}}}")
        before=page.locator('#head').evaluate('e=>e.value')
        page.evaluate("""()=>{const sub=crypto.subtle,original=sub.encrypt;window.gate={};sub.encrypt=async function(...args){const out=await original.apply(this,args);window.gate.entered=true;await new Promise(r=>window.gate.release=r);window.gate.returned=true;return out;};window.restoreEncrypt=()=>{sub.encrypt=original;};}""")
        child.locator('#app').click();page.wait_for_function('window.gate.entered')
        n=len(probe_frames)
        with page.expect_request(probe_url) as requested:
            child.evaluate("url=>{setTimeout(()=>location.replace(url),0)}",probe_url)
        assert requested.value.frame==child
        expect(page.locator('#entry-area iframe')).to_have_count(0)
        assert len(probe_frames)==n+1 and probe_frames[-1]==child
        # The replacement session can read the unchanged active head before the old promise finishes.
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        expect(children[0].locator('#app')).to_have_text('ready')
        page.evaluate('window.gate.release()');page.wait_for_function('window.gate.returned')
        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        page.evaluate('window.restoreEncrypt()')
        assert page.locator('#head').evaluate('e=>e.value')==before
        assert not {'stale','FORGED'} & read_value(page).keys()
        # Commit that removes the executable entry must resolve the genuine RPC before revocation.
        page.evaluate("""()=>{window.successHead=null;addEventListener('message',e=>{if(e.data?.kind==='n31-success')window.successHead=e.data.head;});}""")
        # Explicitly launch the replacement after applying it in the host.
        fill_patch(page,json.dumps([{'op':'replace','path':'/entry','value':{'type':'application/javascript','source':"export async function main(db,mount){mount.textContent='ready';mount.onclick=async()=>{const r=await db.patch([{op:'replace',path:'/entry',value:null}]);parent.postMessage({kind:'n31-success',head:r.head},'*')}}" }}]))
        submit_patch(page);accept_preview()
        page.wait_for_function("h=>document.getElementById('head').value!==h",arg=before)
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        expect(children[0].locator('#app')).to_have_text('ready')
        children[0].locator('#app').click();accept_preview()
        page.wait_for_function('window.successHead!==null')
        expect(page.locator('#entry-area iframe')).to_have_count(0)
        before=page.locator('#head').evaluate('e=>e.value')
        assert page.evaluate('window.successHead')==before and read_value(page)['entry'] is None
        # Fragment wins over published head; malformed fragment cannot fall back.
        page.evaluate('h=>location.hash="head="+h',g)
        expect(page.locator('#current-root')).to_have_text(g)
        page.evaluate('location.hash="head=bad"')
        expect(page.locator('#status')).to_contain_text('Некорректный IDH')
        page.evaluate('h=>location.hash="head="+h',before)
        expect(page.locator('#current-root')).to_have_text(before)
        import re
        def physical(path,fmt):
            raw=path.read_text('utf8')
            return json.loads(re.search(r'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)[1])
        def download(button,path):
            with page.expect_download() as dl:page.locator(button).click()
            dl.value.save_as(path)
        # Atomic resource refusal, followed by an ordinary successful write.
        fill_patch(page,json.dumps([{'op':'add','path':'/large','value':'x'*(1024*1024)}]))
        submit_patch(page);accept_preview()
        page.wait_for_function("h=>document.getElementById('head').value!==h",arg=before)
        before=page.locator('#head').evaluate('e=>e.value')
        fill_patch(page,json.dumps([{'op':'copy','from':'/large','path':'/amplify'+str(i)} for i in range(40)]))
        submit_patch(page)
        expect(page.locator('#status')).to_contain_text('RESOURCE_LIMIT')
        assert page.locator('#head').evaluate('e=>e.value')==before
        fill_patch(page,'[{"op":"remove","path":"/large"},{"op":"add","path":"/secret","value":"N3_PRIVATE_SENTINEL_728193"}]')
        submit_patch(page);accept_preview()
        assert read_value(page,'/secret')=='N3_PRIVATE_SENTINEL_728193'
        owner=Path(tmp)/f'owner.{kind}';site=Path(tmp)/f'private-{kind}.html';again=Path(tmp)/f'owner-again.{kind}'
        page.locator('#info-toggle').click();expect(page.locator('#publish-site')).to_be_visible()
        download('#save',owner);download('#publish-site',site);download('#save',again)
        full=physical(owner,kind);private=physical(site,'html')
        assert private['head'] is None and private['records']==full['records'] and physical(again,kind)==full
        assert 'N3_PRIVATE_SENTINEL_728193' not in owner.read_text('utf8') and 'N3_PRIVATE_SENTINEL_728193' not in site.read_text('utf8')
        # Import while an explicit historical fragment is present; never switch to the published head.
        page.evaluate('h=>location.hash="head="+h',g)
        expect(page.locator('#current-root')).to_have_text(g)
        page.locator('#input-html').evaluate("""(e,p)=>{const dt=new DataTransfer();dt.items.add(new File([p.raw],p.name));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""",{'raw':owner.read_text('utf8'),'name':owner.name})
        expect(page.locator('#status')).to_contain_text('БД проверена и открыта')
        page.wait_for_function("document.getElementById('input-html').files.length===0")
        assert page.evaluate('location.hash')=='#head='+g and page.locator('#current-root').text_content()==g
        # Stale detached verification must not publish after hashchange.
        page.locator('#validation-toggle').click()
        page.evaluate("""()=>{const sub=crypto.subtle,original=sub.decrypt;window.vgate={};sub.decrypt=async function(...args){const out=await original.apply(this,args);if(!window.vgate.entered){window.vgate.entered=true;await new Promise(r=>window.vgate.release=r);}return out;};window.restoreDecrypt=()=>{sub.decrypt=original;};}""")
        page.locator('#verify').click();page.wait_for_function('window.vgate.entered')
        page.evaluate('h=>location.hash="head="+h',full['head'])
        expect(page.locator('#current-root')).to_have_text('Не открыта')
        page.evaluate('window.vgate.release()')
        expect(page.locator('#current-root')).to_have_text(full['head'])
        page.evaluate('window.restoreDecrypt()')
        assert read_value(page)['secret']=='N3_PRIVATE_SENTINEL_728193'
        assert json.loads(page.locator('#validation-report').text_content())['head']==full['head']
        # Inert import, duplicate store rejection, non-container refusal.
        def upload(raw,name):
            page.locator('#input-html').evaluate("""(e,p)=>{const dt=new DataTransfer();dt.items.add(new File([p.raw],p.name));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""",{'raw':raw,'name':name})
            page.wait_for_function("document.getElementById('input-html').files.length===0")
        packed=json.dumps(full,separators=(',',':'))
        node='<script id="db-store" type="application/json">'+packed+'</script>'
        upload('<!doctype html><html><body><script>window.evil=true</script><img src="https://n31.invalid/evil">'+node+'</body></html>','inert.html')
        expect(page.locator('#status')).to_contain_text('БД проверена')
        assert page.evaluate('typeof window.evil')=='undefined' and page.locator('#db-store').text_content()==''
        upload('<html><body>'+node+'<template>'+node+'</template></body></html>','duplicate.html')
        expect(page.locator('#status')).to_contain_text('единственный')
        # Oversize is rejected before reading a File, without allocating a large fixture.
        page.evaluate("""()=>{const p=Blob.prototype,d=Object.getOwnPropertyDescriptor(p,'size'),original=p.arrayBuffer;window.sizeGate={read:false};Object.defineProperty(p,'size',{configurable:true,get:()=>HTML_DBMS.LIMITS.containerBytes+1});p.arrayBuffer=function(){window.sizeGate.read=true;return original.apply(this,arguments)};window.restoreSize=()=>{Object.defineProperty(p,'size',d);p.arrayBuffer=original;};}""")
        upload('<html></html>','oversize.html')
        expect(page.locator('#status')).to_contain_text('RESOURCE_LIMIT')
        assert not page.evaluate('window.sizeGate.read');page.evaluate('window.restoreSize()')
        assert page.locator('#current-root').text_content()==full['head']
        # Independent assertions for malformed container grammar and fatal UTF-8.
        for raw,name,message in [('not a container','not.html','Некорректный HTML контейнер'),
                                 ('<html><body><div id="db-store"></div></body></html>','bad-store.html','единственный')]:
            upload(raw,name);expect(page.locator('#status')).to_contain_text(message)
            assert page.locator('#current-root').text_content()==full['head']
        # Await the real async handler, including its finally/catch, not just file reset.
        utf8_error=page.evaluate("""async()=>{const e=document.getElementById('input-html'),dt=new DataTransfer(),bytes=new Uint8Array([255]);let message;try{new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch(x){message=x.message;}dt.items.add(new File([bytes],'utf8.html'));e.files=dt.files;await e.onchange();return message;}""")
        assert utf8_error
        expect(page.locator('#status')).to_have_class('notice error')
        expect(page.locator('#status')).to_have_text(utf8_error)
        assert page.locator('#current-root').text_content()==full['head']
        # Import no-selection, finite template inventory and foreign namespace.
        # Invoke the actual file-input handler with its native empty FileList.
        status_before=page.locator('#status').text_content()
        report_before=page.locator('#validation-report').text_content()
        assert page.locator('#input-html').evaluate('e=>e.files.length')==0
        await_empty=page.locator('#input-html').evaluate("async e=>{await e.onchange();return e.files.length;}")
        assert await_empty==0
        assert page.locator('#status').text_content()==status_before
        assert page.locator('#validation-report').text_content()==report_before
        assert page.locator('#current-root').text_content()==full['head']
        # Foreign SVG elements with the same local name have no template content.
        foreign='<html><body><svg><template></template></svg>'+node+'</body></html>'
        assert page.evaluate("""raw=>{const d=new DOMParser().parseFromString(raw,'text/html'),t=d.querySelector('template');return t.namespaceURI==='http://www.w3.org/2000/svg' && !t.content;}""",foreign)
        upload(foreign,'foreign-template.html')
        expect(page.locator('#status')).to_contain_text('БД проверена')
        assert page.locator('#current-root').text_content()==full['head']
        assert read_value(page,'/secret')=='N3_PRIVATE_SENTINEL_728193'
        # Exact boundary: 10,000 inert templates accepted; one more refused.
        for n in (10000,10001):
            upload('<html><body>'+node+'<template></template>'*n+'</body></html>',f'template-boundary-{n}.html')
            expect(page.locator('#status')).to_contain_text('БД проверена' if n==10000 else 'Слишком много вложенных template')
            assert page.locator('#current-root').text_content()==full['head']
            stable=Path(tmp)/f'template-boundary-{kind}-{n}.{kind}'
            download('#save',stable)
            assert physical(stable,kind)==full
        print('R2-02q EMPTY FILELIST, FOREIGN SVG TEMPLATE, 10000/10001 TEMPLATE BOUNDARY AND STORE EQUIVALENCE PASS',kind,flush=True)
        import48_run(page,ctx,tmp,full,physical,download,packed,network)
        # ANCHOR_MISSING is a thrown precondition, not a detached report status.
        # Successful verification replaces the report text node; refusal leaves it intact.
        def verify_action(button):
            return page.locator(button).evaluate("""async e=>{const report=document.getElementById('validation-report'),previous=report.firstChild;await e.onclick();return report.firstChild!==previous;}""")
        page.locator('#anchor').fill('A'*64)
        assert not verify_action('#verify-anchor')
        expect(page.locator('#status')).to_have_text('ANCHOR_MISSING: Anchor absent')
        page.locator('#anchor').fill(g)
        assert verify_action('#verify-anchor')
        assert json.loads(page.locator('#validation-report').text_content())['status']=='complete'
        assert not verify_action('#verify-file')
        expect(page.locator('#status')).to_have_text('Выберите файл')
        # The private external container has no published head, but contains the chain.
        page.locator('#external').evaluate("""(e,p)=>{const dt=new DataTransfer();dt.items.add(new File([p.raw],p.name));e.files=dt.files;}""",{'raw':site.read_text('utf8'),'name':site.name})
        assert verify_action('#verify-file')
        assert json.loads(page.locator('#validation-report').text_content())['head']==full['head']
        assert page.locator('#current-root').text_content()==full['head']
        stable=Path(tmp)/f'stable-{kind}.{kind}';download('#save',stable);assert physical(stable,kind)==full
        print('R2-02b TRUSTED API / SANDBOX / EXTERNAL VERIFY PASS',kind,flush=True)
        # R2-02r: external verification error and stale-context isolation.
        report_before=page.locator('#validation-report').text_content()
        page.locator('#head').fill('bad')
        assert not verify_action('#verify-file')
        expect(page.locator('#status')).to_have_text('INVALID_HEAD: Invalid IDH')
        assert page.locator('#validation-report').text_content()==report_before
        assert page.locator('#current-root').text_content()==full['head']
        page.locator('#head').fill(full['head'])
        # Gate a real native decrypt after completion, then invalidate only the
        # captured field. No replacement verifier, no synthetic success report.
        stale=page.evaluate("""async()=>{
          const sub=crypto.subtle, original=sub.decrypt;
          const field=document.getElementById('head'), previous=field.value;
          const report=document.getElementById('validation-report'), reportNode=report.firstChild;
          const status=document.getElementById('status'), statusText=status.textContent, statusClass=status.className;
          let notify,release,seen=false;
          const entered=new Promise(r=>notify=r), hold=new Promise(r=>release=r);
          sub.decrypt=async function(...args){
            const out=await original.apply(this,args);
            if(!seen){seen=true;notify();await hold;}
            return out;
          };
          try{
            const operation=document.getElementById('verify-file').onclick();
            await Promise.race([entered,Promise.resolve(operation).then(()=>{throw Error('external verification completed before native decrypt gate');})]);
            field.value='bad';release();await operation;
            return {seen,field:field.value,reportSame:report.firstChild===reportNode,
                    statusSame:status.textContent===statusText&&status.className===statusClass};
          }finally{release();sub.decrypt=original;field.value=previous;}
        }""")
        assert stale=={'seen':True,'field':'bad','reportSame':True,'statusSame':True}
        assert page.locator('#head').evaluate('e=>e.value')==full['head']
        assert page.locator('#current-root').text_content()==full['head']
        assert page.locator('#validation-report').text_content()==report_before
        assert read_value(page,'/secret')=='N3_PRIVATE_SENTINEL_728193'
        stable=Path(tmp)/f'external-stale-{kind}.{kind}'
        download('#save',stable);assert physical(stable,kind)==full
        print('R2-02r EXTERNAL INVALID IDH AND STALE CONTEXT / STORE ISOLATION PASS',kind,flush=True)
        # R2-02u: stale internal verification (actual native decrypt).
        report_before=page.locator('#validation-report').text_content()
        stale=page.evaluate("""async()=>{
          const sub=crypto.subtle, original=sub.decrypt;
          const field=document.getElementById('head'), previous=field.value;
          const report=document.getElementById('validation-report'), reportNode=report.firstChild;
          const status=document.getElementById('status'), statusText=status.textContent, statusClass=status.className;
          let notify,release,seen=false;
          const entered=new Promise(r=>notify=r), hold=new Promise(r=>release=r);
          sub.decrypt=async function(...args){
            const out=await original.apply(this,args);
            if(!seen){seen=true;notify();await hold;}
            return out;
          };
          try{
            const operation=document.getElementById('verify').onclick();
            await Promise.race([entered,Promise.resolve(operation).then(()=>{throw Error('internal verification completed before native decrypt gate');})]);
            field.value='bad';release();await operation;
            return {seen,field:field.value,reportSame:report.firstChild===reportNode,
                    statusSame:status.textContent===statusText&&status.className===statusClass};
          }finally{release();sub.decrypt=original;field.value=previous;}
        }""")
        assert stale=={'seen':True,'field':'bad','reportSame':True,'statusSame':True}
        assert page.locator('#current-root').text_content()==full['head']
        assert page.locator('#validation-report').text_content()==report_before
        assert read_value(page,'/secret')=='N3_PRIVATE_SENTINEL_728193'
        print('R2-02u STALE INTERNAL VERIFICATION ISOLATION PASS',kind,flush=True)
        # A missing initial slot produces broken/0, not a removable suffix.
        import base64
        def b64url(raw):return base64.urlsafe_b64encode(raw).decode('ascii').rstrip('=')
        missing_slot=next(raw for i in range(len(full['records'])+1)
                          if b64url(raw:=i.to_bytes(16,'big')) not in full['records'])
        missing=b64url(missing_slot+bytes(32))
        assert len(missing)==64 and b64url(missing_slot) not in full['records']
        before_dialogs=len(dialogs)
        page.locator('#head').evaluate('(e,v)=>{e.value=v;}',missing)
        page.locator('#recovery-head').fill(full['head'])
        page.locator('#recover').evaluate('e=>e.onclick()')
        expect(page.locator('#status')).to_have_text('RECOVERY_DENIED: Нет доказанного повреждённого хвоста: MISSING_RECORD')
        diagnosis=json.loads(page.locator('#validation-report').text_content())
        assert diagnosis=={'status':'broken','code':'MISSING_RECORD',
                           'message':'Missing physical slot '+b64url(missing_slot),
                           'sourceHead':missing,'failedHead':missing,'authenticatedDescendants':0}
        assert len(dialogs)==before_dialogs
        assert page.locator('#current-root').text_content()==full['head']
        page.locator('#head').evaluate('(e,v)=>{e.value=v;}',full['head'])
        assert read_value(page,'/secret')=='N3_PRIVATE_SENTINEL_728193'
        unchanged=Path(tmp)/f'no-recovery-tail-{kind}.{kind}'
        download('#save',unchanged);assert physical(unchanged,kind)==full
        assert verify_action('#verify')
        assert json.loads(page.locator('#validation-report').text_content())['head']==full['head']
        print('R2-02u ZERO AUTHENTICATED DESCENDANTS RECOVERY REFUSAL PASS',kind,flush=True)
        # R2-02v: complete recovery diagnosis has status, but no error code.
        before_dialogs=len(dialogs)
        page.locator('#recovery-head').fill(full['head'])
        page.locator('#recover').evaluate('e=>e.onclick()')
        expect(page.locator('#status')).to_have_text('RECOVERY_DENIED: Нет доказанного повреждённого хвоста: complete')
        diagnosis=json.loads(page.locator('#validation-report').text_content())
        assert diagnosis['status']=='complete' and diagnosis['head']==full['head'] and 'code' not in diagnosis
        assert len(dialogs)==before_dialogs
        assert page.locator('#current-root').text_content()==full['head']
        unchanged=Path(tmp)/f'complete-no-recovery-{kind}.{kind}'
        download('#save',unchanged);assert physical(unchanged,kind)==full
        print('R2-02v COMPLETE HISTORY RECOVERY REFUSAL PASS',kind,flush=True)
        # Current open error must surface, without deleting the physical store.
        page.locator('#head').evaluate("(e)=>{e.value='bad';}")
        page.locator('#open-head').evaluate('e=>e.onclick()')
        expect(page.locator('#status')).to_have_text('INVALID_HEAD: Invalid IDH')
        assert page.locator('#current-root').text_content()=='Не открыта'
        # Delay an actual successful AES-GCM operation in the old open, then
        # start a new open. Keep the second native decrypt gated long enough to
        # inspect the UI after the old open has settled.
        race=page.evaluate("""async heads=>{
          const sub=crypto.subtle, original=sub.decrypt;
          const field=document.getElementById('head'),button=document.getElementById('open-head');
          const report=document.getElementById('validation-report'),status=document.getElementById('status');
          const gates=Array.from({length:2},()=>{let entered,release;const ready=new Promise(r=>entered=r),hold=new Promise(r=>release=r);return {ready,entered,hold,release};});
          let count=0;
          sub.decrypt=async function(...args){
            const out=await original.apply(this,args);
            const gate=gates[count++];
            if(gate){gate.entered();await gate.hold;}
            return out;
          };
          try{
            field.value=heads[0];const first=button.onclick();
            await Promise.race([gates[0].ready,Promise.resolve(first).then(()=>{throw Error('old open completed before native decrypt gate');})]);
            field.value=heads[1];const second=button.onclick();
            const statusBefore=status.textContent,clsBefore=status.className,reportBefore=report.firstChild;
            gates[0].release();
            await first;
            await Promise.race([gates[1].ready,Promise.resolve(second).then(()=>{throw Error('new open completed before native decrypt gate');})]);
            const intermediate={root:document.getElementById('current-root').textContent,field:field.value,
                                unchangedStatus:status.textContent===statusBefore&&status.className===clsBefore,
                                unchangedReport:report.firstChild===reportBefore};
            gates[1].release();await second;
            return {intermediate,count,root:document.getElementById('current-root').textContent,field:field.value,
                    report:JSON.parse(report.textContent)};
          }finally{for(const gate of gates)gate.release();sub.decrypt=original;}
        }""",[g,full['head']])
        assert race['intermediate']=={'root':'Не открыта','field':full['head'],'unchangedStatus':True,'unchangedReport':True}
        assert race['count']>=2 and race['root']==race['field']==full['head']
        assert race['report']['status']=='complete' and race['report']['head']==full['head']
        expect(page.locator('#status')).to_have_text('БД проверена и открыта.')
        assert read_value(page,'/secret')=='N3_PRIVATE_SENTINEL_728193'
        unchanged=Path(tmp)/f'competing-opens-{kind}.{kind}'
        download('#save',unchanged);assert physical(unchanged,kind)==full
        print('R2-02v CURRENT OPEN ERROR / STALE OPEN ISOLATION PASS',kind,flush=True)
        # An independent native GCM event with valid address/hash and impossible U is limited, not broken.
        bad=page.evaluate(r"""async data=>{
          const b64=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
          const p=Uint8Array.from(atob(data.head.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
          const M=new Uint8Array(78);M[0]=1;M.set(p,1);M.set(new TextEncoder().encode('2026-01-01T00:00:00.000Z'),49);new DataView(M.buffer).setUint32(74,0xffffffff);
          const H=new Uint8Array(await crypto.subtle.digest('SHA-256',M)),id=new Uint8Array(await crypto.subtle.digest('SHA-256',p)).slice(0,16);
          const key=await crypto.subtle.importKey('raw',H,'AES-GCM',false,['encrypt']),ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:id.slice(0,12),tagLength:128},key,M));
          const head=new Uint8Array(48);head.set(id);head.set(H,16);data.records[b64(id)]=b64(ct);data.head=b64(head);return data;
        }""",full)
        def fixture_file(data,name):
            packed=json.dumps(data,separators=(',',':'))
            path=Path(tmp)/f'{name}-{kind}.{kind}'
            path.write_text(re.sub(r'(<script id="db-store" type="application/json">)[\s\S]*?(</script>)',lambda m:m[1]+packed+m[2],(ROOT/'dist'/f'html_dbms.{kind}').read_text('utf8'),count=1),encoding='utf8')
            return path
        limited=fixture_file(bad,'limited')
        page.goto(limited.as_uri());expect(page.locator('#status')).to_contain_text('limited: RESOURCE_LIMIT')
        assert page.locator('#launch-entry').count()==0 and page.locator('#entry-area iframe').count()==0
        page.locator('#validation-toggle').click();expect(page.locator('#validation-report')).to_contain_text('"status": "limited"')
        page.locator('#recovery-head').fill(full['head']);before_dialogs=len(dialogs)
        page.locator('#recover').click();expect(page.locator('#status')).to_contain_text('RECOVERY_DENIED')
        assert len(dialogs)==before_dialogs
        limited_saved=Path(tmp)/f'limited-saved-{kind}.{kind}';download('#save',limited_saved);assert physical(limited_saved,kind)==bad
        page.locator('#head').fill(full['head']);page.locator('#open-head').click();expect(page.locator('#current-root')).to_have_text(full['head'])
        print('N3.1 NATIVE RESOURCE/INERT IMPORT PASS',kind,flush=True)
        # Approved synthetic cash, actual browser RPC and UI, native crypto.
        import os
        if kind=='html' and os.environ.get('HDBMS_CASH_DEMO'):
            cashpath=Path(os.environ['HDBMS_CASH_DEMO']).resolve(strict=True)
        else:
            import subprocess
            cash=json.loads(subprocess.check_output(['node','-e',"""const {syntheticFixture}=require('./examples/cash/synthetic-pages.cjs'),{createModel}=require('./examples/cash/import-model.cjs'),{entrySource}=require('./examples/cash/entry-source.cjs');const f=syntheticFixture();require('assert/strict').equal(f.sourceSha256,require('./examples/cash/pages-approval.json').fixtureSha256);const {transactions,catalogs}=createModel(f);process.stdout.write(JSON.stringify({entry:{type:'application/javascript',source:entrySource()},transactions,...catalogs}));"""],cwd=ROOT))
            fixture=page.evaluate("""async S=>{const db=HTML_DBMS,s=db.newStore(),r=await db.genesis(s,S,{publish:true});db.commit(s,r.stage);return db.snapshot(s)}""",cash)
            packed=json.dumps(fixture,separators=(',',':'))
            cashpath=Path(tmp)/f'cash-{kind}.{kind}'
            cashpath.write_text(re.sub(r'(<script id="db-store" type="application/json">)[\s\S]*?(</script>)',lambda m:m[1]+packed+m[2],(ROOT/'dist'/f'html_dbms.{kind}').read_text('utf8'),count=1),encoding='utf8')
        page.goto(cashpath.as_uri());page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        cf=children[0]
        expect(cf.locator('#cash-count')).to_contain_text('720')
        cash_before=page.locator('#head').evaluate('e=>e.value')
        cash_report_witness(cf)
        assert page.locator('#head').evaluate('e=>e.value')==cash_before
        # Invalid amount and cancel are observable no-write outcomes.
        cf.get_by_role('button',name='+ Транзакция',exact=True).click()
        cf.locator('input[name="amount"]').fill('1.001')
        cf.get_by_role('button',name='Записать транзакцию').click()
        expect(cf.locator('.form-error')).to_contain_text('Некорректная сумма')
        assert page.locator('#tx-preview').count()==0 and page.locator('#head').evaluate('e=>e.value')==cash_before
        cf.get_by_role('button',name='Отмена',exact=True).click()
        expect(cf.locator('.form')).to_have_count(0)
        expect(cf.locator('.ledger tbody tr')).to_have_count(720)
        assert page.locator('#head').evaluate('e=>e.value')==cash_before
        cf.get_by_role('button',name='+ Транзакция',exact=True).click()
        cf.locator('input[name="amount"]').fill('12.34')
        cf.locator('textarea').fill('N3_CASH_CRUD_728193')
        cf.get_by_role('button',name='Записать транзакцию').click();accept_preview()
        expect(cf.locator('#cash-msg')).to_contain_text('Транзакция добавлена')
        expect(cf.locator('#cash-count')).to_contain_text('721')
        cf.get_by_role('button',name='Справочники',exact=True).click()
        cf.get_by_role('button',name='+ Запись',exact=True).click()
        cf.locator('input[name="name"]').fill('N3_CASH_FUND_728193')
        cf.get_by_role('button',name='Добавить запись',exact=True).click();accept_preview()
        expect(cf.locator('#cash-msg')).to_contain_text('Добавлена запись')
        row=cf.locator('tr',has_text='N3_CASH_FUND_728193')
        row.get_by_role('button',name='Изменить').click()
        cf.locator('input[name="name"]').fill('N3_CASH_FUND_UPDATED_728193')
        cf.get_by_role('button',name='Сохранить изменения').click();accept_preview()
        expect(cf.locator('#cash-msg')).to_contain_text('Изменена запись')
        expect(cf.locator('tr',has_text='N3_CASH_FUND_UPDATED_728193')).to_have_count(1)
        cash_dictionary_witness(page,cf,accept_preview)
        focus_result=cash_focus_witness(page,cf,errors)
        if not focus_result['passed']:focus_failures.append({'format':kind,**focus_result})
        else:cash_control_identity_witness(page,cf,errors)
        selector_failures.extend({'format':kind,**x} for x in cash_selector_witness(page,cf,accept_preview))
        # Generic host Patch is the /5 delete operation; cash UI has no dedicated delete button.
        fill_patch(page,'[{"op":"remove","path":"/transactions/rows/720"}]')
        old=page.locator('#head').evaluate('e=>e.value')
        submit_patch(page);accept_preview();page.wait_for_function("h=>document.getElementById('head').value!==h",arg=old)
        assert len(read_value(page,'/transactions/rows'))==720
        # Reopening must discover added valid JSON catalogs, not arbitrary root documents.
        additions=[
            {'op':'add','path':'/r2raw','value':{'entries':{},'order':[]}},
            {'op':'add','path':'/r2null','value':None},
            {'op':'add','path':'/r2badorder','value':{'order':{},'entries':{}}},
            {'op':'add','path':'/r2badentries','value':{'order':[],'entries':7}}]
        fill_patch(page,json.dumps(additions));submit_patch(page);accept_preview()
        root=read_value(page)
        assert root['r2raw']=={'entries':{},'order':[]} and root['r2null'] is None
        assert root['r2badorder']=={'order':{},'entries':{}} and root['r2badentries']=={'order':[],'entries':7}
        before=page.locator('#head').evaluate('e=>e.value')
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1
        reopened=children[0]
        expect(reopened.locator('#cash-count')).to_contain_text('720')
        reopened.get_by_role('button',name='Справочники',exact=True).click()
        nav=reopened.locator('.dict-nav')
        expect(nav.get_by_role('button',name='R2 projects',exact=True)).to_have_count(1)
        expect(nav.get_by_role('button',name='r2raw',exact=True)).to_have_count(1)
        for rejected in ('r2null','r2badorder','r2badentries'):
            expect(nav.get_by_role('button',name=rejected,exact=True)).to_have_count(0)
        nav.get_by_role('button',name='R2 projects',exact=True).click()
        expect(reopened.locator('.ledger tbody tr')).to_have_count(1)
        expect(reopened.locator('.ledger tbody tr')).to_contain_text('R2 Beta')
        nav.get_by_role('button',name='r2raw',exact=True).click()
        expect(reopened.locator('#cash-content h2')).to_have_text('r2raw · 0 записей')
        expect(reopened.locator('.ledger tbody tr')).to_have_count(0)
        assert page.locator('#head').evaluate('e=>e.value')==before
        print('R2-02p CASH DYNAMIC CATALOG REOPEN AND EXACT EMPTY DICTIONARY PASS',kind,flush=True)
        cash_reload_commit_witness(page,reopened,accept_preview)
        # R2-02y: current cash numbering fallback for false/non-numeric n,
        # and the disabled-action guard under an explicitly dispatched click.
        from datetime import date
        original=read_value(page,'/transactions/rows')
        assert len(original)>2 and all(type(row['n']) is int for row in original)
        fill_patch(page,json.dumps([
            {'op':'replace','path':'/transactions/rows/0/n','value':0},
            {'op':'replace','path':'/transactions/rows/1/n','value':'R2_NONNUMERIC_SEQUENCE'}]))
        submit_patch(page);accept_preview()
        modified=[{**original[0],'n':0},{**original[1],'n':'R2_NONNUMERIC_SEQUENCE'}]+original[2:]
        assert read_value(page,'/transactions/rows')==modified
        head_before=page.locator('#current-root').text_content()
        sequence_before=Path(tmp)/f'cash-sequence-before-{kind}.{kind}'
        download('#save',sequence_before)
        before_store=physical(sequence_before,kind)
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1
        sequence_frame=children[0]
        rows=sequence_frame.locator('.ledger tbody tr')
        expect(rows).to_have_count(len(modified))
        assert rows.nth(0).locator('td').first.text_content()=='0'
        assert rows.nth(1).locator('td').first.text_content()=='R2_NONNUMERIC_SEQUENCE'
        sequence_frame.get_by_role('button',name='+ Транзакция',exact=True).click()
        def sequence_field(name):return sequence_frame.locator('.form [name="'+name+'"]')
        sequence_field('amount').fill('2.34')
        sequence_frame.locator('.form textarea').fill('R2_SEQUENCE_FALLBACK')
        expected={'excelRow':None,'n':max([0]+[r['n'] for r in original[2:]])+1,
                  'date':(date.fromisoformat(sequence_field('date').input_value())-date(1899,12,30)).days,
                  'amountMinor':234,'note':'R2_SEQUENCE_FALLBACK'}
        for name in ('toTypeId','toId','typeId','fromTypeId','fromId','dd'):
            expected[name]=sequence_field(name).input_value()
        button=sequence_frame.get_by_role('button',name='Записать транзакцию',exact=True)
        button.click()
        expect(page.locator('#tx-preview')).to_be_visible()
        expect(button).to_be_disabled()
        candidate=page.locator('#tx-candidate').text_content()
        # Browser click() suppresses disabled controls. dispatchEvent is a
        # deliberate defensive-event witness, not ordinary user reachability.
        button.evaluate("e=>e.dispatchEvent(new MouseEvent('click',{bubbles:true}))")
        expect(button).to_be_disabled()
        expect(sequence_frame.locator('.form-error')).to_have_text('')
        assert page.locator('#tx-candidate').text_content()==candidate
        assert page.locator('#current-root').text_content()==head_before
        accept_preview()
        expect(sequence_frame.locator('#cash-msg')).to_contain_text('Транзакция добавлена')
        assert read_value(page,'/transactions/rows')==modified+[expected]
        sequence_after=Path(tmp)/f'cash-sequence-after-{kind}.{kind}'
        download('#save',sequence_after)
        after_store=physical(sequence_after,kind)
        assert len(after_store['records'])==len(before_store['records'])+1
        assert all(after_store['records'][k]==v for k,v in before_store['records'].items())
        print('R2-02y CASH NUMBER FALLBACK / DISABLED EVENT / EXACT ONE COMMIT PASS',kind,flush=True)
        # R2-02t: nullable transaction fields and launch-time reference refusal.
        # Commit through the ordinary host editor; do not mock the cash API.
        original=read_value(page,'/transactions/rows')
        assert len(original)>0 and original[0]['note'] is not None
        before=page.locator('#head').evaluate('e=>e.value')
        fill_patch(page,json.dumps([{'op':'replace','path':'/transactions/rows/0/note','value':None}]))
        submit_patch(page);accept_preview()
        page.wait_for_function("h=>document.getElementById('head').value!==h",arg=before)
        expected=[{**original[0],'note':None}]+original[1:]
        assert read_value(page,'/transactions/rows')==expected
        good_head=page.locator('#head').evaluate('e=>e.value')
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1
        good=children[0]
        expect(good.locator('.ledger tbody tr')).to_have_count(len(expected))
        cells=good.locator('.ledger tbody tr').first.locator('td')
        assert cells.count()==10 and cells.nth(8).text_content()==''
        assert cells.nth(0).text_content()==str(original[0]['n'])
        assert page.locator('#head').evaluate('e=>e.value')==good_head
        # A dangling type reference remains valid JSON but is not a valid cash model.
        missing='R2_MISSING_TRANSACTION_TYPE'
        types=read_value(page,'/transactionTypes')
        assert missing not in types['entries']
        fill_patch(page,json.dumps([{'op':'replace','path':'/transactions/rows/0/typeId','value':missing}]))
        submit_patch(page);accept_preview()
        page.wait_for_function("h=>document.getElementById('head').value!==h",arg=good_head)
        broken_head=page.locator('#head').evaluate('e=>e.value')
        expected[0]['typeId']=missing
        assert read_value(page,'/transactions/rows')==expected
        saved_before=Path(tmp)/f'cash-reference-before-{kind}.{kind}'
        download('#save',saved_before)
        before_store=physical(saved_before,kind)
        page.locator('#launch-entry').click()
        reason='Ошибка ссылок: Строка 0: typeId='+missing
        expect(page.locator('#status')).to_have_text('entry: '+reason)
        children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
        assert len(children)==1
        expect(children[0].locator('#app')).to_have_text('Ошибка запуска entry: '+reason)
        assert children[0].locator('.ledger').count()==0
        assert page.locator('#current-root').text_content()==broken_head
        assert page.locator('#tx-preview').count()==0
        assert read_value(page,'/transactions/rows')==expected
        saved_after=Path(tmp)/f'cash-reference-after-{kind}.{kind}'
        download('#save',saved_after)
        assert physical(saved_after,kind)==before_store
        # Reopen the earlier valid head and launch again, without rewriting history.
        page.locator('#head').fill(good_head);page.locator('#open-head').click()
        expect(page.locator('#current-root')).to_have_text(good_head)
        assert read_value(page,'/transactions/rows')==[{**original[0],'note':None}]+original[1:]
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1
        expect(children[0].locator('.ledger tbody tr')).to_have_count(len(original))
        print('R2-02t CASH NULL NOTE / DANGLING REFERENCE REFUSAL / HISTORICAL REOPEN PASS',kind,flush=True)
        # R2-02ab: an empty ledger has no dangling row references. Exercise
        # the cash UI with null, absent, empty and complete catalogs.
        # Build a separate real genesis; do not overwrite the already
        # occupied successor of the historical head reopened above.
        model=read_value(page)
        participants=model['participants']
        assert participants['order'] and model['funds'] is not None
        empty_participants={**participants,'order':[],'entries':{}}
        model['transactions']['rows']=[]
        model['funds']=None
        model['participants']=empty_participants
        del model['suppliers']
        empty_fixture=page.evaluate("""async S=>{const db=HTML_DBMS,s=db.newStore(),r=await db.genesis(s,S,{publish:true});db.commit(s,r.stage);return db.snapshot(s)}""",model)
        page.goto(fixture_file(empty_fixture,'cash-empty-catalog').as_uri())
        empty_head=empty_fixture['head']
        expect(page.locator('#current-root')).to_have_text(empty_head)
        assert len(empty_fixture['records'])==1 and empty_head!=good_head
        assert read_value(page,'/transactions/rows')==[]
        assert read_value(page,'/funds') is None
        assert read_value(page,'/participants')==empty_participants
        assert 'suppliers' not in read_value(page)
        types=read_value(page,'/transactionTypes')
        empty_before=Path(tmp)/f'cash-missing-catalog-before-{kind}.{kind}'
        download('#save',empty_before)
        before_store=physical(empty_before,kind)
        page.locator('#launch-entry').click()
        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[x for x in page.frames if x!=page.main_frame and not x.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1
        empty_frame=children[0]
        expect(empty_frame.locator('#cash-count')).to_contain_text('0 операций')
        expect(empty_frame.locator('.ledger tbody tr')).to_have_count(0)
        empty_frame.get_by_role('button',name='Справочники',exact=True).click()
        expect(empty_frame.locator('#cash-content .error')).to_have_text('Справочник не найден')
        expect(empty_frame.locator('#cash-msg')).to_have_text('Справочник не найден: funds')
        expect(empty_frame.locator('#cash-content .ledger')).to_have_count(0)
        # Both a JSON null and an absent root key refuse a financial report.
        empty_frame.evaluate("()=>{window.__r2ReportRejections=[];addEventListener('unhandledrejection',e=>__r2ReportRejections.push(String(e.reason)));}")
        for tab,alias in [('Операции(Фонд)','funds'),('Операции(Поставщик)','suppliers')]:
            empty_frame.get_by_role('button',name=tab,exact=True).click()
            reason='Справочник не найден: '+alias
            expect(empty_frame.locator('#cash-content .error')).to_have_text(reason)
            expect(empty_frame.locator('#cash-msg')).to_have_text(reason)
            expect(empty_frame.locator('#cash-msg')).to_have_class('error')
            assert empty_frame.locator('.report,.histogram').count()==0
        empty_frame.get_by_role('button',name='Справочники',exact=True).click()
        empty_frame.locator('.dict-nav').get_by_role('button',name='Участники',exact=True).click()
        expect(empty_frame.locator('#cash-content h2')).to_have_text((empty_participants.get('sourceSheet') or 'participants')+' · 0 записей')
        expect(empty_frame.locator('.ledger tbody tr')).to_have_count(0)
        empty_frame.get_by_role('button',name='Операции(Участник)',exact=True).click()
        selector=empty_frame.locator('#cash-content .controls select').first
        assert selector.evaluate('s=>({length:s.options.length,value:s.value,index:s.selectedIndex})')=={'length':0,'value':'','index':-1}
        expect(empty_frame.locator('#cash-content .error')).to_have_text('Справочник пуст: participants')
        expect(empty_frame.locator('#cash-msg')).to_have_text('Справочник пуст: participants')
        expect(empty_frame.locator('#cash-msg')).to_have_class('error')
        assert empty_frame.locator('.report,.histogram').count()==0
        # A real selected subject and complete categories permit exact zero.
        assert any(row['name']=='Организация_C001' for row in model['agencies']['entries'].values())
        empty_frame.get_by_role('button',name='Операции(Госструктуры)',exact=True).click()
        expect(empty_frame.locator('.report h2')).to_have_text('Операции(Госструктуры) · Организация_C001')
        expect(empty_frame.locator('#cash-msg')).to_have_text('')
        zero='0,00 ₽'
        expected_rows=[['ИТОГО',zero,zero,zero]]+[[types['entries'][i]['name'],zero,zero,zero] for i in types['order']]
        assert empty_frame.locator('.report tbody tr').evaluate_all('(rs)=>rs.map(r=>Array.from(r.cells,c=>c.textContent))')==expected_rows
        assert empty_frame.locator('.histogram svg title').all_text_contents()==[r[0]+': '+zero for r in expected_rows[1:]]
        assert empty_frame.evaluate('__r2ReportRejections')==[]
        assert page.locator('#current-root').text_content()==empty_head
        assert page.locator('#tx-preview').count()==0
        empty_after=Path(tmp)/f'cash-missing-catalog-after-{kind}.{kind}'
        download('#save',empty_after)
        assert physical(empty_after,kind)==before_store
        print('R2-02ab CASH MISSING CATALOG / EMPTY SELECTOR / ZERO REPORT / EXACT STORE PASS',kind,flush=True)
        cash_default_arguments_witness(ctx,model)
        assert not errors,errors
        print('N3.1 NATIVE RPC/NAVIGATION/FRAGMENT/PRIVATE/CASH PASS',kind,browser.version,flush=True);page.close()
    assert not network,network
    ctx.close();browser.close()
    assert not focus_failures,focus_failures
    assert not selector_failures,selector_failures
