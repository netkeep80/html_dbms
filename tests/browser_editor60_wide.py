"""U1-A04: collapsed open on wide encrypted root, entry admission, bounded UI.
Real HTML/XML artifacts; instrumentation only observes trusted API calls and
JSON.stringify arguments. No modified production script, crypto or store.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
import json,re,subprocess
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
from browser_editor_helpers import open_editor,close_editor,exact_value

ROOT=Path(__file__).resolve().parents[1]
GEN=r"""
const db=require('./src/core-node.cjs');
(async()=>{
 const source='/*'+'x'.repeat(1024*1024)+'*/export function main(db,mount){mount.textContent="N60_WIDE_READY"}';
 const longKey='q'.repeat(300)+'😀/~';
 const state={entry:{type:'application/javascript',source,marker:'N60_WIDE_ENTRY'},marker:'N60_WIDE_ROOT',
   [longKey]:'exact key value',list:Array.from({length:205},()=>({item:'N60_NEEDLE'}))};
 for(let i=0;i<100000;i++)state['field'+i]=i;
 const s=db.newStore(),g=await db.genesis(s,state,{publish:true});db.commit(s,g.stage);
 process.stdout.write(JSON.stringify({store:db.snapshot(s),head:g.head,key:longKey,sourceLength:source.length}));
})().catch(e=>{console.error(e);process.exitCode=1});
"""
OBSERVE="""()=>{
 const counts={readText:0,readState:0,beginView:0,entryLaunch:0,entryInfo:0,rootStringify:0,entryStringify:0,entryEnumerations:0};
 Object.defineProperty(globalThis,'N60_READ_AUDIT',{value:counts});
 const stringify=JSON.stringify,keys=Object.keys;
 JSON.stringify=function(v,...args){
   if(v&&typeof v==='object'&&v.marker==='N60_WIDE_ROOT')counts.rootStringify++;
   if(v&&typeof v==='object'&&v.marker==='N60_WIDE_ENTRY')counts.entryStringify++;
   return stringify.call(this,v,...args);
 };
 let duringEntry=false;
 Object.keys=function(v){
   if(duringEntry&&v&&v.marker==='N60_WIDE_ENTRY')counts.entryEnumerations++;
   return keys.call(this,v);
 };
 let api;
 Object.defineProperty(globalThis,'HTML_DBMS',{configurable:true,get:()=>api,set(original){
   const copy={...original};
   for(const name of ['readText','readState','beginView','entryLaunch','entryInfo']){
     const f=original[name];copy[name]=(...args)=>{
       counts[name]++;if(name==='entryInfo')duringEntry=true;
       try{return f(...args);}finally{if(name==='entryInfo')duringEntry=false;}
     };
   }
   api=Object.freeze(copy);
 }});
}"""
def store_file(path,kind,data):
    raw=(ROOT/'dist'/f'html_dbms.{kind}').read_text('utf8')
    store=json.dumps(data,separators=(',',':'))
    if kind=='xml':store='<![CDATA['+store+']]>'
    changed,n=re.subn(r'(<script id="db-store" type="application/json">).*?(</script>)',lambda m:m[1]+store+m[2],raw,flags=re.S)
    assert n==1
    path.write_text(changed,encoding='utf8')

def measure(page):
    return page.evaluate("""()=>{const e=document.getElementById('json-editor'),r=e.getBoundingClientRect();let n=0,w=document.createTreeWalker(e,NodeFilter.SHOW_ALL);while(w.nextNode())n++;return {nodes:n,rows:e.querySelectorAll('.ed-row').length,width:r.width,height:r.height,viewport:[innerWidth,innerHeight]};}""")

with TemporaryDirectory(prefix='hdbms60-wide-') as td,sync_playwright() as pw:
    data=json.loads(subprocess.check_output(['node','-e',GEN],cwd=ROOT,text=True))
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True)
    network=[]
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    ctx.route('http**/*',lambda r:r.abort());block_service_workers(ctx,network)
    try:
        for kind in ('html','xml'):
            path=Path(td)/f'wide.{kind}';store_file(path,kind,data['store'])
            page=ctx.new_page();choices={'launch':False};prompts=[];errors=[]
            def dialog(d):
                if d.type=='prompt':prompts.append(d.default_value);d.dismiss()
                elif 'Запустить JavaScript' in d.message and not choices['launch']:d.dismiss()
                else:d.accept()
            page.on('dialog',dialog);page.on('pageerror',lambda e:errors.append(str(e)))
            page.add_init_script('('+OBSERVE+')()')
            start=perf_counter();page.goto(path.as_uri());expect(page.locator('#current-root')).to_have_text(data['head'],timeout=30000)
            collapsed_ms=(perf_counter()-start)*1000
            expect(page.locator('#json-editor')).to_be_hidden();expect(page.locator('#launch-entry')).to_be_visible()
            assert page.locator('iframe').count()==0 and page.locator('#value').count()==0
            counts=page.evaluate('N60_READ_AUDIT')
            assert counts['entryInfo']>=1 and all(counts[k]==0 for k in ('readText','readState','beginView','entryLaunch','rootStringify','entryStringify','entryEnumerations')),counts
            page.locator('#launch-entry').click();assert page.locator('iframe').count()==0
            assert page.evaluate('N60_READ_AUDIT.entryLaunch')==0
            # Repeated expansion/page measurements with the same materialized proof.
            opens=[];pages=[]
            for i in range(5):
                t=perf_counter();open_editor(page);opens.append((perf_counter()-t)*1000)
                expect(page.locator('#ed-close')).to_be_focused()
                m=measure(page);assert m['rows']<=512 and m['nodes']<=4096 and [m['width'],m['height']]==m['viewport'],m
                tree=page.locator('#ed-tree')
                t=perf_counter();tree.get_by_role('button',name='→',exact=True).click()
                expect(tree.get_by_role('button',name=re.compile(r'"field60"'))).to_be_visible()
                pages.append((perf_counter()-t)*1000)
                tree.get_by_role('button',name='←',exact=True).click()
                expect(tree.get_by_role('button',name=re.compile(r'"entry"'))).to_be_visible()
                page.keyboard.press('Escape');expect(page.locator('#json-editor')).to_be_hidden();expect(page.locator('#editor-toggle')).to_be_focused()
            open_editor(page)
            docs=page.locator('#ed-documents')
            docs.get_by_role('button',name='→',exact=True).click()
            expect(docs.get_by_role('button',name=re.compile(r'"field60"'))).to_be_visible()
            docs.get_by_role('button',name='←',exact=True).click()
            expect(docs.get_by_role('button',name=re.compile(r'"entry"'))).to_be_visible()
            page.set_viewport_size({'width':320,'height':568})
            m=measure(page);assert [m['width'],m['height']]==m['viewport']
            page.set_viewport_size({'width':1440,'height':900})
            pointer='/'+data['key'].replace('~','~0').replace('/','~1')
            page.locator('#ed-pointer').fill(pointer);page.locator('#ed-read').click()
            props=page.locator('#ed-properties')
            props.get_by_role('button',name='Точный ключ').click()
            assert json.loads(page.locator('#value').text_content())==data['key']
            page.locator('#ed-read').click();assert exact_value(page)=='exact key value'
            # Search two result pages; selecting the result preserves exact pointer.
            page.locator('#ed-search').fill('N60_NEEDLE');page.locator('#ed-find').click()
            expect(page.locator('#ed-message')).to_contain_text('200 результатов',timeout=30000)
            page.locator('#ed-tree').get_by_role('button',name='Следующие результаты').click()
            expect(page.locator('#ed-message')).to_contain_text('5 результатов',timeout=30000)
            page.locator('#ed-tree').get_by_role('button',name=re.compile(r'N60_NEEDLE')).last.click()
            assert exact_value(page)=='N60_NEEDLE'
            # A07: search page with continuation, document paging and root.
            page.locator('#ed-search').fill('N60_NEEDLE');page.locator('#ed-find').click()
            expect(page.locator('#ed-message')).to_contain_text('200 результатов')
            docs.get_by_role('button',name='→',exact=True).click()
            expect(tree.locator('h3')).to_have_text('Дерево JSON')
            docs.get_by_role('button',name='←',exact=True).click()
            docs.get_by_role('button',name=re.compile(r'^"entry"')).click()
            expect(props).to_contain_text('JSON Pointer: /entry')
            page.locator('#ed-search').fill('N60_WIDE_ENTRY');page.locator('#ed-find').click()
            expect(page.locator('#ed-message')).to_contain_text('поиск завершён')
            docs.get_by_role('button',name='Вся БД').click()
            expect(tree.locator('h3')).to_have_text('Дерево JSON')
            expect(props).to_contain_text('JSON Pointer: (корень)')
            assert page.locator('#current-root').text_content()==data['head']
            close_editor(page);assert page.evaluate('N60_READ_AUDIT.entryLaunch')==0
            choices['launch']=True;page.locator('#launch-entry').click()
            page.wait_for_function("document.querySelector('#entry-area iframe')!==null")
            children=[f for f in page.frames if f!=page.main_frame and not f.is_detached()]
            assert len(children)==1
            expect(children[0].locator('#app')).to_have_text('N60_WIDE_READY',timeout=30000)
            counts=page.evaluate('N60_READ_AUDIT');assert counts['entryLaunch']==1 and counts['rootStringify']==0 and counts['entryStringify']==0,counts
            assert not errors,errors
            print('N60 WIDE A04 PASS',kind,json.dumps({'collapsedMs':collapsed_ms,'openMs':opens,'pageMs':pages,'counts':counts,'sourceLength':data['sourceLength'],'dom':m}),flush=True)
            page.close()
        assert not network,network
    finally:ctx.close();browser.close()
