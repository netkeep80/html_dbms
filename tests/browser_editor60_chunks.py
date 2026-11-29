"""A06–A08 followup: computation only, no Playwright roundtrip or rAF in clock.
Exact production browser module; observe its cooperative timer scheduling.
One interval starts at searchView call or timer resume, ends at next yield or
promise completion. The wait between setTimeout scheduling and firing is
excluded. No production timing API, no replacement of search or render code.
"""
import json,math,os,re,statistics,subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
from browser_editor_helpers import open_editor
ROOT=Path(__file__).resolve().parents[1]
HEAD=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
TAG=re.compile(r'(<script id="db-store" type="application/json">)(.*?)(</script>)',re.S)
GEN=r"""
const db=require('./src/core-node.cjs');
(async()=>{
 const S={text:'界'.repeat(300000),items:Array.from({length:100000},(_,i)=>'value'+i)};
 for(let i=0;i<100000;i++)S['field'+i]='value'+i;
 const s=db.newStore(),g=await db.genesis(s,S,{publish:true});db.commit(s,g.stage);
 process.stdout.write(JSON.stringify(db.snapshot(s)));
})().catch(e=>{console.error(e);process.exitCode=1});
"""
OBS="""()=>{
 let api;
 const chunks=[];Object.defineProperty(window,'N60ChunkSamples',{value:chunks});
 Object.defineProperty(window,'HTML_DBMS',{configurable:true,get:()=>api,set(original){
  const copy={...original};
  copy.searchView=async(...args)=>{
   const originalTimer=window.setTimeout,times=[];
   let start=performance.now();
   window.setTimeout=function(fn,delay,...a){
    if(delay===0){times.push(performance.now()-start);
     return originalTimer.call(window,(...b)=>{start=performance.now();fn(...b);},delay,...a);}
    return originalTimer.call(window,fn,delay,...a);
   };
   try{return await original.searchView(...args);}
   finally{times.push(performance.now()-start);window.setTimeout=originalTimer;chunks.push(times);}
  };
  api=Object.freeze(copy);
 }});
}"""
def stats(x):
    a=sorted(x);return {'n':len(a),'median':statistics.median(a),'p95':a[math.ceil(.95*len(a))-1],'max':a[-1]}
def select(page,p):
    page.locator('#ed-pointer').fill(p);page.locator('#ed-read').click()
    expect(page.locator('#ed-exact')).to_be_visible()
def measure_page(page,direction):
    tree=page.locator('#ed-tree')
    button=tree.get_by_role('button',name=direction,exact=True)
    expect(button).to_be_enabled()
    # onclick -> action -> browse -> DOM redraw is synchronous before the
    # first await. Includes computation+DOM creation, not layout or painting.
    ms=button.evaluate("""e=>{const t=performance.now();e.click();return performance.now()-t;}""")
    expect(tree.locator('h3')).to_have_text('Дерево JSON')
    return ms
cash=TAG.search(Path(os.environ['HDBMS_CASH_DEMO']).read_text('utf8'))[2]
wide=subprocess.check_output(['node','-e',GEN],cwd=ROOT,text=True)
out=[]
with TemporaryDirectory(prefix='n60-chunks-') as tmp,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(viewport={'width':1440,'height':900})
    requests=[]
    ctx.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
    ctx.route('http**/*',lambda r:r.abort());block_service_workers(ctx,requests)
    try:
        for name,store,pointer in [('cash720',cash,'/transactions/rows'),('wide200k',wide,'/items')]:
            head=json.loads(store)['head']
            for kind in ('html','xml'):
                raw=(ROOT/'dist'/('html_dbms.'+kind)).read_text('utf8')
                content=store if kind=='html' else '<![CDATA['+store+']]>'
                path=Path(tmp)/(name+'.'+kind)
                path.write_text(TAG.sub(lambda m:m[1]+content+m[3],raw),encoding='utf8')
                page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
                page.add_init_script('('+OBS+')()');page.goto(path.as_uri())
                expect(page.locator('#current-root')).to_have_text(head,timeout=60000)
                open_editor(page);select(page,pointer)
                tree=page.locator('#ed-tree');pages=[]
                for _ in range(10):
                    before=tree.locator('.ed-row').nth(1).text_content()
                    pages.append(measure_page(page,'→'))
                    assert tree.locator('.ed-row').nth(1).text_content()!=before
                    pages.append(measure_page(page,'←'))
                    assert tree.locator('.ed-row').nth(1).text_content()==before
                # Whole scan of source; no early 200-result page stop.
                for _ in range(5):
                    page.locator('#ed-search').fill('N60_ABSENT_LITERAL_0af54')
                    page.locator('#ed-find').click()
                    expect(page.locator('#ed-message')).to_contain_text('поиск завершён',timeout=60000)
                    expect(page.locator('#ed-message')).to_contain_text('0 результатов')
                    page.locator('#ed-stop').click()
                    expect(tree.locator('h3')).to_have_text('Дерево JSON')
                chunks=page.evaluate('N60ChunkSamples')
                assert len(chunks)==5 and all(len(x)>1 for x in chunks),chunks
                flat=[t for run in chunks for t in run]
                record={'head':HEAD,'chromium':browser.version,'fixture':name,'kind':kind,
                        'pageMs':pages,'pageStats':stats(pages),'searchChunksMs':chunks,'chunkStats':stats(flat)}
                out.append(record)
                print('N60 COMPUTE CHUNKS',json.dumps(record,separators=(',',':')),flush=True)
                assert not errors and not requests,(errors,requests)
                page.close()
        dest=Path(os.environ['HDBMS_EDITOR_COMPUTE']);dest.mkdir(parents=True,exist_ok=True)
        (dest/'compute.json').write_text(json.dumps({'head':HEAD,'results':out},indent=2),encoding='utf8')
    finally:ctx.close();browser.close()
