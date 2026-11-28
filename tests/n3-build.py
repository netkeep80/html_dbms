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
for name in ('html','xml'):
    raw=(root/f'dist/html_dbms.{name}').read_text('utf8')
    assert (root/'LICENSE').read_text('utf8') in raw
    assert '16384' in raw and 'CompressionStream(' not in raw and 'DecompressionStream(' not in raw
    assert 'publicHeads' not in raw and 'createDocument' not in raw and 'patchDocument' not in raw
print('N3 SOURCE IDENTITY PASS: HTML/XML, exact readable core/app, license, one store and no obsolete runtime')
