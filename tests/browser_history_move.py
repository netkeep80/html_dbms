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
    # The optional grant is made in the parent and is never saved.
    script="""export async function main(api,mount){
      const out=document.createElement('p');out.id='result';mount.append(out);
      async function show(){
        const h=await api.getHead(),v=await api.read('/items');
        mount.dispatchEvent(new CustomEvent('dbview',{detail:h}));
        out.textContent=JSON.stringify(v);
      }
      mount.addEventListener('dbchange',show);
      window.dirty=()=>mount.dispatchEvent(new CustomEvent('dbview',{detail:null}));
      window.report=show;
      window.patch=async ops=>{try{await api.patch(ops);await show();}catch(e){out.textContent=e.message;}};
      await show();
    }"""
    data={'entry':{'type':'application/javascript','source':script,'editCollection':'items'},'items':{},'other':{}}
    packed=page.evaluate("""async root=>{const db=HTML_DBMS,s=db.newStore();db.commit(s,(await db.genesis(s,root,{publish:true})).stage);return JSON.stringify(db.snapshot(s))}""",data)
    scoped=Path(tmp)/'scope.html'
    scoped.write_text(re.sub(r'<script id="db-store" type="application/json">[\s\S]*?</script>',lambda _: '<script id="db-store" type="application/json">'+packed.replace('<','\\u003c')+'</script>',HTML.read_text('utf8')),encoding='utf8')
    page.goto(scoped.as_uri())
    grant=page.locator('#launch-session');expect(grant).to_be_visible()
    grant.evaluate('b=>window.oldGrant=b')
    grant.click()
    f=page.frame_locator('#entry-area iframe')
    result=f.locator('#result')
    expect(result).to_have_text('{}')
    page.evaluate('oldGrant.click()')
    expect(page.locator('#status')).to_contain_text('STALE_TRANSACTION')
    def send(ops):result.evaluate("(e,ops)=>{e.textContent='pending';window.patch(ops)}",ops)
    a={'op':'test','path':'/items','value':{}}
    b={'op':'add','path':'/items/a~1b','value':{'n':1}}
    send([a,b]);expect(result).to_have_text('{"a/b":{"n":1}}')
    base=head()
    result.evaluate('()=>window.dirty()')
    page.locator('#history-undo').click()
    expect(page.locator('#status')).to_contain_text('Сначала завершите')
    assert head()==base
    result.evaluate('()=>window.report()')
    # F04. Undo of an addition and Redo of a deletion both remove a
    # record. A refusal must keep the original frame and exact store.
    before=save('before-undo')[1]
    def removal(direction,revision):
        prior=len(dialogs)
        old_frame=page.frames[1]
        control=page.locator('#history-'+direction)
        control.click()
        expect(page.locator('#status')).to_contain_text('Отменено')
        assert len(dialogs)==prior+1 and direction.title() in dialogs[-1]
        assert '"a/b"' in dialogs[-1] and '/items' in dialogs[-1]
        assert not page.locator('#tx-preview').count()
        assert save('cancel-'+direction)[1]==revision and page.frames[1]==old_frame
        page.remove_listener('dialog',on_dialog)
        page.once('dialog',lambda d:d.accept() if d.message==dialogs[-1] else d.dismiss())
        control.click();expect(result).to_have_text('{}')
        page.on('dialog',on_dialog)
        assert page.frames[1]==old_frame
    removal('undo',before)
    page.locator('#history-redo').click();expect(result).to_have_text('{"a/b":{"n":1}}')
    expect(page.locator('#status')).to_contain_text('Redo')
    expect(page.locator('#status')).to_contain_text('"a/b"')
    assert head()!=base and not page.locator('#tx-preview').count()
    base=head()
    for path in ['/other/x','/entry/source']:
        send([{**a,'value':{'a/b':{'n':1}}},{**b,'path':path}])
        expect(page.locator('#tx-preview')).to_be_visible()
        page.locator('#tx-cancel').click();expect(result).to_contain_text('Отменено')
        assert head()==base
    remove=[{**a,'value':{'a/b':{'n':1}}},{'op':'remove','path':b['path']}]
    send(remove);page.wait_for_function("document.querySelector('#head').value.length===64")
    expect(result).to_contain_text('Отменено')
    assert head()==base and 'a/b' in dialogs[-1]
    page.remove_listener('dialog',on_dialog)
    page.once('dialog',lambda d:d.accept())
    send(remove);expect(result).to_have_text('{}')
    assert head()!=base
    page.on('dialog',on_dialog)
    prior=len(dialogs)
    page.locator('#history-undo').click();expect(result).to_have_text('{"a/b":{"n":1}}')
    assert len(dialogs)==prior
    removal('redo',save('before-redo')[1])
    page.remove_listener('dialog',on_dialog)
    print('F04 short confirmation only on disappearance, exact cancellation and same frame PASS')
    path,_=save('scope-cold')
    page.goto(path.as_uri());expect(grant).to_be_visible()
    assert not page.locator('#entry-area iframe').count()
    page.on('dialog',on_dialog);page.locator('#launch-entry').click()
    expect(result).to_have_text('{}')
    send([a,b]);expect(page.locator('#tx-preview')).to_be_visible()
    page.locator('#tx-cancel').click();expect(result).to_contain_text('Отменено')
    # F03: live strict session. An unknown view is not proof of no draft.
    current=head()
    field=page.locator('#head')
    launchers=page.locator('#launch-entry')
    def reopen():
        page.locator('#open-head').click()
    def keep_draft():
        assert head()==current and page.frames[1]==active
        expect(result).to_have_text('Черновик')
    active=page.frames[1]
    result.evaluate("e=>e.textContent='Черновик'")
    n=len(dialogs)
    reopen();keep_draft()
    field.fill('A');field.press('End');field.press('Escape');keep_draft()
    assert len(dialogs)==n
    field.fill(base);reopen();keep_draft()
    assert len(dialogs)==n+1 and 'отбросить' in dialogs[-1]
    page.locator('#input-html').set_input_files(scoped)
    page.wait_for_function("document.getElementById('input-html').value===''")
    keep_draft();assert len(dialogs)==n+2
    page.evaluate("h=>location.hash='head='+h",base)
    page.wait_for_function("h=>location.hash==='#head='+h",arg=current)
    keep_draft();assert len(dialogs)==n+3
    page.evaluate("location.hash='bad'")
    expect(page.locator('#status')).to_contain_text('Некорректный IDH')
    keep_draft()
    page.evaluate("location.hash=''")
    expect(page.locator('#status')).to_contain_text('уже открыта')
    keep_draft()
    page.remove_listener('dialog',on_dialog)
    page.once('dialog',lambda d:d.accept())
    field.fill(base);reopen()
    expect(grant).to_be_visible()
    assert head()==base and active.is_detached()
    grant.click()
    expect(result).to_contain_text('a/b')
    page.on('dialog',on_dialog)
    result.evaluate("()=>window.dirty()")
    field.fill(current);reopen()
    assert head()==base and 'отбросить' in dialogs[-1]
    result.evaluate('()=>window.report()')
    expect(result).to_contain_text('a/b')
    n=len(dialogs)
    field.fill(current);reopen()
    expect(grant).to_be_visible()
    assert len(dialogs)==n and head()==current
    print('F03 same revision, partial IDH, file, hash, strict and scoped draft retention PASS')

    # F05: both buttons remain locked through delivery, then recover.
    page.locator('#compact').click()
    expect(grant).to_be_disabled();expect(launchers).to_be_disabled()
    page.locator('#compact-cancel').click()
    expect(grant).to_be_enabled();expect(launchers).to_be_enabled()
    page.locator('#compact').click()
    page.locator('#compact-public').click()
    with page.expect_download() as downloaded:page.locator('#compact-confirm').click()
    assert page.evaluate("['launch-entry','launch-session'].every(k=>document.getElementById(k).disabled)")
    downloaded.value.save_as(Path(tmp)/'compact-view.html')
    expect(grant).to_be_enabled();expect(launchers).to_be_enabled()
    grant.click();expect(result).to_have_text('{}')
    print('F05 strict and scoped launch interlock during compact delivery PASS')
    # A rejected container has no store or draft. Typing in the IDH field
    # must leave it rejected without a secondary invalidation exception.
    invalid=Path(tmp)/'invalid-store.html'
    invalid.write_text(HTML.read_text('utf8').replace('{"format":"HTML_DBMS/5","head":null,"records":{}}','null',1),encoding='utf8')
    page.goto(invalid.as_uri())
    expect(page.locator('#status')).to_have_class('notice error')
    field.fill('A');field.press('Escape')
    assert not page.locator('iframe').count()
    assert not errors,errors
    print('Scoped collection native writes, clean history, dirty guard, consent and cold revocation PASS')
    ctx.close();browser.close()
    print('Native host compensation: cancel, exact append, relaunch, reopen, occupied refusal PASS')
