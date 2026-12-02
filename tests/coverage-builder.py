"""Builder structural gate: original Git source, real stdlib build, negative witnesses.
Coverage.py is test-only. For this one-statement-per-line builder executable
statement and line counts coincide; functions use actual call events (incl.
lambdas/generator expressions), branches are Coverage.py source arcs.
"""
import ast
import hashlib
import json
import re
import runpy
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace

import coverage

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def git(*args):
    return subprocess.check_output(['git', *args])

def fail(fn, message):
    try:
        fn()
    except ValueError as exc:
        assert message in str(exc), (message, str(exc))
    else:
        raise AssertionError('Expected rejection: '+message)

@contextmanager
def change(path, new):
    old = path.read_bytes()
    path.write_text(new, encoding='utf8')
    try:
        yield
    finally:
        path.write_bytes(old)

def witnesses(root, b):
    src = root/'src'
    compiled = b.compile_sources()
    assert b.replace_once('abc','b','X') == 'aXc'
    for text in ('abc','bb'):
        fail(lambda: b.replace_once(text,'z' if text=='abc' else 'b','X'), 'exactly one marker')
    assert b.html_script_safe('</ScRiPt>') == '<\\/ScRiPt>'
    assert b.html_script_safe('</scriptx>') == '</scriptx>'
    literal = 'a\\b'+chr(96)+'\n'+chr(36)+'{x}'
    decoded = subprocess.check_output(['node','-e','console.log(JSON.stringify('+b.literal(literal)+'))'],text=True)
    assert json.loads(decoded) == literal
    assert b.cdata('a]]>b') == '<![CDATA[a]]]]><![CDATA[>b]]>'
    core, browser = src/'core.js', src/'browser-core.js'
    with change(core, 'invalid export'):
        fail(b.compile_sources,'Unsupported core module boundary')
    with change(browser, 'invalid import'):
        fail(b.compile_sources,'Unsupported core module boundary')
    with change(browser, "import {NonexistentExport} from './core.js';\n"):
        fail(b.compile_sources,'Unsupported core module boundary')
    if 'help' not in compiled:
        # The unchanged R0 builder is measured with its original semantics.
        with change(src/'architecture.txt','--'):
            fail(b.compile_sources,'Invalid architectural XML comment')
        with change(root/'LICENSE','end-'):
            fail(b.compile_sources,'Invalid architectural XML comment')
    else:
        from html.parser import HTMLParser
        import xml.etree.ElementTree as ET
        class Help(HTMLParser):
            def __init__(self):
                super().__init__(convert_charrefs=True);self.inside=False;self.count=0;self.text=''
            def handle_starttag(self,tag,attrs):
                assert not self.inside,'help must contain text only'
                if dict(attrs).get('id')=='help-text':
                    assert tag=='div';self.inside=True;self.count+=1
            def handle_endtag(self,tag):
                if self.inside:assert tag=='div';self.inside=False
            def handle_data(self,data):
                if self.inside:self.text+=data
        adversarial='\n-- <&> ]]>'+' <script>globalThis.BAD=1</script><iframe src="https://help.invalid/"> </iframe>\n/* CORE_JS */ /* APP_JS */ <!-- ARCHITECTURE_TEXT -->\n😀\t\nend-'
        with change(src/'architecture.txt',adversarial),change(root/'LICENSE','end-'):
            b.build()
            expected=adversarial+'\nЛИЦЕНЗИЯ (оригинал):\nend-'
            h=Help();h.feed((root/'dist/html_dbms.html').read_text('utf8'));h.close()
            assert h.count==1 and h.text==expected and not h.inside
            x=ET.parse(root/'dist/html_dbms.xml').getroot();els=x.findall('.//*[@id="help-text"]')
            assert len(els)==1 and els[0].text==expected and not list(els[0])
            assert x.find('.//*[@id="help-panel"]').get('hidden')=='hidden'
        for bad in ('\x00','\r','\x0b','\ufffe','\uffff'):
            with change(src/'architecture.txt',bad):
                fail(b.compile_sources,'Invalid help text XML character or CR')
        file=src/'architecture.txt';old=file.read_bytes()
        try:
            file.write_bytes(b'\xff');fail(b.compile_sources,'invalid start byte')
        finally:file.write_bytes(old)
        index=src/'index.html';text=index.read_text('utf8');marker='<!-- ARCHITECTURE_TEXT -->'
        for bad in ('',marker+marker):
            with change(index,text.replace(marker,bad)):
                fail(b.build,'exactly one marker')
    if (src/'json-editor.js').exists():
        app = src/'app.js'
        text = app.read_text('utf8')
        assert text.count('/* JSON_EDITOR */') == 1
        for bad in ('','/* JSON_EDITOR *//* JSON_EDITOR */'):
            with change(app,text.replace('/* JSON_EDITOR */',bad)):
                fail(b.compile_sources,'exactly one marker')
    for bad in ('','/* CORE_JS *//* CORE_JS */'):
        invalid = {**compiled,'template':compiled['template'].replace('/* CORE_JS */',bad)}
        fail(lambda: b.sources(invalid),'exactly one insertion marker')
    def parser(text):
        p=b.XHTMLBuilder()
        p.feed(text)
        p.close()
        return p
    fail(lambda: parser('<!doctype svg>'),'Unexpected document declaration')
    fail(lambda: parser('<html xmlns="urn:x">'),'already declares xmlns')
    fail(lambda: parser('<div></p>'),'Unbalanced HTML template')
    fail(lambda: parser('</p>'),'Unbalanced HTML template')
    fail(lambda: parser('<!--a--b-->'),'Invalid XML comment')
    fail(lambda: b.XHTMLBuilder().handle_comment('bad-'),'Invalid XML comment')
    fail(lambda: parser('<html>').finish(),'Unclosed HTML elements')
    fail(lambda: parser('<root/>').finish(),'XHTML root namespace missing')
    fail(lambda: parser('<html></html>').finish(),'XML lacks db-store')
    p = parser('<html><meta charset="utf-8"/><div disabled/><script id="db-store">{}</script></html>')
    p.handle_endtag('meta') # HTML void end tags are ignored.
    assert 'disabled="disabled"' in p.finish()
    p = b.XHTMLBuilder()
    p.handle_entityref('amp')
    assert p.parts == ['&amp;amp;']
    index = src/'index.html'
    text = index.read_text('utf8')
    for bad in ('','/* CORE_JS *//* CORE_JS */'):
        with change(index,text.replace('/* CORE_JS */',bad)):
            fail(b.build,'XML insertion marker must occur exactly once')
    app=src/'app.js'
    with change(app,app.read_text('utf8')+'\n/* APP_JS */\n'):
        fail(b.build,'Unexpanded source marker')
    b.build()
    first = [(root/'dist'/('html_dbms.'+ext)).read_bytes() for ext in ('html','xml')]
    b.build()
    assert first == [(root/'dist'/('html_dbms.'+ext)).read_bytes() for ext in ('html','xml')]

def measure(root, out, ref, exercise=witnesses):
    root=Path(root).resolve()
    out=Path(out).resolve()
    path=root/'build.py'
    source=path.read_bytes()
    assert source == git('show',ref+':build.py')
    parsed=ast.parse(source)
    # Guard the statement-line equivalence, rather than silently conflate two
    # executable statements on the same line when the builder evolves.
    stmt_lines=[n.lineno for n in ast.walk(parsed) if isinstance(n,ast.stmt)]
    assert len(stmt_lines)==len(set(stmt_lines)), 'builder needs column-level statement mapping'
    calls=set()
    def profile(frame,event,arg):
        if event=='call' and frame.f_code.co_filename==str(path):
            calls.add((frame.f_code.co_firstlineno,frame.f_code.co_name))
    cov=coverage.Coverage(branch=True,include=[str(path)],data_file=None,config_file=False)
    cov.start()
    sys.setprofile(profile)
    try:
        runpy.run_path(str(path),run_name='__main__')
        b=SimpleNamespace(**runpy.run_path(str(path),run_name='hdbms_builder_witness'))
        exercise(root,b)
    finally:
        sys.setprofile(None)
        cov.stop()
    assert path.read_bytes()==source
    cov.save()
    raw=out/'builder-coverage.json'
    cov.json_report(outfile=str(raw))
    data=json.loads(raw.read_text('utf8'))
    assert len(data['files'])==1 and data['meta']['branch_coverage']
    sample=next(iter(data['files'].values()))
    lines=set(sample['executed_lines'])|set(sample['missing_lines'])
    assert lines and sample['executed_lines']
    elements={k:[] for k in ('statements','lines','functions','branches')}
    def add(kind,start,end,label,hit):
        elements[kind].append({'start':start,'end':end,'label':label,'hit':hit})
    for n in sorted(lines):
        add('lines',n,n,'line',n in sample['executed_lines'])
        add('statements',n,n,'statement',n in sample['executed_lines'])
    for n in ast.walk(parsed):
        if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef,ast.Lambda,ast.GeneratorExp)):
            name=n.name if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) else '<lambda>' if isinstance(n,ast.Lambda) else '<genexpr>'
            add('functions',n.lineno,n.end_lineno,name,(n.lineno,name) in calls)
    for hit,key in ((True,'executed_branches'),(False,'missing_branches')):
        for a,z in sample[key]:
            # Preserve both arc endpoints and parent control range; negative
            # target denotes exit from the function whose first line is -z.
            parents=[n for n in ast.walk(parsed) if isinstance(n,(ast.If,ast.For,ast.While,ast.Try,ast.IfExp,ast.GeneratorExp,ast.Match)) and n.lineno==a]
            end=max([a,*[n.end_lineno for n in parents]])
            add('branches',a,end,z,hit)
    (out/'builder-map.json').write_text(json.dumps({'ref':ref,'sha256':digest(source),'sourceLines':len(source.splitlines()),'calls':sorted(calls),'elements':elements},indent=2),encoding='utf8')
    print('N60 BUILDER WITNESSES PASS',ref,flush=True)

def mapping(base,head,old_count,new_count):
    diff=git('diff','--unified=0',base,head,'--','build.py').decode()
    old=new=1
    pairs={}
    for m in re.finditer(r'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@',diff,re.M):
        a,ac,b,bc=m.groups()
        ac=int(ac) if ac is not None else 1
        bc=int(bc) if bc is not None else 1
        a,b=int(a)+(ac==0),int(b)+(bc==0)
        while old<a and new<b:
            pairs[new]=old
            old+=1;new+=1
        assert (old,new)==(a,b)
        old+=ac;new+=bc
    while old<=old_count and new<=new_count:
        pairs[new]=old
        old+=1;new+=1
    assert old==old_count+1 and new==new_count+1
    return pairs

def identity(kind,e,pairs=None):
    a,b,label=e['start'],e['end'],e['label']
    if pairs is not None:
        if a not in pairs or any(pairs.get(n)!=pairs[a]+n-a for n in range(a,b+1)):
            return None
        a,b=pairs[a],pairs[b]
        if kind=='branches':
            sign=1 if label>0 else -1
            if abs(label) not in pairs:return None
            label=sign*pairs[abs(label)]
    return (a,b,label)

def report(base_dir,head_dir,out):
    base,head=[json.loads((Path(d)/'builder-map.json').read_text('utf8')) for d in (base_dir,head_dir)]
    for d in (base,head):
        assert d['sha256']==digest(git('show',d['ref']+':build.py'))
        assert d['calls']
    pairs=mapping(base['ref'],head['ref'],base['sourceLines'],head['sourceLines'])
    result={'base':base['ref'],'head':head['ref'],'method':'Coverage.py original Python source arcs and executable statements; actual function call profile','baselineSha256':base['sha256'],'headSha256':head['sha256'],'metrics':{},'uncoveredChanged':[],'regressions':[]}
    def count(items):
        return {'covered':sum(e['hit'] for e in items),'total':len(items)}
    for kind,old in base['elements'].items():
        now=head['elements'][kind]
        prior={identity(kind,e):e for e in old}
        assert len(prior)==len(old) and len({identity(kind,e) for e in now})==len(now)
        changed=[];unchanged=[]
        for e in now:
            before=prior.get(identity(kind,e,pairs))
            if before is None:
                changed.append(e)
                if not e['hit']:result['uncoveredChanged'].append({'kind':kind,**e})
            else:
                unchanged.append(e)
                if before['hit'] and not e['hit']:result['regressions'].append({'kind':kind,'old':before,'head':e})
        assert len(changed)+len(unchanged)==len(now)
        result['metrics'][kind]={'base':count(old),'head':count(now),'changed':count(changed),'unchanged':count(unchanged)}
        if count(now)['covered']*len(old)<count(old)['covered']*len(now):
            result['regressions'].append({'kind':kind,'reason':'module coverage ratio decreased'})
    result['pass']=not result['uncoveredChanged'] and not result['regressions']
    Path(out).write_text(json.dumps(result,indent=2),encoding='utf8')
    print('STRUCTURAL BUILDER',json.dumps(result),flush=True)
    return result['pass']

if __name__=='__main__':
    mode,*args=sys.argv[1:]
    if mode=='measure':measure(*args)
    elif mode=='report':sys.exit(0 if report(*args) else 1)
    else:raise SystemExit('unknown mode')
