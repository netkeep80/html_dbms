"""Trusted #49 UI: native HTML; explicit user actions and exact stage witnesses."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from tempfile import TemporaryDirectory
import json, re, os, hashlib
from browser_network import block_service_workers
from browser_editor_helpers import create_database,fill_patch,submit_patch,read_value,debug_value,close_editor,import_draft,apply_import,set_head_during_preview,help_roundtrip

ROOT=Path(__file__).resolve().parents[1]

def value(page, field):
    assert field=='#value'
    return read_value(page)

def head(page):
    return page.locator('#head').evaluate('e=>e.value')

def wait_head(page, h):
    expect(page.locator('#current-root')).to_have_text(h)

def prepare(page, ops):
    fill_patch(page,json.dumps(ops, ensure_ascii=False))
    submit_patch(page)
    expect(page.locator('#tx-preview')).to_be_visible()

def confirm_preview(page):
    h=page.locator('#tx-candidate').text_content().split(': ',1)[1]
    page.locator('#tx-confirm').click()
    expect(page.locator('#tx-preview')).to_have_count(0)
    close_editor(page)
    return h

def stage_field(page, field, expected):
    expect(page.locator(field)).to_have_text(json.dumps(expected, ensure_ascii=False, separators=(',',':')))

def child_frame(page):
    page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
    for _ in range(200):
        children=[f for f in page.frames if f!=page.main_frame and not f.is_detached()]
        if len(children)==1:return children[0]
        page.wait_for_timeout(50)
    raise AssertionError('Expected one live sandbox frame')

def inject_text_fault(page, target):
    # One real DOM write fails. Restore the native setter before throwing.
    page.evaluate("""id=>{const d=Object.getOwnPropertyDescriptor(Node.prototype,'textContent');
      Object.defineProperty(Node.prototype,'textContent',{...d,set(v){
        if(this.id===id){Object.defineProperty(Node.prototype,'textContent',d);throw Error('N49 controlled DOM fault '+id);}
        d.set.call(this,v);
      }});}""",target)

def expect_cancel(page, old, message):
    expect(page.locator('#tx-preview')).to_have_count(0)
    expect(page.locator('#status')).to_contain_text(message)
    assert head(page)==old
    close_editor(page)

def open_at(page,h):
    close_editor(page)
    page.locator('#head').fill(h)
    page.locator('#open-head').click()
    wait_head(page,h)

with TemporaryDirectory(prefix='hdbms49-') as tmp,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True);network=[]
    ctx.route('http**/*',lambda r:r.abort())
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    block_service_workers(ctx,network)
    for kind in ('html',):
        # Invalid initial store: no proof/store exists, explicit open must refuse.
        invalid=Path(tmp)/('invalid-'+kind+'.'+kind)
        raw=(ROOT/'dist'/f'html_dbms.{kind}').read_text('utf8')
        invalid.write_text(raw.replace('{"format":"HTML_DBMS/5","head":null,"records":{}}','{}',1),encoding='utf8')
        bad=ctx.new_page();bad.goto(invalid.as_uri())
        expect(bad.locator('#status')).to_have_class(re.compile('error'))
        bad.locator('#head').fill('A'*64);bad.locator('#open-head').click()
        expect(bad.locator('#status')).to_have_class(re.compile('error'))
        assert bad.locator('#tx-preview').count()==0;bad.close()
        page=ctx.new_page();errors=[];prompts=[];overwrite=[False];import_name=['импорт/~']
        page.on('pageerror',lambda e:errors.append(str(e)))
        def dialog(d):
            prompts.append(d.message)
            if d.type=='prompt':d.accept(import_name[0])
            elif 'физическую перезапись' in d.message and not overwrite[0]:d.dismiss()
            else:d.accept()
        page.on('dialog',dialog)
        cdp=ctx.new_cdp_session(page)
        scripts={}
        cdp.on('Debugger.scriptParsed',lambda e:scripts.__setitem__(e['scriptId'],e))
        cdp.send('Debugger.enable');cdp.send('Profiler.enable')
        cdp.send('Profiler.startPreciseCoverage',{'callCount':True,'detailed':True})
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        page.wait_for_function('!!globalThis.HTML_DBMS')
        expected_sources={}
        for script_id in ('core-source','app-source'):
            matches=re.findall(r'<script id="'+script_id+r'">([\s\S]*?)</script>',raw)
            assert len(matches)==1,script_id
            assert page.locator('#'+script_id).text_content()==matches[0]
            expected_sources[script_id]=matches[0]
        sandbox_sources=set()
        initial={'a':[1,2,3],'x':{'~':5,'a/b':4,'':None},'entry':None}
        create_database(page,json.dumps(initial))
        page.wait_for_function("document.getElementById('current-root').textContent.length===64")
        g=head(page)
        ops=[{'op':'test','path':'/x/','value':None},{'op':'add','path':'/a/1','value':8},{'op':'replace','path':'/a/2','value':9},{'op':'move','from':'/a/0','path':'/a/2'},{'op':'copy','from':'/x/a~1b','path':'/x/~0'},{'op':'remove','path':'/a/1'}]
        prepare(page,ops);expect(page.locator('#tx-source')).to_contain_text(g)
        expect(page.locator('#tx-ordinal')).to_have_text('1 / 6')
        # Disabled controls remain harmless even if a queued DOM event is delivered.
        page.locator('#tx-prev').evaluate("e=>e.dispatchEvent(new Event('click'))")
        page.locator('#tx-new-0-next').evaluate("e=>e.dispatchEvent(new Event('click'))")
        for invalid_jump in ['0','1.5','7']:
            page.locator('#tx-jump').fill(invalid_jump);page.locator('#tx-go').click()
            expect(page.locator('#tx-ordinal')).to_have_text('1 / 6')
        stage_field(page,'#tx-path','/x/');stage_field(page,'#tx-old-0',None);stage_field(page,'#tx-new-0',None)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-0',2);stage_field(page,'#tx-new-0',8)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-0',2);stage_field(page,'#tx-new-0',9)
        page.locator('#tx-next').click();stage_field(page,'#tx-from','/a/0')
        stage_field(page,'#tx-old-0',1);stage_field(page,'#tx-new-0',8);stage_field(page,'#tx-old-1',3);stage_field(page,'#tx-new-1',1)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-1',5);stage_field(page,'#tx-new-1',4)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-0',9);stage_field(page,'#tx-new-0',1)
        page.locator('#tx-next').evaluate("e=>e.dispatchEvent(new Event('click'))")
        expect(page.locator('#tx-ordinal')).to_have_text('6 / 6')
        page.locator('#tx-prev').click();expect(page.locator('#tx-ordinal')).to_have_text('5 / 6')
        page.locator('#tx-jump').fill('1');page.locator('#tx-go').click();expect(page.locator('#tx-ordinal')).to_have_text('1 / 6')
        page.locator('#tx-cancel').evaluate("e=>window.oldCancel=e.onclick")
        page.locator('#tx-cancel').click();expect(page.locator('#tx-preview')).to_have_count(0);expect(page.locator('#status')).to_contain_text('Отменено')
        assert head(page)==g and value(page,'#value')==initial
        prepare(page,ops)
        page.evaluate("window.oldCancel();delete window.oldCancel")
        expect(page.locator('#tx-preview')).to_be_visible()
        # Editing the source textarea after staging cannot alter the encrypted candidate.
        page.locator('#patch-text').evaluate('e=>{e.value=\'[{"op":"add","path":"/FORGED","value":true}]\'}')
        h=confirm_preview(page);wait_head(page,h)
        assert value(page,'#value')['a']==[8,1,3] and 'FORGED' not in value(page,'#value')
        debug=debug_value(page);assert 'dictionaryPatch' in debug and debug['payload']==ops
        # Exact Unicode pages, no executable HTML; next/previous and explicit truncation.
        big='x'*4093+'😀'+'<img src="https://invalid.test/">\\\n'*500
        prepare(page,[{'op':'add','path':'/x/__proto__','value':big}])
        detail=page.locator('#tx-new-0').locator('..')
        expect(detail.locator('summary')).to_contain_text('сокращено')
        detail.locator('summary').click()
        parts=[page.locator('#tx-new-0').text_content()]
        while page.locator('#tx-new-0-next').is_enabled():
            page.locator('#tx-new-0-next').click();parts.append(page.locator('#tx-new-0').text_content())
        assert json.loads(''.join(parts))==big
        page.locator('#tx-new-0-prev').click()
        assert page.locator('#tx-preview img').count()==0
        page.locator('#tx-cancel').click();expect(page.locator('#status')).to_contain_text('Отменено')
        # A04.2: the old subtraction of 4096 loses a boundary after a
        # surrogate-shortened page. Check exact DOM text AND displayed offsets.
        for v in ['x'*4094+'😀'+'y'*4093+'😀'+'\\\n"'*5000,
                  'x'*4093+'😀'+'y'*4093+'😀'+'\\\n"'*5000]:
            prepare(page,[{'op':'add','path':'/symmetry','value':v}])
            pre=page.locator('#tx-new-0')
            pre.locator('..').locator('summary').click()
            prev=page.locator('#tx-new-0-prev');nxt=page.locator('#tx-new-0-next')
            def fragment():
                return (pre.text_content(),pre.locator('..').locator('.meta').text_content())
            pages=[fragment()]
            assert prev.is_disabled()
            while nxt.is_enabled():
                nxt.click();pages.append(fragment())
            assert json.loads(''.join(p[0] for p in pages))==v
            assert len(pages)>3 and nxt.is_disabled()
            for _ in range(3):
                for expected in pages[-2::-1]:
                    prev.click();assert fragment()==expected
                assert prev.is_disabled()
                for expected in pages[1:]:
                    nxt.click();assert fragment()==expected
                assert nxt.is_disabled()
            page.locator('#tx-cancel').click();expect_cancel(page,h,'Отменено')
            assert 'symmetry' not in value(page,'#value')
        print('N49-A04 NATIVE UNICODE SYMMETRY PASS',kind,flush=True)
        # Copy root exposes the whole-source marker, not a fabricated document name.
        prepare(page,[{'op':'copy','from':'','path':'/whole'}])
        expect(page.locator('#tx-preview')).to_contain_text('Источник: весь корень')
        page.locator('#tx-cancel').click();expect_cancel(page,h,'Отменено')
        # Faults in initial rendering, navigation, confirmation, and both page controls.
        for target,action in [('tx-source','initial'),('tx-op','operation'),('tx-new-0','next'),('tx-new-0','prev')]:
            if action=='initial':
                inject_text_fault(page,target)
                fill_patch(page,'[{"op":"add","path":"/fault","value":1}]')
                submit_patch(page)
            elif action=='operation':
                prepare(page,[{'op':'add','path':'/fault','value':1},{'op':'remove','path':'/fault'}])
                inject_text_fault(page,target);page.locator('#tx-next').click()
            else:
                prepare(page,[{'op':'add','path':'/fault','value':'x'*10000}])
                page.locator('#tx-new-0').locator('..').locator('summary').click()
                if action=='prev':page.locator('#tx-new-0-next').click()
                inject_text_fault(page,target);page.locator('#tx-new-0-'+action).click()
            expect_cancel(page,h,'N49 controlled DOM fault')
            assert 'fault' not in value(page,'#value')
        prepare(page,[{'op':'add','path':'/stale','value':True}])
        page.evaluate("document.getElementById('head').value='A'.repeat(64)")
        page.locator('#tx-confirm').click()
        expect(page.locator('#tx-preview')).to_have_count(0);expect(page.locator('#status')).to_contain_text('STALE_TRANSACTION')
        page.evaluate("h=>document.getElementById('head').value=h",h)
        assert 'stale' not in value(page,'#value')
        # Head switch closes preview, cancels lease, prevents obsolete confirmation.
        prepare(page,[{'op':'add','path':'/obsolete','value':True}])
        set_head_during_preview(page,g);expect(page.locator('#tx-preview')).to_have_count(0)
        page.locator('#open-head').click();wait_head(page,g)
        prepare(page,[{'op':'add','path':'/new','value':True}]);expect(page.locator('#tx-occupied')).to_contain_text('ЗАНЯТ')
        n=len(prompts);confirm_preview(page);expect(page.locator('#status')).to_contain_text('Перезапись отменена')
        assert head(page)==g and len(prompts)==n+1
        # Explicit separate overwrite accepted; historical source remains selected.
        overwrite[0]=True
        prepare(page,[{'op':'add','path':'/new','value':True}]);h2=confirm_preview(page);wait_head(page,h2)
        assert value(page,'#value')['new'] is True
        # Root replacement, entry update, exact old/new.
        app="export async function main(db,mount){mount.textContent='ready';mount.onclick=async()=>{try{let ops=[{op:'add',path:'/rpc',value:1234}];let p=db.patch(ops);ops[0].value=9999;parent.postMessage({kind:'html-dbms-rpc',id:55,method:'patch',payload:{operations:[{op:'add',path:'/forged',value:true}]}},'*');await p;mount.textContent='done'}catch(e){mount.textContent=e.message}}}"
        new={'entry':{'type':'application/javascript','source':app},'root':0}
        prepare(page,[{'op':'replace','path':'','value':new}]);expect(page.locator('#tx-flags')).to_contain_text('Замена корня: ДА');expect(page.locator('#tx-flags')).to_contain_text('итоговое изменение entry: ДА')
        stage_field(page,'#tx-new-0',new)
        h3=confirm_preview(page);wait_head(page,h3)
        page.locator('#launch-entry').click()
        f=child_frame(page);expect(f.locator('#app')).to_have_text('ready')
        sandbox_sources.update(f.locator('script').all_text_contents())
        f.locator('#app').click();expect(page.locator('#tx-preview')).to_be_visible()
        stage_field(page,'#tx-new-0',1234)
        # Actual iframe navigation while preview is waiting, not merely during prepare.
        page.locator('#entry-area iframe').evaluate("(e)=>e.srcdoc='<html><body>replacement</body></html>'")
        expect(page.locator('#tx-preview')).to_have_count(0);expect(page.locator('#entry-area iframe')).to_have_count(0)
        assert head(page)==h3 and 'rpc' not in value(page,'#value')
        page.locator('#launch-entry').click();f=child_frame(page)
        expect(f.locator('#app')).to_have_text('ready');help_roundtrip(page);f.locator('#app').click()
        expect(page.locator('#tx-preview')).to_be_visible();stage_field(page,'#tx-new-0',1234)
        help_roundtrip(page,'#tx-help')
        h4=confirm_preview(page);wait_head(page,h4);expect(f.locator('#app')).to_have_text('done')
        assert value(page,'#value')['rpc']==1234 and 'forged' not in value(page,'#value')
        # JSON import uses the same preview, including escaping and replacement.
        for imported in [{'n':1},{'n':2}]:
            import_draft(page)
            page.locator('#json-file').evaluate("""(e,raw)=>{const dt=new DataTransfer();dt.items.add(new File([raw],'doc.json',{type:'application/json'}));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""",json.dumps(imported))
            apply_import(page)
            expect(page.locator('#tx-preview')).to_be_visible();stage_field(page,'#tx-path','/импорт~1~0');stage_field(page,'#tx-new-0',imported)
            if imported['n']==2:stage_field(page,'#tx-old-0',{'n':1})
            h4=confirm_preview(page);wait_head(page,h4)
            page.wait_for_function("document.getElementById('json-file').files.length===0")
        assert value(page,'#value')['импорт/~']=={'n':2}
        # Import of entry goes through the same stage and revokes the old iframe.
        import_name[0]='entry'
        import_draft(page)
        page.locator('#json-file').evaluate("""e=>{const dt=new DataTransfer();dt.items.add(new File(['null'],'entry.json',{type:'application/json'}));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""")
        apply_import(page)
        expect(page.locator('#tx-preview')).to_be_visible()
        stage_field(page,'#tx-path','/entry');h4=confirm_preview(page);wait_head(page,h4)
        expect(page.locator('#entry-area iframe')).to_have_count(0)
        assert value(page,'#value')['entry'] is None
        # A post-commit DOM fault cannot undo the authorized ciphertext.
        prepare(page,[{'op':'add','path':'/committed','value':True}])
        inject_text_fault(page,'store-summary');candidate=confirm_preview(page)
        expect(page.locator('#status')).to_contain_text('Записано; ошибка отображения')
        open_at(page,candidate);assert value(page,'#value')['committed'] is True
        # Resource/latency witness on real UI, no write during sequential paging.
        prepare(page,[{'op':'add','path':'/large-preview','value':('x'*1020+'😀\\\n')*2048}])
        page.locator('#tx-new-0').locator('..').locator('summary').click()
        timing=page.evaluate("""async()=>{const next=document.getElementById('tx-new-0-next');let pages=1,max=0,total=0;
          while(!next.disabled){let t=performance.now();next.click();let dt=performance.now()-t;max=Math.max(max,dt);total+=dt;pages++;if(pages%16===0)await new Promise(r=>setTimeout(r,0));}
          const prev=document.getElementById('tx-new-0-prev');let reversePages=0,reverseMaxMs=0,reverseMs=0;
          while(!prev.disabled){let t=performance.now();prev.click();let dt=performance.now()-t;reverseMaxMs=Math.max(reverseMaxMs,dt);reverseMs+=dt;reversePages++;if(reversePages%16===0)await new Promise(r=>setTimeout(r,0));}
          return {pages,maxMs:max,totalMs:total,reversePages,reverseMaxMs,reverseMs,visibleChars:document.getElementById('tx-new-0').textContent.length};}""")
        assert timing['pages']>500 and timing['reversePages']>500 and timing['visibleChars']<=4096
        page.locator('#tx-cancel').click();expect_cancel(page,candidate,'Отменено')
        assert 'large-preview' not in value(page,'#value')
        print('N49 NATIVE PAGING',kind,json.dumps(timing),flush=True)
        # Test-only report of actual script execution. Exact source hash/ranges,
        # not a claim of statements/branches coverage or full sandbox target coverage.
        raw=cdp.send('Profiler.takePreciseCoverage')['result']
        out=[]
        for script in raw:
            try:source=cdp.send('Debugger.getScriptSource',{'scriptId':script['scriptId']}).get('scriptSource','')
            except Exception:continue
            if source and (source in expected_sources.values() or source in sandbox_sources):
                out.append({'url':script['url'],'sha256':hashlib.sha256(source.encode()).hexdigest(),'source':source,'functions':script['functions']})
        dest=os.environ.get('HDBMS_NATIVE_COVERAGE')
        if dest:
            Path(dest).mkdir(parents=True,exist_ok=True)
            (Path(dest)/('native49-'+kind+'.json')).write_text(json.dumps(out,ensure_ascii=False),encoding='utf8')
        assert all(any(row['source']==expected for row in out) for expected in expected_sources.values()),'Exact executed core/app source not observed'
        cdp.send('Profiler.stopPreciseCoverage');cdp.detach()
        assert not errors,errors
        print('N49 NATIVE EXACT PREVIEW PASS',kind,browser.version,'scripts',len(out),flush=True)
        page.close()
    assert not network,network
    ctx.close();browser.close()
