"""Native error/state and cancellation witnesses on exact HTML/XML containers.
Fault injection affects only WebCrypto or browser host services, not production
code, store, proof or editor internals. Trusted DOM stale callbacks are tested
separately from ordinary visible user actions.
"""
from pathlib import Path
import json
import re
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
from browser_network import block_service_workers
from browser_editor_helpers import open_editor,close_editor,create_database,read_value,draft,fill_patch,submit_patch,exact_value,select_value
ROOT=Path(__file__).resolve().parents[1]

def settled(page):
    page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')

def head(page):
    return page.locator('#current-root').text_content()

def selected(page,pointer):
    page.locator('#ed-pointer').fill(pointer)
    page.locator('#ed-read').click()
    expect(page.locator('#ed-exact')).to_be_visible()

def apply(page,ops):
    fill_patch(page,json.dumps(ops,ensure_ascii=False))
    submit_patch(page)
    expect(page.locator('#tx-preview')).to_be_visible()
    candidate=page.locator('#tx-candidate').text_content().split(': ',1)[1]
    page.locator('#tx-confirm').click()
    expect(page.locator('#current-root')).to_have_text(candidate)
    expect(page.locator('#tx-preview')).to_have_count(0)
    close_editor(page)
    return candidate

def hold_decrypt(page):
    page.evaluate("""()=>{const sub=crypto.subtle,original=sub.decrypt;const g=window.n60Gate={};
        sub.decrypt=async function(...args){const out=await original.apply(this,args);g.entered=true;
        await new Promise(r=>g.release=r);g.returned=true;return out;};
        g.restore=()=>{sub.decrypt=original;};}""")

def release_decrypt(page):
    page.evaluate('()=>{n60Gate.restore();n60Gate.release();}')
    page.wait_for_function('n60Gate.returned')
    settled(page)

def break_decrypt(page):
    page.evaluate("""()=>{const sub=crypto.subtle,original=sub.decrypt;sub.decrypt=async()=>{throw Error('injected authentication fault');};window.restoreN60=()=>{sub.decrypt=original;};}""")

with TemporaryDirectory(prefix='n60-faults-') as td,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True,viewport={'width':1440,'height':900})
    requests=[]
    ctx.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
    ctx.route('http**/*',lambda r:r.abort());block_service_workers(ctx,requests)
    try:
        for kind in ('html','xml'):
            page=ctx.new_page();refuse={'text':None};errors=[];downloads=[]
            def dialog(d):
                if refuse['text'] and refuse['text'] in d.message:d.dismiss()
                elif d.type=='prompt':d.dismiss()
                else:d.accept()
            page.on('dialog',dialog);page.on('pageerror',lambda e:errors.append(str(e)));page.on('download',lambda d:downloads.append(d))
            source=ROOT/'dist'/f'html_dbms.{kind}'
            page.goto(source.as_uri())
            create_database(page,json.dumps({'entry':None,'b':{'x':1,'y':2},'big':'x'*(1024*1024),'items':list(range(130))}))
            h=head(page)
            open_editor(page)
            # Stale callback from a genuinely removed tree row cannot select
            # a node in a newer view. No fabricated private handles.
            page.evaluate("""()=>{window.oldRow=document.querySelector('#ed-tree .ed-row button').onclick;}""")
            selected(page,'/b/x')
            page.evaluate('()=>window.oldRow()')
            assert exact_value(page)==1
            selected(page,'/b/x')
            refuse['text']='Редактировать выбранный IDH'
            page.locator('#ed-edit').click();refuse['text']=None
            expect(page.locator('#ed-edit')).to_be_enabled()
            draft(page);selected(page,'/b/x');page.locator('#ed-edit-value').click()
            page.locator('#ed-value-text').fill('123')
            refuse['text']='Отбросить несохранённый'
            page.keyboard.press('Escape')
            expect(page.locator('#ed-value-text')).to_be_visible()
            assert page.locator('#ed-value-text').evaluate('e=>e.value')=='123'
            # Trusted host events that arrive after editor activation must
            # honor dirty refusal even though the ordinary panel is inert.
            for control in ('save','publish','hide-head'):
                page.locator('#'+control).evaluate('e=>e.click()')
                settled(page);expect(page.locator('#json-editor')).to_be_visible()
                assert head(page)==h and not downloads
            refuse['text']=None
            page.locator('#ed-properties').get_by_role('button',name='Отмена изменения').click()
            # Cancel before asynchronous search completes, then prove ordinary
            # node reads remain available.
            page.evaluate("""()=>{const $=id=>document.getElementById(id);$('ed-search').value='absent';$('ed-find').click();$('ed-find').click();$('ed-stop').click();}""")
            expect(page.locator('#ed-message')).to_contain_text('Поиск отменён')
            selected(page,'/b/x');assert exact_value(page)==1
            selected(page,'/b')
            page.locator('#ed-search').fill('')
            page.locator('#ed-find').click()
            expect(page.locator('#ed-message')).to_contain_text('INVALID_POINTER')
            selected(page,'/b')
            # A rejected explicit pointer must not leave a blank tree.
            page.locator('#ed-pointer').fill('/no-such-document');page.locator('#ed-read').click()
            expect(page.locator('#ed-message')).to_contain_text('INVALID_POINTER')
            expect(page.locator('#ed-tree h3')).to_have_text('Дерево JSON')
            expect(page.locator('#ed-exact')).to_be_visible()
            selected(page,'/b/x');assert exact_value(page)==1
            selected(page,'/b')
            # Rejection after search invalidates only the search cursor, not
            # the candidate or the ability to continue editing.
            page.locator('#ed-search').fill('y');page.locator('#ed-find').click()
            expect(page.locator('#ed-tree h3')).to_have_text('Результаты поиска')
            page.locator('#patch-text').fill('[{"op":"remove","path":"/missing"}]')
            page.locator('#ed-append').click()
            expect(page.locator('#ed-message')).to_contain_text('INVALID_POINTER')
            expect(page.locator('#ed-tree h3')).to_have_text('Дерево JSON')
            expect(page.locator('#ed-exact')).to_be_visible()
            expect(page.locator('#ed-apply')).to_be_disabled()
            selected(page,'/b/x');assert exact_value(page)==1
            selected(page,'/b')
            page.locator('#ed-search').fill('y')
            page.locator('#ed-find').click();expect(page.locator('#ed-tree h3')).to_have_text('Результаты поиска')
            page.locator('#patch-text').fill('[{"op":"replace","path":"/b/x","value":3}]')
            page.locator('#ed-append').click();expect(page.locator('#ed-apply')).to_be_enabled()
            selected(page,'/b/x');assert exact_value(page)==3
            refuse['text']='Применить черновик'
            page.locator('#ed-apply').click();refuse['text']=None
            expect(page.locator('#ed-apply')).to_be_enabled()
            expect(page.locator('#tx-preview')).to_have_count(0)
            page.locator('#ed-apply').click();expect(page.locator('#tx-preview')).to_be_visible()
            page.locator('#tx-cancel').click();expect(page.locator('#tx-preview')).to_have_count(0)
            expect(page.locator('#ed-edit')).to_be_enabled()
            selected(page,'/b/x');assert exact_value(page)==1
            close_editor(page);assert head(page)==h

            # History authentication fails after a valid proof is installed.
            # It must render a diagnostic, not pretend the event is readable.
            break_decrypt(page);open_editor(page,'history')
            expect(page.locator('#ed-message')).to_contain_text('broken')
            diagnostic=exact_value(page);assert diagnostic['status']=='broken' and diagnostic['code']=='INVALID_GCM'
            page.evaluate('restoreN60()');close_editor(page)
            assert read_value(page,'/b')=={'x':1,'y':2} and head(page)==h
            open_editor(page,'history')
            break_decrypt(page)
            page.locator('#ed-documents').get_by_role('button',name=re.compile(r'^0 · genesis')).click()
            expect(page.locator('#ed-message')).to_contain_text('unavailable')
            expect(page.locator('#ed-exact')).to_have_count(0)
            page.evaluate('restoreN60()')
            page.locator('#ed-documents').get_by_role('button',name='Снимок anchor').click()
            expect(page.locator('#json-editor')).to_be_hidden()
            expect(page.locator('#status')).to_contain_text('БД проверена и открыта')
            assert read_value(page,'/b/x')==1

            # Cancel a history replay at a real asynchronous decryption point.
            open_editor(page);hold_decrypt(page)
            select_value(page,'#ed-mode','history')
            page.wait_for_function('n60Gate.entered')
            page.keyboard.press('Escape');expect(page.locator('#json-editor')).to_be_hidden()
            release_decrypt(page)
            assert read_value(page,'/b/x')==1 and head(page)==h
            # Superseded validation must not overwrite the newer context notice.
            page.locator('#validation-toggle').click();hold_decrypt(page)
            page.locator('#verify').click();page.wait_for_function('n60Gate.entered')
            page.locator('#head').fill('')
            release_decrypt(page)
            expect(page.locator('#status')).not_to_contain_text('STALE_TRANSACTION')
            page.locator('#head').fill(h);page.locator('#open-head').click()
            expect(page.locator('#status')).to_contain_text('БД проверена и открыта')
            page.locator('#validation-toggle').click()
            # A stale file-read completion goes through run() rather than
            # verifySelected's own stale-result suppression.
            page.evaluate("""()=>{const original=File.prototype.arrayBuffer,g=window.n60File={};
              File.prototype.arrayBuffer=async function(){g.entered=true;await new Promise(r=>g.release=r);g.returned=true;return original.call(this);};
              g.restore=()=>{File.prototype.arrayBuffer=original;};
              const dt=new DataTransfer();dt.items.add(new File(['{}'],'stale.html'));const e=document.getElementById('input-html');
              e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""")
            page.wait_for_function('n60File.entered')
            page.locator('#head').fill('')
            page.evaluate('()=>{n60File.restore();n60File.release();}')
            page.wait_for_function("n60File.returned&&document.getElementById('input-html').value===''")
            expect(page.locator('#status')).not_to_contain_text('STALE_TRANSACTION')
            page.locator('#head').fill(h);page.locator('#open-head').click()
            expect(page.locator('#status')).to_contain_text('БД проверена и открыта')
            # Pending clipboard write keeps the host busy. A stale host
            # event during draft apply cannot produce a second transaction.
            open_editor(page);draft(page)
            page.locator('#patch-text').fill('[{"op":"replace","path":"/b/x","value":9}]')
            page.locator('#ed-append').click();expect(page.locator('#ed-apply')).to_be_enabled()
            page.evaluate("""()=>{const c=navigator.clipboard,original=c.writeText,g=window.n60Clip={};
               c.writeText=async()=>{g.entered=true;await new Promise(r=>g.release=r);g.returned=true;};
               g.restore=()=>{c.writeText=original;};document.getElementById('copy-head').click();}""")
            page.wait_for_function('n60Clip.entered')
            page.locator('#ed-apply').click()
            expect(page.locator('#ed-message')).to_contain_text('Запись уже выполняется')
            expect(page.locator('#tx-preview')).to_have_count(0)
            page.evaluate('()=>{n60Clip.restore();n60Clip.release();}')
            page.wait_for_function('n60Clip.returned');settled(page)
            selected(page,'/b/x');assert exact_value(page)==1
            close_editor(page);assert head(page)==h

            # Export must revoke its own plaintext blob, not retain the URL.
            page.evaluate("""()=>{const original=URL.revokeObjectURL;window.n60Revoked=0;URL.revokeObjectURL=function(url){window.n60Revoked++;return original.call(this,url);};window.restoreURL=()=>{URL.revokeObjectURL=original;};}""")
            open_editor(page);selected(page,'/b')
            with page.expect_download() as dl:page.locator('#ed-export').click()
            out=Path(td)/f'export-{kind}.json';dl.value.save_as(out)
            assert json.loads(out.read_text('utf8'))=={'x':1,'y':2}
            page.wait_for_function('n60Revoked===1',timeout=10000);page.evaluate('restoreURL()')

            # Invalid export type, invalid module syntax, custom export,
            # ordinary non-JS entry and missing entry.
            for entry in ({'type':'application/javascript','source':'export function main(){}','export':7},
                          {'type':'application/javascript','source':'export function main( {'},
                          {'type':'application/javascript','source':'export function run(db,mount){mount.textContent="CUSTOM_READY"}','export':'run'},
                          {'type':'text/plain','source':'not JS'}):
                h=apply(page,[{'op':'replace','path':'/entry','value':entry}])
                if entry['type']!='application/javascript':
                    expect(page.locator('#launch-entry')).to_have_count(0)
                else:
                    page.locator('#launch-entry').click()
                    if entry.get('export')==7:
                        expect(page.locator('#status')).to_contain_text('INVALID_JSON')
                        expect(page.locator('iframe')).to_have_count(0)
                    else:
                        page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
                        for _ in range(200):
                            children=[f for f in page.frames if f!=page.main_frame and not f.is_detached()]
                            if len(children)==1:break
                            page.wait_for_timeout(50)
                        assert len(children)==1
                        expect(children[0].locator('#app')).to_contain_text('CUSTOM_READY' if entry.get('export')=='run' else 'Ошибка запуска entry')
                assert read_value(page,'/entry')==entry
                if page.locator('#entry-area iframe').count():open_editor(page);close_editor(page)
            h=apply(page,[{'op':'remove','path':'/entry'}]);expect(page.locator('#launch-entry')).to_have_count(0)
            assert read_value(page,'/b')=={'x':1,'y':2}
            assert not errors,errors
            page.close()
            # Invalid physical store at initialization: editor must not claim
            # an available context, and no sandbox may be started.
            raw=source.read_text('utf8')
            bad,n=re.subn(r'(<script id="db-store" type="application/json">).*?(</script>)',lambda m:m[1]+'{}'+m[2],raw,flags=re.S)
            assert n==1
            path=Path(td)/f'invalid.{kind}';path.write_text(bad,encoding='utf8')
            page=ctx.new_page();page.goto(path.as_uri())
            expect(page.locator('#status')).not_to_have_text('')
            page.locator('#editor-toggle').click()
            expect(page.locator('#status')).to_contain_text('Контейнер не загружен')
            expect(page.locator('#json-editor')).to_be_hidden();expect(page.locator('iframe')).to_have_count(0)
            page.close()
            print('N60 NATIVE ERROR STATE/CANCEL/ENTRY PASS',kind,flush=True)
        assert not requests,requests
    finally:ctx.close();browser.close()
