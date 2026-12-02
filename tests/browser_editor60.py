"""U1 native editor witness, exact production HTML/XML, file and test HTTPS."""
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json,os,re,ssl,subprocess
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
from browser_editor_helpers import open_editor,close_editor,draft,fill_patch,submit_patch,exact_value,read_value,debug_value,select_value,help_roundtrip

ROOT=Path(__file__).resolve().parents[1]
def input_json(page,name,raw):
    # Playwright rejects lower-case XHTML tagName; use actual native FileList
    # and change event, as the existing browser_n3 XML container-import witness.
    if 'xml' in page.evaluate('document.contentType'):
        page.locator('#json-file').evaluate("""(e,p)=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(p.raw)],p.name,{type:'application/json'}));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""",{'name':name,'raw':list(raw)})
    else:page.locator('#json-file').set_input_files({'name':name,'mimeType':'application/json','buffer':raw})
    page.wait_for_function("document.getElementById('json-file').value==='' ")
def selected(page,pointer):
    page.locator('#ed-pointer').fill(pointer);page.locator('#ed-read').click()
    expect(page.locator('#ed-exact')).to_be_visible()
def commit(page):
    expect(page.locator('#tx-preview')).to_be_visible()
    candidate=page.locator('#tx-candidate').text_content().split(': ',1)[1]
    page.locator('#tx-confirm').click()
    expect(page.locator('#tx-preview')).to_have_count(0)
    expect(page.locator('#current-root')).to_have_text(candidate)
    page.wait_for_function("!document.getElementById('json-editor').inert")
    return candidate
def append_raw(page,ops):
    fill_patch(page,json.dumps(ops,ensure_ascii=False))
    page.locator('#ed-append').click()
    page.wait_for_function("document.getElementById('patch-text').value==='' ")
    expect(page.locator('#ed-apply')).to_be_enabled()
def viewport(page):
    return page.evaluate("""()=>{const e=document.getElementById('json-editor'),r=e.getBoundingClientRect();
      let n=0,w=document.createTreeWalker(e,NodeFilter.SHOW_ALL);while(w.nextNode())n++;
      return {width:r.width,height:r.height,viewport:[innerWidth,innerHeight],nodes:n,rows:e.querySelectorAll('.ed-row').length};}""")

def app_viewport(page):
    m=page.evaluate("""()=>{const r=document.querySelector('#entry-area iframe').getBoundingClientRect(),
      status=document.getElementById('status').getBoundingClientRect(),bar=document.querySelector('header'),toolbar=bar.getBoundingClientRect();
      return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,
        statusBottom:status.bottom,toolbarBottom:toolbar.bottom,viewport:[innerWidth,innerHeight],
        toolbarHeight:toolbar.height,toolbarScroll:[bar.scrollWidth,bar.clientWidth],
        controls:[...document.querySelectorAll('header button, header input:not([hidden])')].map(e=>{const b=e.getBoundingClientRect();return {id:e.id,left:b.left,right:b.right,top:b.top,bottom:b.bottom,hit:document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===e};}),
        scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight]};}""")
    w,h=m['viewport']
    assert abs(m['left'])<=1 and abs(m['right']-w)<=1 and abs(m['bottom']-h)<=1,m
    assert abs(m['top']-m['statusBottom'])<=1 and m['top']>=m['toolbarBottom'] and m['height']>0,m
    assert m['scroll'][0]<=w and m['scroll'][1]<=h,m
    assert m['toolbarScroll'][0]<=m['toolbarScroll'][1]+1,m
    for c in m['controls']:
        assert c['left']>=-1 and c['right']<=w+1 and c['top']>=0 and c['bottom']<=m['toolbarBottom']+1 and c['hit'],c
    if w<=480:assert m['toolbarHeight']>70,m
    return m

with TemporaryDirectory(prefix='hdbms60-native-') as td,sync_playwright() as pw:
    tmp=Path(td)
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',str(tmp/'key.pem'),'-out',str(tmp/'cert.pem')],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(tmp/'cert.pem',tmp/'key.pem')
    server.socket=tls.wrap_socket(server.socket,server_side=True)
    Thread(target=server.serve_forever,daemon=True).start()
    origin='https://127.0.0.1:'+str(server.server_port)+'/'
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True,ignore_https_errors=True,viewport={'width':1440,'height':900})
    network=[]
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) and not r.url.startswith(origin) else None)
    ctx.route('http**/*',lambda r:r.continue_() if r.request.url.startswith(origin) else r.abort())
    block_service_workers(ctx,network)
    try:
        for transport in ['file','https']:
            for kind in ['html','xml']:
                page=ctx.new_page();errors=[];downloads=[];prompts=[];choices={'discard':True,'stop':True,'refuse':None}
                page.on('pageerror',lambda e:errors.append(str(e)));page.on('download',lambda d:downloads.append(d))
                def dialog(d):
                    if d.type=='prompt':
                        value=prompts.pop(0) if prompts else d.default_value
                        if value is None:d.dismiss()
                        else:d.accept(value)
                    elif choices['refuse'] and choices['refuse'] in d.message:d.dismiss()
                    elif 'Отбросить несохранённый' in d.message and not choices['discard']:d.dismiss()
                    elif 'Остановить приложение' in d.message and not choices['stop']:d.dismiss()
                    else:d.accept()
                page.on('dialog',dialog)
                url=(ROOT/'dist'/f'html_dbms.{kind}').as_uri() if transport=='file' else origin+f'html_dbms.{kind}'
                page.goto(url);page.wait_for_function('!!globalThis.HTML_DBMS')
                assert page.evaluate('isSecureContext && !!crypto.subtle')
                expect(page.locator('#json-editor')).to_be_hidden();assert page.locator('#value').count()==0
                # Diagnostic without complete proof or selected head.
                assert debug_value(page)['status']=='unselected'
                page.locator('#new-db').click();page.wait_for_function("document.getElementById('current-root').textContent.length===64")
                g=page.locator('#current-root').text_content();assert read_value(page)=={'entry':None}
                open_editor(page);m=viewport(page);assert [m['width'],m['height']]==m['viewport'] and m['nodes']<=4096 and m['rows']<=512
                # Dirty Save: cancel preserves draft, explicit discard saves committed data.
                append_raw(page,[{'op':'add','path':'/secret','value':'N60_UNCOMMITTED_SENTINEL'}])
                selected(page,'/secret');assert exact_value(page)=='N60_UNCOMMITTED_SENTINEL'
                help_roundtrip(page,'#ed-help');assert json.loads(page.locator('#value').text_content())=='N60_UNCOMMITTED_SENTINEL'
                choices['discard']=False;before=len(downloads);page.locator('#ed-save').click()
                expect(page.locator('#json-editor')).to_be_visible();assert len(downloads)==before and page.locator('#current-root').text_content()==g
                choices['discard']=True
                with page.expect_download() as d:page.locator('#ed-save').click()
                save=tmp/f'dirty-{transport}.{kind}';d.value.save_as(save)
                assert 'N60_UNCOMMITTED_SENTINEL' not in save.read_text('utf8')
                expect(page.locator('#json-editor')).to_be_hidden();assert read_value(page)=={'entry':None}
                # Sequential local edits: all six types, special keys, text mode.
                malicious='<img src="https://n60.invalid/evil" onerror="window.evil=1"><script>window.evil=1</script>'
                long='x'*4093+'😀'+'\\\n"'*2500
                ops=[{'op':'add','path':'/doc','value':{'':None,'a/b':False,'~':1.5,'__proto__':malicious,'array':[1,2,3],'text':long}}]
                append_raw(page,ops);assert page.locator('#current-root').text_content()==g
                selected(page,'/doc/a~1b');page.locator('#ed-edit-value').click()
                select_value(page,'#ed-type','string');page.locator('#ed-value-text').fill('"changed😀"')
                page.locator('#ed-value-append').click()
                selected(page,'/doc/a~1b');assert exact_value(page)=='changed😀'
                selected(page,'/doc/text');page.locator('#ed-exact').click()
                first=page.locator('#value').text_content();page.locator('#ed-text-next').click();page.locator('#ed-text-prev').click()
                assert page.locator('#value').text_content()==first
                selected(page,'/doc/array/0')
                prompts.append('2');page.locator('#ed-properties').get_by_role('button',name='Переименовать / переместить').click()
                selected(page,'/doc/array');assert exact_value(page)==[2,3,1]
                selected(page,'/doc/__proto__');assert exact_value(page)==malicious
                assert page.evaluate('typeof window.evil')=='undefined'
                selected(page,'/doc/a~1b');page.locator('#ed-properties').get_by_role('button',name='Копировать поддерево').click()
                prompts.append('/doc/copied');page.locator('#ed-properties').get_by_role('button',name='Вставить поддерево').click()
                selected(page,'/doc/copied');assert exact_value(page)=='changed😀'
                selected(page,'/doc');page.locator('#ed-search').fill('changed😀');page.locator('#ed-find').click()
                expect(page.locator('#ed-message')).to_contain_text('2 результатов')
                page.locator('#ed-stop').click()
                assert page.locator('#current-root').text_content()==g
                page.locator('#ed-apply').click();expect(page.locator('#tx-ordinal')).to_have_text('1 / 4')
                help_roundtrip(page,'#tx-help')
                h=commit(page);close_editor(page)
                expected={'entry':None,'doc':{'':None,'a/b':'changed😀','~':1.5,'__proto__':malicious,'array':[2,3,1],'text':long,'copied':'changed😀'}}
                assert read_value(page)==expected
                # History/Debug selected authenticated event, then whole snapshot.
                debug=debug_value(page,close=False);assert debug['previous']==g and debug['head']==h and len(debug['payload'])==4 and 'dictionaryPatch' in debug
                last_page=page.locator('#value').text_content();help_roundtrip(page,'#ed-help');assert page.locator('#value').text_content()==last_page
                close_editor(page)
                open_editor(page,'history')
                page.locator('#ed-documents').get_by_role('button',name=re.compile(r'^0 · genesis')).click()
                expect(page.locator('#ed-exact')).to_be_visible();assert exact_value(page)['payload']=={'entry':None}
                help_roundtrip(page,'#ed-help');assert json.loads(page.locator('#value').text_content())['payload']=={'entry':None}
                page.locator('#ed-documents').get_by_role('button',name='Открыть снимок всей БД').click()
                expect(page.locator('#current-root')).to_have_text(g);assert read_value(page)=={'entry':None}
                page.locator('#head').fill(h);page.locator('#open-head').click();expect(page.locator('#current-root')).to_have_text(h)
                # Independent native action witnesses: cancellation, import/export,
                # navigation, collision, text edit and dirty mode switch.
                # Navigate actual rows, document shortcuts and breadcrumb stack.
                open_editor(page)
                docs=page.locator('#ed-documents');tree=page.locator('#ed-tree')
                docs.get_by_role('button',name=re.compile(r'^"doc" · object')).click()
                tree.locator('.ed-row').filter(has_text='"array"').get_by_role('button',name='▸').click()
                tree.get_by_role('button',name=re.compile(r'^"0" · number')).click()
                assert exact_value(page)==2
                tree.get_by_role('button',name=re.compile(r'^↳ "doc"')).click()
                expect(tree.get_by_role('button',name=re.compile(r'^"array" · array'))).to_be_visible()
                tree.get_by_role('button',name='К корню').click()
                expect(tree.get_by_role('button',name=re.compile(r'^"entry" · null'))).to_be_visible()
                docs.get_by_role('button',name='Вся БД').click()
                draft(page)
                selected(page,'/doc')
                props=page.locator('#ed-properties')
                btn=lambda name:props.get_by_role('button',name=name,exact=True)
                btn('Вставить поддерево').click()
                expect(page.locator('#ed-message')).to_contain_text('Буфер пуст')
                prompts.append(None);btn('Добавить').click()
                prompts.extend(['7',None]);btn('Добавить').click()
                prompts.extend(['7','~']);choices['refuse']='Поле существует'
                btn('Добавить').click();choices['refuse']=None
                selected(page,'/doc/~0');assert exact_value(page)==1.5
                selected(page,'/doc');prompts.extend(['7','scratch']);btn('Добавить').click()
                selected(page,'/doc/scratch');assert exact_value(page)==7
                selected(page,'/doc/scratch');choices['refuse']='Удалить выбранный'
                btn('Удалить').click();choices['refuse']=None
                selected(page,'/doc/scratch');assert exact_value(page)==7
                selected(page,'/doc/scratch');btn('Удалить').click()
                selected(page,'/doc');assert 'scratch' not in exact_value(page)
                selected(page,'/doc/a~1b');prompts.append(None);btn('Переименовать / переместить').click()
                prompts.append('a/b');btn('Переименовать / переместить').click()
                prompts.append('~');choices['refuse']='Поле существует'
                btn('Переименовать / переместить').click();choices['refuse']=None
                selected(page,'/doc/a~1b');assert exact_value(page)=='changed😀'
                selected(page,'/doc/a~1b');page.locator('#ed-edit-value').click()
                page.locator('#ed-value-text').fill('"discarded"');btn('Отмена изменения').click()
                selected(page,'/doc/a~1b');assert exact_value(page)=='changed😀'
                selected(page,'/doc');page.locator('#ed-exact').click();btn('К свойствам').click()
                expect(page.locator('#ed-exact')).to_be_visible()
                # Append to actual array using the array-specific UI, then verify
                # text-editor refusal when unappended Patch text would be lost.
                selected(page,'/doc/array');prompts.extend(['4','-']);btn('Добавить').click()
                selected(page,'/doc/array');assert exact_value(page)==[2,3,1,4]
                selected(page,'/doc/a~1b');page.locator('#patch-text').fill('[{"op":"test","path":"/entry","value":null}]')
                choices['refuse']='Отбросить не добавленный'
                page.locator('#ed-edit-value').click();choices['refuse']=None
                expect(page.locator('#ed-value-text')).to_have_count(0)
                assert page.locator('#patch-text').evaluate('e=>e.value')!=''
                page.locator('#ed-edit-value').click();expect(page.locator('#ed-value-text')).to_be_visible()
                btn('Отмена изменения').click()
                selected(page,'/doc/a~1b')
                # Exact pointer fallback when clipboard write is denied by host.
                page.evaluate("""()=>{const c=navigator.clipboard;window.n60Clip=c.writeText;c.writeText=async()=>{throw Error('denied')};}""")
                prompts.append(None)
                btn('Копировать путь').click()
                page.evaluate("()=>{navigator.clipboard.writeText=window.n60Clip;delete window.n60Clip;}")
                # Invalid UTF-8 and valid strict import through the real input.
                input_json(page,'bad.json',b'\xff')
                expect(page.locator('#ed-message')).to_contain_text('encoded')
                page.locator('#json-file').evaluate("""e=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(HTML_DBMS.LIMITS.recordBytes+1)],'oversized.json'));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""")
                expect(page.locator('#ed-message')).to_contain_text('RESOURCE_LIMIT')
                prompts.append(None);input_json(page,'cancelled.json',b'{}')
                prompts.append('imported')
                input_json(page,'imported.json',b'{"n":1}')
                selected(page,'/imported');assert exact_value(page)=={'n':1}
                # Dirty mode switch refusal keeps the draft; discard restores proof.
                choices['discard']=False
                page.locator('#ed-mode').evaluate('(e)=>{e.value="history";e.dispatchEvent(new Event("change",{bubbles:true}));}')
                assert page.locator('#ed-mode').evaluate('e=>e.value')=='data'
                selected(page,'/imported');assert exact_value(page)=={'n':1}
                page.locator('#ed-close').click();expect(page.locator('#json-editor')).to_be_visible()
                choices['discard']=True;page.locator('#ed-discard').click()
                expect(page.locator('#ed-edit')).to_be_enabled()
                selected(page,'/doc');assert exact_value(page)==expected['doc']
                selected(page,'/doc');choices['refuse']='Экспортировать точный'
                page.locator('#ed-export').click();expect(page.locator('#json-editor')).to_be_visible()
                choices['refuse']=None
                with page.expect_download() as ex:page.locator('#ed-export').click()
                dest=tmp/f'export-{transport}-{kind}.json';ex.value.save_as(dest)
                assert json.loads(dest.read_text('utf8'))==expected['doc']
                expect(page.locator('#json-editor')).to_be_hidden()
                assert page.locator('#current-root').text_content()==h
                # Publication controls stay ordinary trusted operations, never
                # applying draft P. Exercise both refusal and accepted metadata changes.
                page.locator('#info-toggle').click()
                choices['refuse']='Снять публикацию'
                page.locator('#hide-head').click();choices['refuse']=None
                page.locator('#hide-head').click()
                expect(page.locator('#store-summary')).to_contain_text('не опубликована')
                choices['refuse']='Опубликовать IDH'
                page.locator('#publish').click();choices['refuse']=None
                expect(page.locator('#store-summary')).to_contain_text('не опубликована')
                page.locator('#publish').click()
                expect(page.locator('#store-summary')).not_to_contain_text('не опубликована')
                page.locator('#publish').click()
                assert page.locator('#current-root').text_content()==h
                page.locator('#info-toggle').click()
                # Entry launch and explicit revocation on editor open.
                append_raw(page,[{'op':'replace','path':'/entry','value':{'type':'application/javascript','source':'export function main(db,mount){mount.textContent="N60_APP_READY"}'}}])
                page.locator('#ed-apply').click();h=commit(page);close_editor(page)
                assert page.locator('iframe').count()==0
                choices['refuse']='Запустить JavaScript'
                page.locator('#launch-entry').click();choices['refuse']=None
                assert page.locator('iframe').count()==0
                open_editor(page)
                # A stale/inert launch DOM callback must not bypass editor isolation.
                page.locator('#launch-entry').evaluate('e=>e.click()')
                assert page.locator('iframe').count()==0
                close_editor(page)
                page.locator('#launch-entry').click()
                page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
                for _ in range(200):
                    children=[f for f in page.frames if f!=page.main_frame and not f.is_detached()]
                    if len(children)==1:break
                    page.wait_for_timeout(50)
                assert len(children)==1
                expect(children[0].locator('#app')).to_have_text('N60_APP_READY')
                for width,height in [(1920,1080),(900,600),(480,640),(320,568),(640,360),(1440,900)]:
                    page.set_viewport_size({'width':width,'height':height})
                    print('N60 APP VIEWPORT',transport,kind,json.dumps(app_viewport(page)),flush=True)
                    assert children[0] in page.frames and not children[0].is_detached()
                    expect(children[0].locator('#app')).to_have_text('N60_APP_READY')
                choices['stop']=False;page.locator('#editor-toggle').click()
                expect(page.locator('#json-editor')).to_be_hidden();expect(page.locator('#entry-area iframe')).to_have_count(1)
                choices['stop']=True;open_editor(page);expect(page.locator('#entry-area iframe')).to_have_count(0);close_editor(page);assert page.locator('iframe').count()==0
                assert not errors,errors
                print('N60 NATIVE EDITOR PASS',transport,kind,browser.version,json.dumps(m),flush=True)
                page.close()
        # Actual approved synthetic deliverable, not a generated mock.
        cash=os.environ.get('HDBMS_CASH_DEMO')
        if cash:
            page=ctx.new_page();page.on('dialog',lambda d:d.accept());page.goto(Path(cash).resolve().as_uri())
            expect(page.locator('#launch-entry')).to_be_visible();assert page.locator('#json-editor').is_hidden()
            screenshot=os.environ.get('HDBMS_EDITOR_SCREENSHOTS')
            if screenshot:
                out=Path(screenshot);out.mkdir(parents=True,exist_ok=True);page.screenshot(path=out/'cash-collapsed.png')
            import time
            t=time.perf_counter();open_editor(page);open_ms=(time.perf_counter()-t)*1000
            selected(page,'/transactions/rows');m=viewport(page)
            assert m['nodes']<=4096 and m['rows']<=512
            if screenshot:page.screenshot(path=out/'cash-editor.png')
            print('N60 SYNTHETIC EDITOR',json.dumps({'openMs':open_ms,**m}),flush=True)
            close_editor(page)
            page.locator('#launch-entry').click()
            cash_frame=page.frame_locator('#entry-area iframe')
            expect(cash_frame.locator('.cash-wrap')).to_be_visible()
            cash_child=next(f for f in page.frames if f!=page.main_frame)
            for width,height in [(1920,1080),(900,600),(480,640),(320,568),(640,360),(1440,900)]:
                page.set_viewport_size({'width':width,'height':height})
                print('N60 CASH APP VIEWPORT',json.dumps(app_viewport(page)),flush=True)
                assert cash_child in page.frames and not cash_child.is_detached()
                expect(cash_frame.locator('.cash-wrap')).to_be_visible()
            if screenshot:page.screenshot(path=out/'cash-app-full.png')
            page.close()
        assert not network,network
    finally:
        ctx.close();browser.close();server.shutdown();server.server_close()
