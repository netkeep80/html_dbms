"""Paired actual BASE/HEAD containers with the same encrypted store bytes.
Cold = new page/context; warm = explicit reopening of the same IDH. Browser
heap is CDP JS heap, not process RSS. Timings are observed, not a new gate.
"""
import hashlib,json,math,os,re,statistics,subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
ROOT=Path(__file__).resolve().parents[1]
BASE='c1148e7d00897cd2ead734d5d6e7b09b538a0836'
HEAD=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
TAG=re.compile(r'(<script id="db-store" type="application/json">)(.*?)(</script>)',re.S)
GEN=r"""
const db=require('./src/core-node.cjs');
(async()=>{
 const S={entry:{type:'application/javascript',source:'/*'+'x'.repeat(1024*1024)+'*/export function main(){}'},list:Array.from({length:205},()=>({item:'N60_NEEDLE'}))};
 for(let i=0;i<100000;i++)S['field'+i]=i;
 const s=db.newStore(),g=await db.genesis(s,S,{publish:true});db.commit(s,g.stage);
 process.stdout.write(JSON.stringify(db.snapshot(s)));
})().catch(e=>{console.error(e);process.exitCode=1});
"""
OBSERVE="""()=>{
 const counts=Object.create(null);Object.defineProperty(window,'N60BenchCounts',{value:counts});
 let api;Object.defineProperty(window,'HTML_DBMS',{configurable:true,get:()=>api,set(original){
  const copy={...original};
  for(const name of ['readText','readState','beginView','entryInfo','entryLaunch','searchView']){
   if(typeof original[name]==='function'){counts[name]=0;copy[name]=(...args)=>{counts[name]++;return original[name](...args);};}
  }
  api=Object.freeze(copy);
 }});
}"""
def sha(data):return hashlib.sha256(data).hexdigest()
def render(shell,store,kind):
    value=store if kind=='html' else '<![CDATA['+store+']]>'
    s,n=TAG.subn(lambda m:m[1]+value+m[3],shell)
    assert n==1
    return s.encode('utf8')
def describe(samples):
    values=sorted(samples)
    return {'n':len(values),'median':statistics.median(values),'p95':values[math.ceil(.95*len(values))-1],'max':values[-1]}
def settle(page):
    page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
def state(page,cdp):
    metrics={x['name']:x['value'] for x in cdp.send('Performance.getMetrics')['metrics']}
    return {'heapUsed':metrics['JSHeapUsedSize'],'heapTotal':metrics['JSHeapTotalSize'],
            'dom':cdp.send('Memory.getDOMCounters'),
            'valueUnits':page.evaluate("document.getElementById('value')?.textContent.length||0"),
            'counts':page.evaluate('N60BenchCounts')}
def time_action(page,action,wait):
    t=perf_counter();action();wait();settle(page)
    return (perf_counter()-t)*1000
def expected_open(page,head):
    expect(page.locator('#current-root')).to_have_text(head,timeout=60000)
    expect(page.locator('#status')).to_contain_text('БД проверена и открыта',timeout=60000)
def reopen(page,head):
    # Mutation of the status is the completion boundary, not a stale success
    # string from the previous open. The real button invokes the real replay.
    page.evaluate("""()=>new Promise((resolve,reject)=>{
      const status=document.getElementById('status'),o=new MutationObserver(()=>{
       if(status.textContent.includes('БД проверена и открыта')){clearTimeout(timer);o.disconnect();resolve();}
      });const timer=setTimeout(()=>{o.disconnect();reject(Error('warm open did not complete'));},60000);
      o.observe(status,{childList:true,characterData:true,subtree:true});
      document.getElementById('open-head').click();
    })""")
    expected_open(page,head)
def editor(page,fixture):
    def opened():
        expect(page.locator('#json-editor')).to_be_visible()
        expect(page.locator('#ed-tree h3')).to_have_text('Дерево JSON')
    a=time_action(page,lambda:page.locator('#editor-toggle').click(),opened)
    tree=page.locator('#ed-tree')
    if fixture=='wide':
        b=time_action(page,lambda:tree.get_by_role('button',name='→',exact=True).click(),
                      lambda:expect(tree.get_by_role('button',name=re.compile(r'"field62"'))).to_be_visible())
        query='N60_NEEDLE'
    else:
        b=time_action(page,lambda:tree.locator('.ed-row').filter(has_text='"transactions"').get_by_role('button',name='▸').click(),
                      lambda:expect(page.locator('#ed-properties')).to_contain_text('JSON Pointer: /transactions'))
        query='transactions'
    page.locator('#ed-search').fill(query)
    c=time_action(page,lambda:page.locator('#ed-find').click(),
                  lambda:expect(tree.locator('h3')).to_have_text('Результаты поиска',timeout=60000))
    return {'openMs':a,'pageOrExpandMs':b,'searchResultPageMs':c}
cash=TAG.search(Path(os.environ['HDBMS_CASH_DEMO']).read_text('utf8'))[2]
wide=subprocess.check_output(['node','-e',GEN],cwd=ROOT,text=True)
all_results=[]
with TemporaryDirectory(prefix='n60-paired-') as td,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    try:
        for fixture,store in [('cash720',cash),('wide100k',wide)]:
            head=json.loads(store)['head']
            for kind in ('html','xml'):
                shells={'BASE':subprocess.check_output(['git','show',BASE+':dist/html_dbms.'+kind],cwd=ROOT).decode('utf8'),
                        'HEAD':(ROOT/'dist'/('html_dbms.'+kind)).read_text('utf8')}
                files={}
                for label,shell in shells.items():
                    path=Path(td)/(fixture+'-'+label+'.'+kind)
                    path.write_bytes(render(shell,store,kind));files[label]=path
                samples={label:[] for label in shells}
                for repeat in range(5):
                    # Alternate order to reduce a fixed warm-cache advantage.
                    for label in (('BASE','HEAD') if repeat%2==0 else ('HEAD','BASE')):
                        ctx=browser.new_context(viewport={'width':1440,'height':900})
                        requests=[];errors=[]
                        ctx.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
                        ctx.route('http**/*',lambda r:r.abort());block_service_workers(ctx,requests)
                        try:
                            page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
                            page.add_init_script('('+OBSERVE+')()')
                            cdp=ctx.new_cdp_session(page);cdp.send('Performance.enable')
                            t=perf_counter();page.goto(files[label].as_uri(),timeout=60000)
                            expected_open(page,head);settle(page)
                            sample={'coldMs':(perf_counter()-t)*1000,'cold':state(page,cdp)}
                            assert page.locator('iframe').count()==0
                            if label=='HEAD':
                                assert sample['cold']['counts']['readText']==sample['cold']['counts']['readState']==0
                                assert sample['cold']['counts']['entryLaunch']==0
                                expect(page.locator('#json-editor')).to_be_hidden()
                            else:
                                assert sample['cold']['counts']['readText']>=1 and sample['cold']['counts']['readState']>=1
                                assert sample['cold']['valueUnits']>0
                            sample['warmMs']=time_action(page,lambda:reopen(page,head),lambda:None)
                            sample['warm']=state(page,cdp)
                            if label=='HEAD':
                                sample['editor']=editor(page,'wide' if fixture=='wide100k' else 'cash')
                                sample['expanded']=state(page,cdp)
                                assert sample['expanded']['dom']['nodes']>0
                                page.locator('#ed-close').click();expect(page.locator('#json-editor')).to_be_hidden()
                                cdp.send('HeapProfiler.collectGarbage')
                                sample['released']=state(page,cdp)
                            assert not requests and not errors,(requests,errors)
                            samples[label].append(sample)
                        finally:ctx.close()
                result={'fixture':fixture,'kind':kind,'base':BASE,'head':HEAD,'storeSha256':sha(store.encode()),
                        'storeBytes':len(store.encode()),'containers':{label:{'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())} for label,p in files.items()},
                        'samples':samples,
                        'statistics':{label:{k:describe([s[k] for s in ss]) for k in ('coldMs','warmMs')} for label,ss in samples.items()},
                        'candidateEditorStatistics':{k:describe([s['editor'][k] for s in samples['HEAD']]) for k in ('openMs','pageOrExpandMs','searchResultPageMs')}}
                all_results.append(result)
                print('N60 PAIRED BASE HEAD',json.dumps(result,ensure_ascii=False,separators=(',',':')),flush=True)
        out=Path(os.environ['HDBMS_EDITOR_BENCHMARK']);out.mkdir(parents=True,exist_ok=True)
        (out/'paired.json').write_text(json.dumps({'base':BASE,'head':HEAD,'chromium':browser.version,'results':all_results},indent=2),encoding='utf8')
    finally:browser.close()
