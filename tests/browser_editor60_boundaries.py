"""Real encrypted UI boundary fixtures: history pages, deep paths, resource
refusals, file chooser and stale trusted events. No altered production scripts.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import json,re,subprocess
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
from browser_editor_helpers import open_editor,close_editor,exact_value,read_value,draft,select_value
ROOT=Path(__file__).resolve().parents[1]
GEN=r"""
const db=require('./src/core-node.cjs');
(async()=>{
 let S,mode=process.argv[1];
 if(mode==='replay-limit')S={text:'x'.repeat(25*1024*1024)};
 else if(mode==='history'){
  let deep={};for(let i=0;i<31;i++)deep={x:deep};
  S={entry:null,v:0,b:{x:1},deep};
 }else if(mode==='search')S={marker:'search',text:'x'.repeat(17*1024*1024)};
 else{const bytes=Buffer.alloc(8*1024*1024);let seed=619;for(let i=0;i<bytes.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;bytes[i]=seed&255;}S={marker:'detail',text:bytes.toString('base64')};}
 const s=db.newStore(),g=await db.genesis(s,S,{publish:true});db.commit(s,g.stage);
 const ids=[g.head];let h=g.head;
 if(mode==='replay-limit'){
  const p=await db.preparePatch(s,h,[{op:'replace',path:'/text',value:'y'.repeat(25*1024*1024)}],{timestamp:'2026-11-29T00:00:00.000Z'});h=db.commit(s,p.stage);ids.push(h);
 }else if(mode==='history')for(let i=1;i<70;i++){
  const p=await db.preparePatch(s,h,[{op:'replace',path:'/v',value:i}],{timestamp:'2026-11-29T00:00:00.000Z'});h=db.commit(s,p.stage);ids.push(h);
 }
 const store=db.snapshot(s),id=Buffer.from(g.head,'base64url').subarray(0,16).toString('base64url');
 // M has exactly the authenticated ciphertext length minus the 16-byte tag.
 // Payload size and node count are computed from this fixture, not an old log.
 const detail=mode==='detail'?{payloadBytes:Buffer.byteLength(JSON.stringify(S)),messageBytes:Buffer.from(store.records[id],'base64url').length-16,nodes:3}:null;
 process.stdout.write(JSON.stringify({store,head:h,ids,detail}));
})().catch(e=>{console.error(e);process.exitCode=1});
"""
def container(path,kind,data):
    raw=(ROOT/'dist'/f'html_dbms.{kind}').read_text('utf8')
    store=json.dumps(data,separators=(',',':'))
    if kind=='xml':store='<![CDATA['+store+']]>'
    changed,n=re.subn(r'(<script id="db-store" type="application/json">).*?(</script>)',lambda m:m[1]+store+m[2],raw,flags=re.S)
    assert n==1
    path.write_text(changed,encoding='utf8')
def selected(page,p):
    page.locator('#ed-pointer').fill(p);page.locator('#ed-read').click();expect(page.locator('#ed-exact')).to_be_visible()
def settled(page):page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
def file_change(page,name=None,raw='{}'):
    page.locator('#json-file').evaluate("""(e,p)=>{const dt=new DataTransfer();if(p.name!==null)dt.items.add(new File([p.raw],p.name,{type:'application/json'}));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""",{'name':name,'raw':raw})
    page.wait_for_function("document.getElementById('json-file').value===''")
    settled(page)

with TemporaryDirectory(prefix='n60-boundary-') as td,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True,viewport={'width':1440,'height':900})
    requests=[]
    ctx.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
    ctx.route('http**/*',lambda r:r.abort());block_service_workers(ctx,requests)
    try:
        for mode in ('history','search','detail','replay-limit'):
            data=json.loads(subprocess.check_output(['node','-e',GEN,mode],cwd=ROOT,text=True))
            for kind in ('html','xml'):
                path=Path(td)/f'{mode}.{kind}';container(path,kind,data['store'])
                page=ctx.new_page();prompts=[];errors=[]
                def dialog(d):
                    if d.type=='prompt':
                        v=prompts.pop(0) if prompts else d.default_value
                        if v is None:d.dismiss()
                        else:d.accept(v)
                    else:d.accept()
                page.on('dialog',dialog);page.on('pageerror',lambda e:errors.append(str(e)))
                page.goto(path.as_uri())
                expect(page.locator('#current-root')).to_have_text(data['head'],timeout=60000)
                if mode=='search':
                    open_editor(page);page.locator('#ed-search').fill('not-found')
                    page.locator('#ed-find').click();expect(page.locator('#ed-message')).to_contain_text('бюджет исчерпан',timeout=60000)
                    page.locator('#ed-documents').get_by_role('button',name=re.compile(r'^"marker"')).click()
                    expect(page.locator('#ed-tree h3')).to_have_text('Дерево JSON')
                    assert exact_value(page)=='search'
                    page.locator('#ed-search').fill('not-found');page.locator('#ed-find').click()
                    expect(page.locator('#ed-message')).to_contain_text('бюджет исчерпан',timeout=60000)
                    page.locator('#ed-documents').get_by_role('button',name='Вся БД').click()
                    expect(page.locator('#ed-tree h3')).to_have_text('Дерево JSON')
                    selected(page,'/marker');assert exact_value(page)=='search';close_editor(page)
                elif mode=='detail':
                    # Real complete verified replay but oversized local detail.
                    page.locator('#debug-toggle').click()
                    d=data['detail']
                    expected=f"Детализация: limited; RESOURCE_LIMIT: payload {d['payloadBytes']} Б, M {d['messageBytes']} Б, nodes {d['nodes']}"
                    expect(page.locator('#ed-message')).to_contain_text(expected,timeout=60000)
                    expect(page.locator('#ed-exact')).to_have_count(0)
                    expect(page.locator('#ed-documents h3')).to_have_text('События')
                    close_editor(page)
                    assert read_value(page,'/marker')=='detail'
                elif mode=='replay-limit':
                    page.locator('#debug-toggle').click()
                    expect(page.locator('#ed-message')).to_contain_text('Детализация: limited; replay limited: RESOURCE_LIMIT',timeout=60000)
                    expect(page.locator('#ed-exact')).to_have_count(0)
                    close_editor(page);open_editor(page);selected(page,'/text')
                    expect(page.locator('#ed-exact')).to_be_visible()
                    page.locator('#ed-exact').click();expect(page.locator('#value')).to_contain_text('yyyyyyyyyy');close_editor(page)
                else:
                    open_editor(page,'history');docs=page.locator('#ed-documents')
                    expect(docs.get_by_role('button',name=re.compile(r'^69 · patch'))).to_be_visible()
                    # Disabled pager callbacks cannot select a null offset.
                    docs.get_by_role('button',name='→',exact=True).evaluate('e=>e.onclick()')
                    expect(docs.get_by_role('button',name=re.compile(r'^69 · patch'))).to_be_visible()
                    docs.get_by_role('button',name='←',exact=True).click()
                    expect(docs.get_by_role('button',name=re.compile(r'^0 · genesis'))).to_be_visible()
                    docs.get_by_role('button',name='←',exact=True).evaluate('e=>e.onclick()')
                    expect(docs.get_by_role('button',name=re.compile(r'^0 · genesis'))).to_be_visible()
                    docs.get_by_role('button',name='→',exact=True).click()
                    docs.get_by_role('button',name=re.compile(r'^69 · patch')).click()
                    expect(page.locator('#ed-exact')).to_be_visible()
                    assert exact_value(page)['payload']==[{'op':'replace','path':'/v','value':69}]
                    docs.get_by_role('button',name='←',exact=True).click()
                    docs.get_by_role('button',name=re.compile(r'^0 · genesis')).click()
                    expect(page.locator('#ed-exact')).to_be_visible()
                    tree=page.locator('#ed-tree')
                    def expand(key):
                        tree.locator('.ed-row').filter(has_text='"'+key+'"').get_by_role('button',name='▸').click()
                    expand('payload');expand('deep')
                    for _ in range(31):expand('x')
                    expect(page.locator('#ed-properties')).to_contain_text('Путь представления:')
                    assert exact_value(page)=={}
                    # A queued DB-Pointer or append action cannot turn a
                    # read-only history wrapper into a writable DB source.
                    page.evaluate("document.getElementById('ed-read').onclick()")
                    expect(page.locator('#ed-message')).to_contain_text('Только DB Pointer')
                    page.evaluate("document.getElementById('ed-append').onclick()")
                    expect(page.locator('#ed-message')).to_contain_text('Сначала включите редактирование')
                    close_editor(page);page.evaluate("document.getElementById('ed-stop').onclick()")
                    open_editor(page);file_change(page)
                    file_change(page,'stale.json','{"bad":1}')
                    expect(page.locator('#ed-message')).to_contain_text('Сначала включите редактирование')
                    page.evaluate("document.getElementById('ed-import').onclick()")
                    draft(page);selected(page,'/v')
                    props=page.locator('#ed-properties')
                    def btn(name):return props.get_by_role('button',name=name,exact=True)
                    btn('Копировать поддерево').click()
                    prompts.append(None);btn('Вставить поддерево').click()
                    prompts.append('');btn('Вставить поддерево').click()
                    expect(page.locator('#ed-message')).to_contain_text('Вставка требует путь дочернего узла')
                    prompts.append('/deep'+'/x'*31+'/z');btn('Вставить поддерево').click()
                    expect(page.locator('#ed-message')).to_contain_text('RESOURCE_LIMIT')
                    expect(page.locator('#ed-apply')).to_be_disabled()
                    prompts.append('/b/x');btn('Вставить поддерево').click()
                    selected(page,'/b/x');assert exact_value(page)==69
                    # Delete selected nested node: choose nearest surviving parent,
                    # not the root; RFC6901 escaping does not split ~1.
                    selected(page,'/b/x');btn('Удалить').click()
                    expect(props).to_contain_text('JSON Pointer: /b')
                    assert exact_value(page)=={}
                    # Restore the nested value in the draft for subsequent tests.
                    page.locator('#patch-text').fill('[{"op":"add","path":"/b/x","value":69}]')
                    page.locator('#ed-append').click()
                    selected(page,'/b/x');assert exact_value(page)==69
                    # Old type-selector callback must not mutate a newly
                    # opened textarea after its original DOM was removed.
                    selected(page,'/b/x');page.locator('#ed-edit-value').click()
                    page.evaluate("""()=>{const e=document.getElementById('ed-type');window.n60OldType=()=>{e.value='null';e.onchange();};}""")
                    btn('Отмена изменения').click()
                    selected(page,'/v');page.locator('#ed-edit-value').click()
                    page.evaluate('n60OldType()')
                    assert page.locator('#ed-value-text').evaluate('e=>e.value')=='69'
                    btn('Отмена изменения').click()
                    # Native chooser comes from the real import button.
                    with page.expect_file_chooser() as chooser:page.locator('#ed-import').click()
                    prompts.append('imported')
                    if kind=='html':
                        chooser.value.set_files({'name':'new.json','mimeType':'application/json','buffer':b'{"v":true}'})
                        page.wait_for_function("document.getElementById('json-file').value===''")
                    else:file_change(page,'new.json','{"v":true}')
                    selected(page,'/imported');assert exact_value(page)=={'v':True}
                    # Pending preview protects against queued close and a
                    # field change which did not yet dispatch input.
                    page.locator('#ed-apply').click();expect(page.locator('#tx-preview')).to_be_visible()
                    page.evaluate("document.getElementById('ed-close').onclick()")
                    expect(page.locator('#tx-preview')).to_be_visible()
                    page.evaluate("document.getElementById('head').value=''")
                    page.locator('#tx-confirm').click();expect(page.locator('#tx-preview')).to_have_count(0)
                    expect(page.locator('#json-editor')).to_be_hidden()
                    page.locator('#head').fill(data['head']);page.locator('#open-head').click()
                    expect(page.locator('#status')).to_contain_text('БД проверена и открыта')
                    assert read_value(page,'/b/x')==1
                    # A08: real File objects, observe reads at the native IO
                    # boundary. Both RECORD and aggregate denial precede IO.
                    open_editor(page);draft(page)
                    page.evaluate("""()=>{const original=File.prototype.arrayBuffer;window.n60ImportReads=0;
                      File.prototype.arrayBuffer=function(){window.n60ImportReads++;return original.call(this);};
                      window.n60RestoreImport=()=>{File.prototype.arrayBuffer=original;};}""")
                    for size in (40*1024*1024+1,40*1024*1024):
                        page.locator('#json-file').evaluate("""(e,size)=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(size)],'denied.json'));e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));}""",size)
                        page.wait_for_function("document.getElementById('json-file').value===''")
                        expect(page.locator('#ed-message')).to_contain_text('RESOURCE_LIMIT')
                        assert page.evaluate('n60ImportReads')==0
                        expect(page.locator('#ed-apply')).to_be_disabled()
                    page.locator('#ed-discard').click();expect(page.locator('#ed-edit')).to_be_enabled()
                    draft(page);prompts.append('large-import')
                    # 8MiB+ strict UTF-8 JSON; text-mode limit must not be an
                    # import cap. CJK makes actual bytes >8MiB while the draft
                    # remains within accepted work/reservation budgets.
                    length=2796203
                    size=page.locator('#json-file').evaluate("""(e,n)=>{const dt=new DataTransfer();const f=new File(['"','界'.repeat(n),'"'],'large.json',{type:'application/json'});dt.items.add(f);e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));return f.size;}""",length)
                    assert size==3*length+2 and size>8*1024*1024
                    page.wait_for_function("document.getElementById('json-file').value==='' ",timeout=60000)
                    expect(page.locator('#ed-apply')).to_be_enabled(timeout=60000)
                    assert page.evaluate('n60ImportReads')==1
                    selected(page,'/large-import')
                    page.locator('#ed-exact').click()
                    assert page.locator('#value').text_content()=='"'+'界'*4095
                    selected(page,'/large-import');page.locator('#ed-edit-value').click()
                    expect(page.locator('#ed-message')).to_contain_text('RESOURCE_LIMIT')
                    page.locator('#ed-discard').click();expect(page.locator('#ed-edit')).to_be_enabled()
                    page.evaluate('n60RestoreImport()');close_editor(page)
                    assert read_value(page,'/b/x')==1
                    print('N60 A08 IMPORT ADMISSION PASS',kind,json.dumps({'bytes':size,'actualReads':1,'deniedReads':0}),flush=True)
                assert page.locator('#current-root').text_content()==data['head']
                assert not errors,errors
                print('N60 NATIVE BOUNDARY PASS',mode,kind,flush=True)
                page.close()
            del data
        assert not requests,requests
    finally:ctx.close();browser.close()
