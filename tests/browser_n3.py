"""Native file:// production HTML/XML; no shim; isolated synthetic data."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
import json
ROOT=Path(__file__).resolve().parents[1]
with TemporaryDirectory(prefix='hdbms-n3-') as tmp,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True);network=[]
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    ctx.route('http**/*',lambda r:r.abort())
    block_service_workers(ctx,network)
    for kind in ('html','xml'):
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri());page.wait_for_function('!!globalThis.HTML_DBMS')
        assert page.evaluate('isSecureContext && !!crypto.subtle && HTML_DBMS.VERSION==="HTML_DBMS/5"')
        page.locator('#patch-text').fill('{"a":[1],"b":{"":null},"entry":null}')
        page.locator('#new-db').click();page.wait_for_function("document.getElementById('head').value.length===64")
        g=page.locator('#head').evaluate('e=>e.value')
        page.locator('#patch-text').fill('[{"op":"add","path":"/a/-","value":2},{"op":"replace","path":"/b/","value":true}]')
        page.locator('#apply-patch').click();page.wait_for_function('g=>document.getElementById("head").value!==g && document.getElementById("head").value.length===64',arg=g)
        h=page.locator('#head').evaluate('e=>e.value');assert json.loads(page.locator('#value').inner_text())=={'a':[1,2],'b':{'':True},'entry':None}
        page.locator('#patch-text').fill('[{"op":"add","path":"/bad","value":9007199254740993}]')
        page.locator('#apply-patch').click();page.wait_for_function("document.getElementById('status').textContent.includes('INVALID_NUMBER')")
        assert page.locator('#head').evaluate('e=>e.value')==h
        page.locator('#debug-toggle').click();page.wait_for_function("document.getElementById('debug-raw').textContent.includes('dictionaryPatch')")
        with page.expect_download() as dl:page.locator('#save').click()
        saved=Path(tmp)/f'saved.{kind}';dl.value.save_as(saved)
        assert 'dictionaryPatch' not in saved.read_text('utf8').split('id="debug-raw"')[1].split('</pre>')[0]
        other=ctx.new_page();other.on('dialog',lambda d:d.accept());other.goto(saved.as_uri());other.wait_for_function('h=>document.getElementById("head").value===h && document.getElementById("value").textContent.length>0',arg=h)
        assert json.loads(other.locator('#value').inner_text())['a']==[1,2]
        other.locator('#head').fill(g);other.locator('#open-head').click();other.wait_for_function("document.getElementById('value').textContent.includes('1')")
        assert json.loads(other.locator('#value').inner_text())['a']==[1]
        other.close();assert not errors,errors
        # Native whole-DB sandbox, only three methods, denied direct access and explicit launch.
        code="export async function main(db,mount){let blocked=false;try{void parent.document}catch(e){blocked=true}let v=await db.read('/a');let r=await db.patch([{op:'add',path:'/a/-',value:3}]);mount.textContent=JSON.stringify({keys:Object.keys(db).sort(),blocked,v,head:r.head})}"
        page.locator('#patch-text').fill(json.dumps([{'op':'replace','path':'/entry','value':{'type':'application/javascript','source':code}}]))
        page.locator('#apply-patch').click();page.locator('#launch-entry').wait_for();assert page.locator('iframe').count()==0
        page.locator('#launch-entry').click();page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
        for _ in range(200):
            children=[f for f in page.frames if f!=page.main_frame and not f.is_detached()]
            if len(children)==1:break
            page.wait_for_timeout(50)
        assert len(children)==1,[(f.url,f.name) for f in page.frames]
        f=children[0]
        expect(f.locator('#app')).to_contain_text('blocked',timeout=20000)
        v=json.loads(f.locator('#app').inner_text());assert v['keys']==['getHead','patch','read'] and v['blocked'] and v['v']==[1,2]
        assert json.loads(page.locator('#value').inner_text())['a']==[1,2,3]
        assert not errors,errors
        print('N3 NATIVE PRODUCTION PASS',kind,browser.version,flush=True);page.close()
    assert not network,network
    ctx.close();browser.close()
