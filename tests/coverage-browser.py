"""Read Istanbul counters in live documents at existing semantic boundaries.
Only disposable structural test copies are adapted. No page-side transport.
"""
import hashlib,json,os,runpy,sys
from collections import Counter
from pathlib import Path
from playwright.sync_api import BrowserContext,Page

JS="""()=>Object.fromEntries(Object.entries(globalThis.__coverage__||{}).map(([name,c])=>[name,{hash:c.hash,s:c.s,f:c.f,b:c.b}]))"""

class Pull:
    def __init__(self,maps):
        self.maps=maps;self.merged={};self.expected=Counter();self.seen=Counter();self.receipts=[];self.reads=0
    def take(self,frame,required=()):
        assert not frame.is_detached(),'detached coverage checkpoint'
        sample=frame.evaluate(JS)
        assert set(required)<=set(sample)<=set(self.maps),('coverage sources',required,list(sample))
        for name,c in sample.items():
            spec=self.maps[name];assert c['hash']==spec['hash'],('coverage hash',name)
            dst=self.merged.get(name)
            for k in ('s','f','b'):
                assert c[k].keys()==spec[k].keys(),('coverage inventory',name,k)
                for key,value in c[k].items():
                    if k=='b':assert len(value)==len(spec[k][key]),('coverage arms',name,key)
                    values=value if k=='b' else [value]
                    assert all(type(v) is int and v>=0 for v in values),('coverage counter',name,k,key)
                    if dst is not None:
                        if k=='b':dst[k][key]=[max(a,b) for a,b in zip(dst[k][key],value,strict=True)]
                        else:dst[k][key]=max(dst[k][key],value)
            if dst is None:self.merged[name]=c
        if sample:self.reads+=1
        return sample
    def checkpoint(self,label,frame,*required):
        assert self.seen[label]<self.expected[label],('unexpected or duplicate checkpoint',label)
        sample=self.take(frame,required or ('src/sandbox.js',))
        self.seen[label]+=1;self.receipts.append({'label':label,'ordinal':self.seen[label],'modules':sorted(sample)})
    def finish(self):
        assert self.seen==self.expected,('missing checkpoints',self.expected-self.seen)
        assert self.merged,'no browser coverage'

# Add only observations to existing test copies. Unique text anchors fail closed
# if the underlying test changes. Counts include the existing format/entry loops.
def adapt(test,source,pull):
    def replace(old,new):
        nonlocal source
        assert source.count(old)==1,('coverage anchor',test,old,source.count(old))
        source=source.replace(old,new)
    def at(line,label,frame,n,after=False,required=''):
        indent=line[:len(line)-len(line.lstrip())]
        call=indent+f'coverage_checkpoint({label!r},{frame}{required})\n'
        replace(line+'\n',line+'\n'+call if after else call+line+'\n')
        assert label not in pull.expected;pull.expected[label]=n
    cash=",'src/sandbox.js','examples/cash/cash-entry.js'"
    if test=='browser_n3':
        at("        assert 'FORGED' not in read_value(page)",'initial-rpc','f',2,True)
        at("        n=len(probe_frames)",'before-navigation','child',2)
        at("        assert not {'stale','FORGED'} & read_value(page).keys()",'replacement-rpc','children[0]',2,True)
        replace("        children[0].locator('#app').click();accept_preview()\n","        children[0].locator('#app').click()\n        expect(page.locator('#tx-preview')).to_be_visible()\n        coverage_checkpoint('before-entry-removal',children[0])\n        accept_preview()\n")
        pull.expected['before-entry-removal']=2
        at('        # Generic host Patch is the /5 delete operation; cash UI has no dedicated delete button.','cash-crud','cf',2,required=cash)
        if 'def sandbox_protocol_witness(' in source:
            at("        assert len(received())==5 and not errors,errors",'controlled-pagehide','frame',1,True)
            at("            expect(frame.locator('#app')).to_have_text('Ошибка запуска entry: '+error)",'protocol-error','frame',2,True)
            at("        assert page.evaluate('__r2Handshake.starts')==0",'held-handshake','page.frames[1]',2,True)
            at("        send(9005,'patch',{'operations':[{'op':'replace','path':'/entry','value':None}]})",'raw-rpc','child',2)
            at("        assert page.locator('#head').evaluate('e=>e.value')==rpc_head",'rpc-limit','rpc',2,True)
            at('        cash_reload_commit_witness(page,reopened,accept_preview)','cash-reopen','reopened',2,True,cash)
            at("        print('R2-02y CASH NUMBER FALLBACK / DISABLED EVENT / EXACT ONE COMMIT PASS',kind,flush=True)",'cash-sequence','sequence_frame',2,required=cash)
            at("        assert page.locator('#head').evaluate('e=>e.value')==good_head",'cash-null','good',2,True,cash)
            at('        assert physical(saved_after,kind)==before_store','cash-reference-error','children[0]',2,True,cash)
        if 'R2-02ah CASH PRIVATE DEFAULT ARGUMENTS' in source:
            at("        print('R2-02ah CASH PRIVATE DEFAULT ARGUMENTS / EXACT SVG AND FORM / ZERO WRITES PASS',flush=True)",'cash-private-defaults','frame',2,required=",'examples/cash/cash-entry.js'")
        if 'R2-02ag FULFILLED STALE OPEN' in source:
            at("        print('R2-02ag FULFILLED STALE OPEN/INTERNAL/EXTERNAL VERIFY / EXACT STORE PASS',kind,flush=True)",'settled-core-delivery','page.main_frame',2,required=",'src/app.js'")
        if 'R2-02af EMPTY SHELL PRIVATE GUARDS' in source:
            at("        print('R2-02af EMPTY SHELL PRIVATE GUARDS / EXACT STORE PASS',kind,flush=True)",'empty-shell-guards','page.main_frame',2,required=",'src/app.js'")
        if 'R2-02ae STALE GENESIS REFUSAL' in source:
            at("        assert physical(save('stale-genesis'))==empty",'stale-genesis','page.main_frame',2,True,required=",'src/app.js'")
        if "R2-02ab CASH MISSING CATALOG" in source:
            at("        print('R2-02ab CASH MISSING CATALOG / EMPTY SELECTOR / ZERO REPORT / EXACT STORE PASS',kind,flush=True)",'cash-empty-catalog','empty_frame',2,required=cash)
        if 'def iframe_load_witness(' in source:
            replace("        launch(1)\n","        first_child=launch(1)\n        coverage_checkpoint('first-native-load',first_child)\n")
            pull.expected['first-native-load']=2
            at("        page.evaluate(\"()=>__r2Loads.frames[1].dispatchEvent(new Event('load'))\")",'current-native-load','child',2)
    elif test=='browser_preview49':
        at('        # Actual iframe navigation while preview is waiting, not merely during prepare.','preview-navigation','f',2)
        at("        assert value(page,'#value')['rpc']==1234 and 'forged' not in value(page,'#value')",'preview-rpc','f',2,True)
    elif test=='browser_editor60':
        at("                choices['stop']=True;open_editor(page);expect(page.locator('#entry-area iframe')).to_have_count(0);close_editor(page);assert page.locator('iframe').count()==0",'editor-stop','children[0]',4)
    elif test=='browser_editor60_faults':
        at("                        expect(children[0].locator('#app')).to_contain_text('CUSTOM_READY' if entry.get('export')=='run' else 'Ошибка запуска entry')",'editor-entry-result','children[0]',4,True)
    elif test=='browser_compact58':
        at('    # Trusted user starts candidate with publication choice but never confirms.','compact-rpc','p.frames[1]',1)
        at("        decisions['stop']=True;p.locator('#compact').click();expect(p.locator('#compact-preview')).to_be_visible()",'compact-stop','p.frames[1]',1)
        # R0 retains the original SC2 transport-specific witness. Apply only
        # the same approved replacement present in the candidate's native test.
        if 'SC2-A04: synchronous PULL' not in source:
            source=adapt_sc2(source)
        pull.expected.update({'sc2-before':2,'sc2-after':2})
    else:assert test in ('browser_editor60_wide','browser_editor60_boundaries'),test
    return source

def adapt_sc2(source):
    start=source.index('def sc2_isolate_coverage(p):\n');end=source.index('def sc2_native(ctx,tmp):\n',start)
    source=source[:start]+'''def sc2_isolate_coverage(p):
    """SC2-A04: synchronous PULL must leave the entire resource vector unchanged."""
    if not os.environ.get('HDBMS_COVERAGE_BROWSER'):
        assert not p.evaluate("!!globalThis.__coverage__ || !!globalThis.__hdbmsCoverageControl")
        return None
    before=sc2_counts(p)
    coverage_checkpoint('sc2-before',p.main_frame,'src/app.js')
    assert sc2_counts(p)==before
    p.wait_for_timeout(350)
    assert sc2_counts(p)==before
    return before

'''+source[end:]
    start=source.index('        # The native path has no collector or pause.');end=source.index('        assert extract(dest.read_bytes(),kind)',start)
    old=source[start:end]
    a=old.index("            p.evaluate('sc2.prepared=sc2.last')");b=old.index('            if probe is not None:',a)
    product=old[a:b];product=''.join(line[4:] for line in product.splitlines(keepends=True))
    source=source[:start]+'''        probe=sc2_isolate_coverage(p)
        counts=sc2_counts(p)
        if probe is not None:assert counts==probe
'''+product+'''        if probe is not None:
            coverage_checkpoint('sc2-after',p.main_frame,'src/app.js')
            assert sc2_counts(p)==actual
            target=Path(os.environ['HDBMS_COVERAGE_BROWSER'])/f'sc2-a04-{kind}.json'
            target.write_text(json.dumps({'beforeConfirm':counts,'afterConfirm':actual,'pullNoninterference':True},ensure_ascii=False,indent=2),'utf8')
            print('SC2-A04 PULL NONINTERFERENCE PASS',kind,flush=True)
'''+source[end:]
    old="if(s.coverageTrace)s.coverageTrace.push({stack:new Error().stack,inSink:globalThis.__hdbmsCoverageControl?.status().inSink===true});"
    assert source.count(old)==1,'SC2 trace anchor'
    return source.replace(old,'')

def run(test,dest):
    meta=json.loads((dest/'meta.json').read_text());pull=Pull({k:v['coverage'] for k,v in meta['files'].items()})
    source=test.read_text();adapted=adapt(test.stem,source,pull)
    compile(adapted,str(test),'exec');test.write_text(adapted,encoding='utf8')
    def capture(page):
        for frame in page.frames:pull.take(frame)
    close_context,close_page,goto=BrowserContext.close,Page.close,Page.goto
    def context_close(self,*a,**kw):
        for page in self.pages:capture(page)
        return close_context(self,*a,**kw)
    def page_close(self,*a,**kw):
        if not self.is_closed():capture(self)
        return close_page(self,*a,**kw)
    def page_goto(self,*a,**kw):
        capture(self)
        return goto(self,*a,**kw)
    BrowserContext.close,Page.close,Page.goto=context_close,page_close,page_goto
    sys.path.insert(0,str(test.parent))
    try:runpy.run_path(str(test),run_name='__main__',init_globals={'coverage_checkpoint':pull.checkpoint})
    finally:BrowserContext.close,Page.close,Page.goto=close_context,close_page,goto
    pull.finish()
    (dest/('browser-'+test.stem+'.json')).write_text(json.dumps(pull.merged,ensure_ascii=False),encoding='utf8')
    (dest/('checkpoints-'+test.stem+'.json')).write_text(json.dumps({'ref':meta['ref'],'testSha256':hashlib.sha256(source.encode()).hexdigest(),'adaptedSha256':hashlib.sha256(adapted.encode()).hexdigest(),'expected':pull.expected,'seen':pull.seen,'receipts':pull.receipts,'reads':pull.reads},indent=2),encoding='utf8')
    print('COVERAGE PULL PASS',test.name,pull.reads,'live reads',sum(pull.seen.values()),'required checkpoints',flush=True)

if __name__=='__main__':
    run(Path(sys.argv[1]).resolve(),Path(os.environ['HDBMS_COVERAGE_BROWSER']))
