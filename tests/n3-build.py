"""Source identity and autonomous dual build, Python stdlib only."""
from pathlib import Path
import importlib.util,xml.etree.ElementTree as ET
from html.parser import HTMLParser
root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('builder',root/'build.py');build=importlib.util.module_from_spec(spec);spec.loader.exec_module(build)
class Scripts(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False);self.cur=None;self.values={}
    def handle_starttag(self,tag,attrs):
        if tag=='script':
            self.cur=dict(attrs).get('id');self.values[self.cur]=''
    def handle_endtag(self,tag):
        if tag=='script':self.cur=None
    def handle_data(self,text):
        if self.cur:self.values[self.cur]+=text
h=Scripts();h.feed((root/'dist/html_dbms.html').read_text('utf8'))
x=ET.parse(root/'dist/html_dbms.xml').getroot();ns='{http://www.w3.org/1999/xhtml}'
xml={e.get('id'):e.text for e in x.iter(ns+'script')}
compiled=build.compile_sources()
for name in ('core','app'):
    expected=build.html_script_safe(compiled[name+'.js'])
    assert h.values[name+'-source']==expected==xml[name+'-source'],name
assert h.values['db-store']==xml['db-store']=='{"format":"HTML_DBMS/5","head":null,"records":{}}'
# The canonical documentation and original license are one inert text node.
class Help(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.inside=False;self.count=0;self.text='';self.hidden=False
    def handle_starttag(self,tag,attrs):
        assert not self.inside,'help must contain text only'
        a=dict(attrs)
        if a.get('id')=='help-panel':self.hidden='hidden' in a
        if a.get('id')=='help-text':assert tag=='div';self.inside=True;self.count+=1
    def handle_endtag(self,tag):
        if self.inside:assert tag=='div';self.inside=False
    def handle_data(self,data):
        if self.inside:self.text+=data
expected_help=(root/'src/architecture.txt').read_bytes().decode('utf8')+'\nЛИЦЕНЗИЯ (оригинал):\n'+(root/'LICENSE').read_bytes().decode('utf8')
help_html=Help();help_html.feed((root/'dist/html_dbms.html').read_text('utf8'));help_html.close()
assert help_html.count==1 and help_html.hidden and help_html.text==expected_help and not help_html.inside
help_xml=x.findall('.//*[@id="help-text"]')
assert len(help_xml)==1 and help_xml[0].text==expected_help and not list(help_xml[0])
assert x.find('.//*[@id="help-panel"]').get('hidden')=='hidden'
for name in ('html','xml'):
    raw=(root/f'dist/html_dbms.{name}').read_text('utf8')
    assert '16384' in raw and 'CompressionStream(' not in raw and 'DecompressionStream(' not in raw
    assert 'publicHeads' not in raw and 'createDocument' not in raw and 'patchDocument' not in raw
print('N3 SOURCE IDENTITY PASS: HTML/XML, exact readable core/app, license, one store and no obsolete runtime')

# R1-A02: separate checks of the individual architectural predicates.
import ast,json,re,shutil,subprocess,sys,os
from tempfile import TemporaryDirectory
source=root/'src'
read=lambda name:(source/name).read_text('utf8')
parsed=ast.parse((root/'build.py').read_text('utf8'))
imports={alias.name.split('.')[0] for n in ast.walk(parsed) if isinstance(n,ast.Import) for alias in n.names}
imports|={n.module.split('.')[0] for n in ast.walk(parsed) if isinstance(n,ast.ImportFrom) and n.module}
assert imports<=sys.stdlib_module_names,'HDBMS-16.2.1: builder imports only stdlib'
core,browser,app,editor=map(read,('core.js','browser-core.js','app.js','json-editor.js'))
e=re.search(r'^export \{([A-Za-z0-9_,]+)\};\n?\Z',core,re.M)
i=re.search(r"^import \{([A-Za-z0-9_,]+)\} from '\./core\.js';\n",browser,re.M)
assert e and i and set(i[1].split(','))<=set(e[1].split(',')),'HDBMS-16.2.2: supported ESM seam'
assert len(re.findall(r'^export\s',core,re.M))==len(re.findall(r'^import\s',browser,re.M))==1,'HDBMS-16.2.2: one seam'
assert app.count('/* JSON_EDITOR */')==1 and compiled['app.js'].count(editor.rstrip('\n'))==1,'HDBMS-16.2.3: exact single editor insertion'
expected_core="(function(){\n'use strict';\n"+core[:e.start()]+browser[:i.start()]+browser[i.end():]+"\n})();"
sandbox=read('sandbox.html').replace('/* SANDBOX_JS */',read('sandbox.js').rstrip('\n'))
sandbox_literal='`'+sandbox.replace('\\','\\\\').replace('`','\\`').replace('${','\\${')+'`'
expected_app=app.replace("'/* SANDBOX_DOCUMENT */'",sandbox_literal).replace('/* JSON_EDITOR */',editor.rstrip('\n'))
assert compiled['core.js']==expected_core.strip(),'HDBMS-16.2.4: core exact readable body'
assert compiled['app.js']==expected_app.strip(),'HDBMS-16.2.4: app/editor/sandbox exact readable bodies'
# Exact source identity above also preserves the current source comments in the build;
# any future comment-only source change requires separate normative activation.
package=json.loads((root/'package.json').read_text('utf8'))
assert not package.get('dependencies') and not package.get('optionalDependencies') and not package.get('peerDependencies'),'HDBMS-16.2.6: no npm runtime dependencies'
class Resources(HTMLParser):
    def __init__(self):super().__init__();self.scripts=[];self.external=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='script':self.scripts.append(a.get('id'))
        if 'src' in a or tag=='link' and 'href' in a:self.external.append((tag,a))
r=Resources();r.feed((root/'dist/html_dbms.html').read_text('utf8'))
assert r.scripts==['db-store','core-source','app-source'] and not r.external,'HDBMS-16.2.7: HTML inline resources, one store'
assert [el.get('id') for el in x.iter(ns+'script')]==r.scripts,'HDBMS-16.2.7: XML script identities'
assert not [el for el in x.iter() if 'src' in el.attrib or el.tag==ns+'link' and 'href' in el.attrib],'HDBMS-16.2.7: XML no external resources'
# Rebuild with only the source tree, LICENSE and canonical builder: no npm or PATH.
with TemporaryDirectory(prefix='hdbms-stdlib-') as tmp:
    d=Path(tmp);shutil.copytree(source,d/'src');shutil.copyfile(root/'LICENSE',d/'LICENSE');shutil.copyfile(root/'build.py',d/'build.py')
    env={**os.environ,'PATH':''}
    def run():return subprocess.run([sys.executable,'-I',str(d/'build.py')],cwd=d,env=env,capture_output=True,text=True)
    result=run();assert result.returncode==0,result.stderr
    for kind in ('html','xml'):
        name='html_dbms.'+kind
        assert (d/'dist'/name).read_bytes()==(root/'dist'/name).read_bytes(),'HDBMS-16.2.1/16.2.6: isolated build exact '+kind
    p=d/'src/browser-core.js';p.write_text(browser.replace(i[0],"import {__unknown_export__} from './core.js';\n"),encoding='utf8')
    result=run();assert result.returncode!=0 and 'Unsupported core module boundary' in result.stderr,'HDBMS-16.2.2: reject unsupported seam'
    p.write_text(browser,encoding='utf8');p=d/'src/app.js';p.write_text(app+'\n/* JSON_EDITOR */\n',encoding='utf8')
    result=run();assert result.returncode!=0 and 'Expected exactly one marker: /* JSON_EDITOR */' in result.stderr,'HDBMS-16.2.3: reject duplicate insertion'
print('R2-02d BUILDER CONTRACTS PASS: stdlib isolated build, ESM seam, one editor, exact source, no npm runtime, inline resources')
