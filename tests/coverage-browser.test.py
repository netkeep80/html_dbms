"""Native fixture for PULL validation. Its counters are not product evidence."""
import importlib.util,os
from pathlib import Path
from playwright.sync_api import sync_playwright

loader=importlib.util.spec_from_file_location('pull',Path(__file__).with_name('coverage-browser.py'))
module=importlib.util.module_from_spec(loader);loader.loader.exec_module(module)
Pull=module.Pull
spec={'hash':'fixture-map','s':{'0':0,'1':0,'2':0},'f':{'0':0},'b':{'0':[0,0]}}
maps={'fixture':spec}
def make(expected):
    p=Pull(maps);p.expected.update(expected);return p

def reject(name,action):
    try:action()
    except AssertionError:print('PULL NEGATIVE PASS',name,flush=True)
    else:raise AssertionError(name)

with sync_playwright() as pw:
    opts={'executable_path':os.environ['O1_TEST_CHROMIUM']} if 'O1_TEST_CHROMIUM' in os.environ else {}
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],**opts)
    page=browser.new_page()
    page.evaluate('''spec=>{const f=document.createElement('iframe');f.sandbox='allow-scripts';
       f.srcdoc=`<script>globalThis.__coverage__={fixture:${JSON.stringify(spec)}};
       const c=__coverage__.fixture;c.s[0]++;
       window.read=x=>{c.f[0]++;c.s[1]++;c.b[0][x?0:1]++;return x?42:null};
       addEventListener('pagehide',()=>{c.s[2]++;parent.postMessage('revoked','*')},{once:true});
       window.serializations=0;const native=JSON.stringify;JSON.stringify=function(...args){serializations++;return native.apply(this,args)};
       window.ready=true;</script>`;window.revokes=0;addEventListener('message',e=>{if(e.source===f.contentWindow&&e.data==='revoked')revokes++});document.body.appendChild(f)}''',spec)
    child=page.frames[-1];child.wait_for_function('window.ready===true')
    assert child.evaluate('()=>{try{parent.document;return false}catch(e){return e.name==="SecurityError"}}')
    assert child.evaluate('read(true)')==42 and child.evaluate('read(false)') is None
    p=make({'read':1,'hide':1});before=child.evaluate('serializations');p.checkpoint('read',child,'fixture')
    assert child.evaluate('serializations')==before
    assert p.merged['fixture']['s']=={'0':1,'1':2,'2':0}
    child.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))");page.wait_for_function('revokes===1')
    p.checkpoint('hide',child,'fixture');p.finish()
    assert child.evaluate('serializations')==before
    assert p.merged['fixture']=={'hash':'fixture-map','s':{'0':1,'1':2,'2':1},'f':{'0':2},'b':{'0':[1,1]}}
    with page.expect_event('framedetached',predicate=lambda f:f==child):page.locator('iframe').evaluate('e=>e.remove()')
    assert child.is_detached();print('PULL EXACT FIXTURE AND NONINTERFERENCE PASS',flush=True)
    reject('missing',lambda:make({'read':1}).finish())
    reject('detached',lambda:make({'read':1}).checkpoint('read',child,'fixture'))
    reject('duplicate',lambda:p.checkpoint('read',child,'fixture'))
    for name,mutation in [('wrong hash',"__coverage__.fixture.hash='wrong'"),('missing arm',"__coverage__.fixture.b['0'].pop()"),('negative count',"__coverage__.fixture.s['0']=-1"),('missing source','delete __coverage__.fixture')]:
        page.evaluate('s=>globalThis.__coverage__={fixture:s}',spec);page.evaluate(mutation)
        reject(name,lambda:make({'read':1}).checkpoint('read',page.main_frame,'fixture'))
    browser.close()
