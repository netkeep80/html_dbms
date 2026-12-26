"""Trusted host compensation through actual toolbar and sandbox UI, offline."""
import json,re
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
HTML=ROOT/'dist/html_dbms.html'
SOURCE="""export async function main(api,root){
  root.innerHTML='<button id="write">Write</button><button id="forge">Forge</button><p id="result"></p>';
  const result=root.querySelector('#result');result.textContent=String(await api.read('/n'));
  root.querySelector('#write').onclick=async()=>{try{await api.patch([{op:'replace',path:'/n',value:2}]);result.textContent=String(await api.read('/n'));}catch(e){result.textContent=e.message;}};
  root.querySelector('#forge').onclick=async()=>{try{await api.patch([{op:'test',path:'/n',value:1,'html-dbms:history-move':{direction:'undo',target:'fake'}}]);result.textContent='unexpected';}catch(e){result.textContent=e.message;}};
}"""
with sync_playwright() as pw,TemporaryDirectory() as tmp:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(offline=True,accept_downloads=True)
    page=ctx.new_page();errors=[];dialogs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def on_dialog(d):
        dialogs.append(d.message)
        if d.message.startswith('Запустить JavaScript приложения'):d.accept()
        else:d.dismiss()
    page.on('dialog',on_dialog)
    page.goto(HTML.as_uri())
    expect(page.locator('#status')).to_contain_text('Пустой')
    root={'entry':{'type':'application/javascript','source':SOURCE},'n':1}
    packed=page.evaluate("""async root=>{const db=HTML_DBMS,s=db.newStore();db.commit(s,(await db.genesis(s,root,{publish:true})).stage);return JSON.stringify(db.snapshot(s))}""",root)
    fixture=Path(tmp)/'fixture.html'
    fixture.write_text(re.sub(r'<script id="db-store" type="application/json">[\s\S]*?</script>',lambda _: '<script id="db-store" type="application/json">'+packed.replace('<','\\u003c')+'</script>',HTML.read_text('utf8')),encoding='utf8')
    page.goto(fixture.as_uri())
    def head():return page.locator('#head').input_value()
    expect(page.locator('#launch-entry')).to_be_visible()
    genesis=head()
    def launch(value):
        page.locator('#launch-entry').click()
        f=page.frame_locator('#entry-area iframe')
        expect(f.locator('#result')).to_have_text(str(value))
        return f
    def save(name):
        path=Path(tmp)/(name+'.html')
        with page.expect_download() as d:page.locator('#save').click()
        d.value.save_as(path)
        raw=re.search(r'<script id="db-store" type="application/json">([\s\S]*?)</script>',path.read_text('utf8'))[1]
        return path,json.loads(raw)
    def retained(before,after):
        assert len(after['records'])==len(before['records'])+1
        assert all(after['records'][k]==v for k,v in before['records'].items())
    def preview(direction,confirm):
        before=head()
        page.locator('#history-'+direction).click()
        expect(page.locator('#tx-preview')).to_be_visible()
        assert head()==before
        expect(page.locator('#tx-history-warning')).to_contain_text('несохранённый ввод')
        page.locator('#tx-confirm' if confirm else '#tx-cancel').click()
        expect(page.locator('#tx-preview')).to_have_count(0)
        if confirm:
            expect(page.locator('#launch-entry')).to_be_visible()
            assert head()!=before
        else:
            expect(page.locator('#status')).to_contain_text('Отменено')
            assert head()==before
    f=launch(1)
    f.locator('#forge').click()
    expect(f.locator('#result')).to_contain_text('INVALID_PATCH')
    assert head()==genesis
    f.locator('#write').click()
    expect(page.locator('#tx-preview')).to_be_visible()
    page.locator('#tx-confirm').click()
    expect(f.locator('#result')).to_have_text('2')
    edited=head();_,before=save('edited')
    preview('undo',False)
    expect(f.locator('#result')).to_have_text('2')
    assert save('cancelled')[1]==before
    preview('undo',True)
    path,undone=save('undone');retained(before,undone)
    f=launch(1)
    # Reopen a physically saved container; no cached cursor is available.
    page.goto(path.as_uri());expect(page.locator('#launch-entry')).to_be_visible()
    preview('redo',True);_,redone=save('redone');retained(undone,redone)
    launch(2)
    tip=head()
    page.locator('#history-undo').click();expect(page.locator('#tx-preview')).to_be_visible()
    # Actual head field transition revokes the staged transaction.
    page.locator('#head').fill(edited);expect(page.locator('#tx-preview')).to_have_count(0)
    page.locator('#head').fill(tip);page.locator('#open-head').click()
    expect(page.locator('#current-root')).to_have_text(tip)
    assert save('stale')[1]==redone
    # No destructive overwrite of a historical successor.
    page.locator('#head').fill(edited);page.locator('#open-head').click()
    expect(page.locator('#current-root')).to_have_text(edited)
    page.locator('#history-undo').click()
    expect(page.locator('#status')).to_contain_text('SUCCESSOR_OCCUPIED')
    assert save('historical')[1]==redone
    # G152 D04: even ordinary sandbox patch cannot overwrite a successor.
    f=launch(2);f.locator('#write').click()
    expect(f.locator('#result')).to_contain_text('SUCCESSOR_OCCUPIED')
    expect(page.locator('#tx-preview')).to_have_count(0)
    assert head()==edited and save('historical-app-write')[1]==redone

    assert all(x.startswith('Запустить JavaScript приложения') for x in dialogs),dialogs
    assert not errors,errors
    ctx.close();browser.close()
    print('Native host compensation: cancel, exact append, relaunch, reopen, occupied refusal PASS')
