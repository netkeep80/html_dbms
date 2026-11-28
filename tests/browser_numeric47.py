"""N0 witness of the unchanged shipped /4 starter and actual native MessagePort RPC."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
from browser_dual import frame, store_from_output
from browser_network import block_service_workers
import json

ROOT=Path(__file__).resolve().parents[1]
def run(ctx,tmp,kind):
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept('Numeric N0') if d.type=='prompt' else d.accept())
    page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri(),wait_until='domcontentloaded')
    assert page.evaluate('isSecureContext && !!crypto.subtle')
    expect(page.locator('#status')).to_contain_text('Контейнер пуст')
    page.locator('#new-db').click()
    app=frame(page)
    expect(app.locator('#db-title')).to_have_text('Numeric N0',timeout=20000)
    app.locator('#add-document').click()
    app.locator('#new-document-name').fill('doc')
    app.locator('#new-document-json').fill('{"n":9007199254740993,"z":-0,"u":1e-400,"f":1.00000000000000001}')
    app.locator('#create-document').click()
    expect(app.locator('#message')).to_contain_text('Документ создан',timeout=20000)
    assert json.loads(app.locator('#json').text_content())=={'n':9007199254740992,'z':0,'u':0,'f':1}
    app.locator('#edit-document').click()
    app.locator('#patch').fill('[{"op":"test","path":"/f","value":1.00000000000000002},{"op":"add","path":"/v","value":9.007199254740993e15}]')
    app.locator('#write').click()
    expect(app.locator('#message')).to_contain_text('Изменение записано',timeout=20000)
    assert json.loads(app.locator('#json').text_content())['v']==9007199254740992
    page.locator('#validation-toggle').click()
    page.locator('#verify').click()
    expect(page.locator('#validation-report')).to_contain_text('"status": "complete"')
    with page.expect_download() as dl:page.locator('#save').click()
    saved=tmp/f'numeric.{kind}';dl.value.save_as(saved)
    data=store_from_output(kind,saved.read_text('utf8'))
    assert data['format']=='HTML_DBMS/4'
    page.goto(saved.as_uri(),wait_until='domcontentloaded')
    app=frame(page)
    expect(app.locator('#db-title')).to_have_text('Numeric N0',timeout=20000)
    app.locator('#document-nav').get_by_role('button',name='doc',exact=True).click()
    expect(app.locator('#json')).to_contain_text('9007199254740992')
    assert json.loads(app.locator('#json').text_content())=={'n':9007199254740992,'z':0,'u':0,'f':1,'v':9007199254740992}
    assert not errors,errors
    page.close()
    print('NATIVE NUMERIC BASELINE /4 PASS',kind,'starter raw input -> rounded Number -> RPC -> authenticated save/reopen; defect reproduced, not fixed')

if __name__=='__main__':
    with TemporaryDirectory() as tmp,sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        ctx=browser.new_context(accept_downloads=True)
        network=[]
        block_service_workers(ctx,network)
        ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
        ctx.route('http**/*',lambda r:r.abort())
        for kind in ('html','xml'):run(ctx,Path(tmp),kind)
        assert not network,network
        ctx.close();browser.close()
