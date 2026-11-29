"""External coverage collection from instrumented test copies only.
Production tests are run separately with exact uninstrumented artifacts.
Collect Istanbul counters from real browser documents, including sandbox frames.
"""
import json,os,runpy,sys
from pathlib import Path
from playwright.sync_api import Browser,BrowserContext,Page
DEST=Path(os.environ['HDBMS_COVERAGE_BROWSER'])
merged={}
def merge(sample):
    for name,data in sample.items():
        if name not in merged:
            merged[name]=data
            continue
        dst=merged[name]
        assert dst['hash']==data['hash']
        for kind in ('s','f','b'):
            assert set(dst[kind])==set(data[kind])
            for key,val in data[kind].items():
                if kind=='b':dst[kind][key]=[max(a,b) for a,b in zip(dst[kind][key],val,strict=True)]
                else:dst[kind][key]=max(dst[kind][key],val)
JS="""()=>{const result={};for(const [name,c] of Object.entries(globalThis.__coverage__||{}))result[name]={hash:c.hash,s:c.s,f:c.f,b:c.b};return result;}"""
def capture(page):
    for frame in page.frames:
        try:sample=frame.evaluate(JS)
        except Exception:continue  # navigated/detached contexts are also collected via binding
        merge(sample)
original_context=Browser.new_context
original_close=BrowserContext.close
original_page_close=Page.close
original_goto=Page.goto
def new_context(self,*args,**kwargs):
    c=original_context(self,*args,**kwargs)
    c.expose_binding('__hdbmsCoverageSink',lambda source,sample:merge(sample))
    c.add_init_script("""(()=>{let pending=false,paused=false,inSink=false,sent=0;const snapshot="""+JS+""";
    function flush(force=false){
        if((paused&&!force)||pending)return;const data=snapshot();if(!Object.keys(data).length)return;
        pending=true;sent++;inSink=true;
        try{globalThis.__hdbmsCoverageSink(data).catch(()=>{}).finally(()=>{pending=false;});}
        finally{inSink=false;}
    }
    const status=()=>({paused,pending,inSink,sent});
    // Test-only transport quiescence. Istanbul counters continue accumulating.
    // Resume sends a cumulative snapshot; pagehide and Python capture remain intact.
    Object.defineProperty(globalThis,'__hdbmsCoverageControl',{value:Object.freeze({
        status,pause(){if(paused)throw Error('Coverage transport already paused');paused=true;return status();},
        resume(){if(!paused)throw Error('Coverage transport not paused');paused=false;flush();return status();}
    })});
    setInterval(()=>flush(),100);addEventListener('pagehide',()=>{queueMicrotask(()=>flush(true));},{capture:true});})()""")
    return c
def close_context(self,*args,**kwargs):
    for page in self.pages:capture(page)
    return original_close(self,*args,**kwargs)
def close_page(self,*args,**kwargs):
    capture(self)
    return original_page_close(self,*args,**kwargs)
def goto(self,*args,**kwargs):
    capture(self)
    return original_goto(self,*args,**kwargs)
Browser.new_context=new_context
BrowserContext.close=close_context
Page.close=close_page
Page.goto=goto
test=Path(sys.argv[1]).resolve()
sys.path.insert(0,str(test.parent))
try:runpy.run_path(str(test),run_name='__main__')
finally:
    DEST.mkdir(parents=True,exist_ok=True)
    (DEST/('browser-'+test.stem+'.json')).write_text(json.dumps(merged,ensure_ascii=False),encoding='utf8')
