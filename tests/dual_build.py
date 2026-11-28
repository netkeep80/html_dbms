"""Cross-format builder/serializer acceptance. Real file:// is a manual gate (#31)."""
from pathlib import Path
from html.parser import HTMLParser
import os
import sys
import json
import subprocess
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
XHTML='http://www.w3.org/1999/xhtml'

class ExtractHTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.current=None
        self.scripts={}
        self.styles=[]
        self.comments=[]
    def handle_starttag(self,tag,attrs):
        if tag=='script':
            self.current=dict(attrs).get('id','dynamic-'+str(len(self.scripts)))
            self.scripts[self.current]=''
        elif tag=='style':
            self.current='style'
            self.styles.append('')
    def handle_endtag(self,tag):
        if tag in ('script','style'):self.current=None
    def handle_data(self,data):
        if self.current=='style':self.styles[-1]+=data
        elif self.current is not None:self.scripts[self.current]+=data
    def handle_comment(self,data):self.comments.append(data)



# Acorn and esbuild are test-only syntax parsers, not production compilers.
NODE_AUDIT=r"""
const fs=require('node:fs'),assert=require('node:assert/strict'),acorn=require('acorn'),esbuild=require('esbuild');
const input=JSON.parse(fs.readFileSync(0,'utf8'));
function js(source,sourceType='script',requiredName=null){
 const comments=[],strings=[];
 const root=acorn.parse(source,{ecmaVersion:'latest',sourceType,onComment:comments});
 if(requiredName)assert.ok(comments.some(c=>/[А-Яа-яЁё]{3}/.test(c.value)),'Missing meaningful Russian JS comment');
 const identifiers=new Set();
 function visit(n){
  if(!n||typeof n!=='object')return;
  if(n.type==='Identifier')identifiers.add(n.name);
  if(n.type==='Literal'&&typeof n.value==='string')strings.push(n.value);
  if(n.type==='TemplateLiteral'&&!n.expressions.length)strings.push(n.quasis.map(q=>q.value.cooked).join(''));
  if(n.type==='CallExpression'||n.type==='NewExpression')assert.ok(!['require','eval','Function'].includes(n.callee?.name),'Unexpected runtime loader');
  if(n.type==='MemberExpression')assert.ok(!(n.object?.name==='module'&&n.property?.name==='exports')&&n.object?.name!=='Buffer','Node-only runtime');
  for(const v of Object.values(n)){if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==='object'&&v.type)visit(v);}
 }
 visit(root);if(requiredName)assert.ok(identifiers.has(requiredName),'Missing readable name '+requiredName);return strings;
}
function css(source){
 const result=esbuild.transformSync(source,{loader:'css',logLevel:'silent'});
 assert.equal(result.warnings.length,0,'CSS parser warnings');
 const unquoted=source.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,'');
 assert.ok(/\/\*[\s\S]*?[А-Яа-яЁё]{3}[\s\S]*?\*\//.test(unquoted),'Missing Russian CSS comment');
}
js('/* Проверяемый комментарий */ const meaningfulName=1;','script','meaningfulName');
assert.throws(()=>js('const meaningfulName="/* Поддельный комментарий */";','script','meaningfulName'));
assert.throws(()=>js('/* Проверяемый комментарий */ const x=1;','script','meaningfulName'));
css('/* Проверяемый стиль */ body {color:red}');
assert.throws(()=>css('body{color:red}'));
assert.throws(()=>css('body{content:"/* Поддельный комментарий */"}'));
input.css.forEach(css);
if(input.scripts){
 js(input.scripts['core-source'],'script','verifySnapshot');
 const app=js(input.scripts['app-source'],'script','runRpc'),starter=js(input.scripts['starter-source'],'module','main');
 const sandbox=app.find(s=>s.startsWith('<!doctype html>')&&s.includes('html-dbms-ready'));
 const starterMarkup=starter.find(s=>s.startsWith('<header>')&&s.includes('new-document'));
 const starterCSS=starter.find(s=>s.includes('body{')&&s.includes('font:'));
 assert.ok(sandbox&&starterMarkup&&starterCSS,'Embedded sandbox/starter missing');
 css(starterCSS);console.log(JSON.stringify({sandbox,starterMarkup,starterCSS}));
}else{js(input.sandbox,'script','request');console.log('{}');}
"""
def syntax_audit(html_scripts,xml):
    architecture=(ROOT/'src/architecture.txt').read_text('utf8')
    license_text=(ROOT/'LICENSE').read_text('utf8')
    assert any(architecture in c and license_text in c for c in html_scripts.comments), 'Architecture/license missing'
    xml_comments=ET.fromstring(xml,parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)))
    assert any(node.tag is ET.Comment and architecture in node.text and license_text in node.text for node in xml_comments.iter()), 'XML architecture/license missing'
    styles=[node.text or '' for node in xml_comments.iter('{'+XHTML+'}style')]
    assert html_scripts.styles==styles
    assert len(styles)==1
    assert json.loads(html_scripts.scripts['db-store'])=={'format':'HTML_DBMS/4','publicHeads':{},'records':{}}
    result=json.loads(subprocess.check_output(['node','-e',NODE_AUDIT],input=json.dumps({'scripts':html_scripts.scripts,'css':styles}),text=True,cwd=ROOT))
    sandbox=ExtractHTML();sandbox.feed(result['sandbox']);sandbox.close()
    starter=ExtractHTML();starter.feed(result['starterMarkup']);starter.close()
    assert any('CSP' in c and 'запрещает' in c for c in sandbox.comments)
    assert len(sandbox.scripts)==1 and not starter.scripts
    assert result['starterCSS']==(ROOT/'src/starter.css').read_text('utf8')
    expected_sandbox=(ROOT/'src/sandbox.html').read_text('utf8').replace('/* SANDBOX_JS */',(ROOT/'src/sandbox.js').read_text('utf8').rstrip('\n'))
    assert result['sandbox']==expected_sandbox, 'Nested source/comments changed during build'
    subprocess.check_output(['node','-e',NODE_AUDIT],input=json.dumps({'sandbox':next(iter(sandbox.scripts.values())),'css':sandbox.styles+starter.styles}),text=True,cwd=ROOT)
    print('SYNTAX AUDIT PASS: HTML/XML, shell/core/starter/sandbox AST, markup and CSS; readable comments and names, no Node loader')

def get_xml_store(xml):
    node=ET.fromstring(xml).find('.//{'+XHTML+'}script[@id="db-store"]')
    assert node is not None
    return json.loads(node.text)


def main():
    before=[(ROOT/'dist'/('html_dbms.'+ext)).read_bytes() for ext in ('html','xml')]
    subprocess.run([sys.executable,'build.py'],cwd=ROOT,check=True,env={**os.environ,'PATH':''})
    assert before==[(ROOT/'dist'/('html_dbms.'+ext)).read_bytes() for ext in ('html','xml')], 'Non-deterministic build'
    html=(ROOT/'dist/html_dbms.html').read_text(encoding='utf-8')
    xml=(ROOT/'dist/html_dbms.xml').read_text(encoding='utf-8')
    assert html.startswith('<!doctype html>')
    assert xml.startswith('<?xml version="1.0" encoding="UTF-8"?>')
    document=ET.fromstring(xml)
    assert document.tag=='{'+XHTML+'}html'
    assert all(elem.tag.startswith('{'+XHTML+'}') for elem in document.iter())
    ids=[elem.attrib['id'] for elem in document.iter() if 'id' in elem.attrib]
    assert len(ids)==len(set(ids))
    html_scripts=ExtractHTML();html_scripts.feed(html)
    xml_scripts=[x for x in document.iter() if x.tag=='{'+XHTML+'}script']
    assert len(xml_scripts)==4
    for x in xml_scripts:
        key=x.attrib.get('id')
        content=x.text or ''
        assert key in ('db-store','starter-source','core-source','app-source')
        assert content==html_scripts.scripts[key], key
    assert get_xml_store(xml)==json.loads(html_scripts.scripts['db-store'])
    syntax_audit(html_scripts,xml)
    assert 'allow-scripts' in xml and 'allow-same-origin' not in xml
    assert max(len(html.encode('utf-8')),len(xml.encode('utf-8')))<=256*1024*1024
    assert not any(x in html for x in ('require(\"node:crypto\")','Buffer.from','module.exports','sourceMappingURL='))
    # Audit unusual but valid JSON content while leaving encrypted records untouched.
    sentinel='\u003cscript/> & ]]> </script> \u2028 π'
    physical={'format':'HTML_DBMS/4','records':{'ABCD':sentinel},'publicHeads':{'Участники':'A'*64}}
    raw=json.dumps(physical,ensure_ascii=False)
    from importlib.machinery import SourceFileLoader
    build=SourceFileLoader('hdbms_builder',str(ROOT/'build.py')).load_module()
    # XML text may use escaped characters or split CDATA, but must round-trip.
    xml_modified=xml.replace('<![CDATA[{"format":"HTML_DBMS/4","publicHeads":{},"records":{}}]]>',build.cdata(raw))
    assert get_xml_store(xml_modified)==physical
    assert ET.fromstring(xml_modified).tag=='{'+XHTML+'}html'
    from importlib.machinery import SourceFileLoader
    build=SourceFileLoader('hdbms_builder',str(ROOT/'build.py')).load_module()
    assert build.html_script_safe("const x='</script>';") == "const x='<\\/script>';"
    assert build.html_script_safe("const y='</ScRiPt >';") == "const y='<\\/ScRiPt >';"
    for text in ['some ]]> text','</script> & <tag>', '🙂 Привет & < >']:
        wrapped='<root>'+build.cdata(text)+'</root>'
        assert ET.fromstring(wrapped).text==text
    assert not any(x in xml for x in ['/* CORE_JS */','/* APP_JS */','/* STARTER_JS */'])
    print('DUAL BUILD PASS: XHTML namespace, well-formed XML, exact JS/CSS data, special strings, physical-store parity')

if __name__=='__main__':main()
