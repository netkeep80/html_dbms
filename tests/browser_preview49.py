"""Trusted #49 UI: native HTML/XML; explicit user actions and exact stage witnesses."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from tempfile import TemporaryDirectory
import json, re, os, hashlib
from browser_network import block_service_workers

ROOT=Path(__file__).resolve().parents[1]

def value(page, field):
    return json.loads(page.locator(field).text_content())

def head(page):
    return page.locator('#head').evaluate('e=>e.value')

def wait_head(page, h):
    expect(page.locator('#current-root')).to_have_text(h)

def prepare(page, ops):
    page.locator('#patch-text').fill(json.dumps(ops, ensure_ascii=False))
    page.locator('#apply-patch').click()
    expect(page.locator('#tx-preview')).to_be_visible()

def confirm_preview(page):
    h=page.locator('#tx-candidate').text_content().split(': ',1)[1]
    page.locator('#tx-confirm').click()
    expect(page.locator('#tx-preview')).to_have_count(0)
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

def open_at(page,h):
    page.locator('#head').fill(h)
    page.locator('#open-head').click()
    wait_head(page,h)

with TemporaryDirectory(prefix='hdbms49-') as tmp,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True);network=[]
    ctx.route('http**/*',lambda r:r.abort())
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    block_service_workers(ctx,network)
    for kind in ('html','xml'):
        page=ctx.new_page();errors=[];prompts=[];overwrite=[False]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def dialog(d):
            prompts.append(d.message)
            if d.type=='prompt':d.accept('импорт/~')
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
        initial={'a':[1,2,3],'x':{'~':5,'a/b':4,'':None},'entry':None}
        page.locator('#patch-text').fill(json.dumps(initial));page.locator('#new-db').click()
        page.wait_for_function("document.getElementById('current-root').textContent.length===64")
        g=head(page)
        ops=[{'op':'test','path':'/x/','value':None},{'op':'add','path':'/a/1','value':8},{'op':'replace','path':'/a/2','value':9},{'op':'move','from':'/a/0','path':'/a/2'},{'op':'copy','from':'/x/a~1b','path':'/x/~0'},{'op':'remove','path':'/a/1'}]
        prepare(page,ops);expect(page.locator('#tx-source')).to_contain_text(g)
        expect(page.locator('#tx-ordinal')).to_have_text('1 / 6')
        stage_field(page,'#tx-path','/x/');stage_field(page,'#tx-old-0',None);stage_field(page,'#tx-new-0',None)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-0',2);stage_field(page,'#tx-new-0',8)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-0',2);stage_field(page,'#tx-new-0',9)
        page.locator('#tx-next').click();stage_field(page,'#tx-from','/a/0')
        stage_field(page,'#tx-old-0',1);stage_field(page,'#tx-new-0',8);stage_field(page,'#tx-old-1',3);stage_field(page,'#tx-new-1',1)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-1',5);stage_field(page,'#tx-new-1',4)
        page.locator('#tx-next').click();stage_field(page,'#tx-old-0',9);stage_field(page,'#tx-new-0',1)
        page.locator('#tx-prev').click();expect(page.locator('#tx-ordinal')).to_have_text('5 / 6')
        page.locator('#tx-jump').fill('1');page.locator('#tx-go').click();expect(page.locator('#tx-ordinal')).to_have_text('1 / 6')
        page.locator('#tx-cancel').click();expect(page.locator('#tx-preview')).to_have_count(0);expect(page.locator('#status')).to_contain_text('Отменено')
        assert head(page)==g and value(page,'#value')==initial
        prepare(page,ops)
        # Editing the source textarea after staging cannot alter the encrypted candidate.
        page.locator('#patch-text').fill('[{"op":"add","path":"/FORGED","value":true}]')
        h=confirm_preview(page);wait_head(page,h)
        assert value(page,'#value')['a']==[8,1,3] and 'FORGED' not in value(page,'#value')
        page.locator('#debug-toggle').click();expect(page.locator('#debug-raw')).to_contain_text('dictionaryPatch')
        debug=value(page,'#debug-raw');assert debug['records'][-1]['payload']==ops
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
        # Head switch closes preview, cancels lease, prevents obsolete confirmation.
        prepare(page,[{'op':'add','path':'/obsolete','value':True}])
        page.locator('#head').fill(g);expect(page.locator('#tx-preview')).to_have_count(0)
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
        f.locator('#app').click();expect(page.locator('#tx-preview')).to_be_visible()
        stage_field(page,'#tx-new-0',1234)
        # Actual iframe navigation while preview is waiting, not merely during prepare.
        page.locator('#entry-area iframe').evaluate("(e)=>e.srcdoc='<html><body>replacement</body></html>'")
        expect(page.locator('#tx-preview')).to_have_count(0);expect(page.locator('#entry-area iframe')).to_have_count(0)
        assert head(page)==h3 and 'rpc' not in value(page,'#value')
        page.locator('#launch-entry').click();f=child_frame(page)
        expect(f.locator('#app')).to_have_text('ready');f.locator('#app').click()
        expect(page.locator('#tx-preview')).to_be_visible();stage_field(page,'#tx-new-0',1234)
        h4=confirm_preview(page);wait_head(page,h4);expect(f.locator('#app')).to_have_text('done')
        assert value(page,'#value')['rpc']==1234 and 'forged' not in value(page,'#value')
        # JSON import uses the same preview, including escaping and replacement.
        for imported in [{'n':1},{'n':2}]:
            page.locator('#json-file').evaluate("""(e,raw)=>{const dt=new DataTransfer();dt.items.add(new File([raw],'doc.json',{type:'application/json'}));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""",json.dumps(imported))
            expect(page.locator('#tx-preview')).to_be_visible();stage_field(page,'#tx-path','/импорт~1~0');stage_field(page,'#tx-new-0',imported)
            if imported['n']==2:stage_field(page,'#tx-old-0',{'n':1})
            h4=confirm_preview(page);wait_head(page,h4)
            page.wait_for_function("document.getElementById('json-file').files.length===0")
        assert value(page,'#value')['импорт/~']=={'n':2}
        # Test-only report of actual script execution. Exact source hash/ranges,
        # not a claim of statements/branches coverage or full sandbox target coverage.
        raw=cdp.send('Profiler.takePreciseCoverage')['result']
        out=[]
        for script in raw:
            try:source=cdp.send('Debugger.getScriptSource',{'scriptId':script['scriptId']}).get('scriptSource','')
            except Exception:continue
            if 'Доверенная системная оболочка /5' in source or 'Единая темпоральная JSON-БД' in source or 'Bootstrap изолированного документа' in source:
                out.append({'url':script['url'],'sha256':hashlib.sha256(source.encode()).hexdigest(),'source':source,'functions':script['functions']})
        dest=os.environ.get('HDBMS_NATIVE_COVERAGE')
        if dest:
            Path(dest).mkdir(parents=True,exist_ok=True)
            (Path(dest)/('native49-'+kind+'.json')).write_text(json.dumps(out,ensure_ascii=False),encoding='utf8')
        assert out and any('Доверенная системная оболочка /5' in s['source'] for s in out)
        cdp.send('Profiler.stopPreciseCoverage');cdp.detach()
        assert not errors,errors
        print('N49 NATIVE EXACT PREVIEW PASS',kind,browser.version,'scripts',len(out),flush=True)
        page.close()
    assert not network,network
    ctx.close();browser.close()
