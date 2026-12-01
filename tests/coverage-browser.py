"""One-way collection from instrumented test documents; no reply to a dying realm."""
import json,os,runpy,sys,traceback
from pathlib import Path
from playwright.sync_api import Browser,BrowserContext,Page
DEST=Path(os.environ['HDBMS_COVERAGE_BROWSER'])
PREFIX='HDBMS-COVERAGE/2 '
merged={};pages={};realms={};checks=[];failures=[];events=[]
LIFECYCLE='HDBMS-COVERAGE-LIFECYCLE '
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
def receive(page,message):
    if message.text.startswith(LIFECYCLE):
        events.append({'page':pages[page]['id'],**json.loads(message.text[len(LIFECYCLE):])})
        return
    if not message.text.startswith(PREFIX):return
    try:
        data=json.loads(message.text[len(PREFIX):]);realm=data['realm'];old=realms.get(realm)
        assert data['seq']==(old['seq']+1 if old else 1),('coverage sequence',realm,data['seq'],old)
        assert data['reason'] in ('start','sample','terminal') and type(data['child']) is bool and data['data']
        assert not old or (old['page']==pages[page]['id'] and old['child']==data['child'] and not old['terminal']),('coverage realm lifetime',realm,old)
        if data['reason']=='start':
            assert not old,('duplicate coverage start',realm)
            if data['child']:pages[page]['starts']+=1
        else:assert old,('missing coverage start',realm)
        if data['reason']!='sample':
            events.append({'page':pages[page]['id'],'event':data['reason'],'realm':realm,'child':data['child'],'seq':data['seq']})
        merge(data['data'])
        realms[realm]={'page':pages[page]['id'],'child':data['child'],'seq':data['seq'],'terminal':data['reason']=='terminal'}
    except Exception as exc:
        failures.append(str(exc));traceback.print_exc()
def capture(page):
    # Explicit snapshots must also arrive on the one-way channel. Do not silently
    # ignore a failed evaluation or infer completeness from a partial inventory.
    for frame in page.frames:
        check=frame.evaluate("()=>{if(Object.keys(globalThis.__coverage__||{}).length&&!globalThis.__hdbmsCoverageControl)throw Error('Missing coverage transport');return globalThis.__hdbmsCoverageControl?.checkpoint()||null}")
        if check:checks.append(check)
original_context=Browser.new_context
original_close=BrowserContext.close
original_page_close=Page.close
original_goto=Page.goto
def register(page):
    assert page not in pages
    state=pages[page]={'id':len(pages)+1,'attached':0,'starts':0,'closed':False}
    frame_ids={}
    def lifecycle(event,frame):
        if event=='attach':state['attached']+=1
        if frame not in frame_ids:frame_ids[frame]=len(frame_ids)+1
        events.append({'page':state['id'],'event':event,'frame':frame_ids[frame],'main':frame==page.main_frame,'url':frame.url[:160]})
    page.on('frameattached',lambda frame:lifecycle('attach',frame))
    page.on('framenavigated',lambda frame:lifecycle('navigate',frame))
    page.on('framedetached',lambda frame:lifecycle('detach',frame))
    page.on('console',lambda message:receive(page,message))
def new_context(self,*args,**kwargs):
    c=original_context(self,*args,**kwargs)
    c.on('page',register)
    return c
def finish(page):
    capture(page)
    # Test cleanup only: native cross-document navigation drains final snapshots
    # from both the main document and its sandbox before destroying the target.
    original_goto(page,'about:blank')
    state=pages[page];assert not state['closed'];state['closed']=True
    for _ in range(50):
        if state['attached']==state['starts'] and all(r['terminal'] for r in realms.values() if r['page']==state['id']):break
        page.wait_for_timeout(20)
    assert not failures,failures
    assert state['attached']==state['starts'],('unobserved iframe lifetime',state)
    assert all(r['terminal'] for r in realms.values() if r['page']==state['id']),('unobserved terminal snapshot',state,[r for r in realms.values() if r['page']==state['id'] and not r['terminal']])
def close_context(self,*args,**kwargs):
    for page in self.pages:finish(page)
    return original_close(self,*args,**kwargs)
def close_page(self,*args,**kwargs):
    if not self.is_closed():finish(self)
    return original_page_close(self,*args,**kwargs)
def goto(self,*args,**kwargs):
    capture(self)
    result=original_goto(self,*args,**kwargs)
    capture(self)
    return result
Browser.new_context=new_context
BrowserContext.close=close_context
Page.close=close_page
Page.goto=goto
test=Path(sys.argv[1]).resolve();sys.path.insert(0,str(test.parent))
try:
    runpy.run_path(str(test),run_name='__main__')
except BaseException:
    # Preserve the failed lifecycle separately; never publish partial counters.
    DEST.mkdir(parents=True,exist_ok=True)
    (DEST/('transport-failure-'+test.stem+'.json')).write_text(json.dumps({'events':events,'pages':list(pages.values()),'realms':realms,'checks':checks,'failures':failures}),encoding='utf8')
    print('COVERAGE LIFECYCLE FAILURE',json.dumps({'events':events,'realms':realms}),flush=True)
    raise
assert not failures,failures
assert pages and all(p['closed'] for p in pages.values()),'unfinished page lifetime'
assert realms and merged,'no instrumented realms observed'
for check in checks:assert realms[check['realm']]['seq']>=check['seq'],('undelivered explicit snapshot',check)
assert all(r['terminal'] for r in realms.values()),'missing terminal coverage snapshot'
DEST.mkdir(parents=True,exist_ok=True)
(DEST/('browser-'+test.stem+'.json')).write_text(json.dumps(merged,ensure_ascii=False),encoding='utf8')
(DEST/('transport-'+test.stem+'.json')).write_text(json.dumps({'pages':list(pages.values()),'realms':realms,'checks':checks}),encoding='utf8')
print('COVERAGE TRANSPORT PASS',test.name,len(realms),'realms',sum(r['seq'] for r in realms.values()),'snapshots',flush=True)
