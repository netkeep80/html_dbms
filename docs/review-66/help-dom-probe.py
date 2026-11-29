"""Isolated DOMParser/serialization probe, not native file acceptance."""
from html import escape
import json
from playwright.sync_api import sync_playwright

TEXT='\n<&> "\' &lt; ]]> --\n</div><script>globalThis.injected=true</script>\n<iframe src="https://invalid.example/">\nПривет 😀\n'
PAYLOAD={'format':'HTML_DBMS/5','head':None,'records':{'abcdefghijklmnopqrstuv':'abcd'}}

def sample(xml):
    ns=' xmlns="http://www.w3.org/1999/xhtml"' if xml else ''
    return '<html'+ns+'><head><title>R1</title></head><body><button id="help-toggle">Помощь</button><section id="help-panel" hidden="hidden"><button id="help-close">Закрыть</button><div id="help-text">'+escape(TEXT,quote=False)+'</div></section><script id="db-store" type="application/json">{}</script></body></html>'

def run(executable='/usr/bin/chromium'):
    results=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=executable,headless=True,args=['--no-sandbox'])
        page=browser.new_page()
        requests=[]
        page.on('request',lambda req: requests.append(req.url))
        for xml in (False,True):
            result=page.evaluate('''({xml,raw,text,data})=>{
              const parse=s=>new DOMParser().parseFromString(s,xml?'application/xml':'text/html');
              const doc=parse(raw),get=id=>doc.getElementById(id);
              const help=get('help-text'),panel=get('help-panel');
              const initial=help.textContent===text&&help.childNodes.length===1&&help.firstChild.nodeType===3&&panel.hasAttribute('hidden');
              const template=doc.documentElement.cloneNode(true);
              const exp=d=>{const root=template.cloneNode(true);root.querySelector('#db-store').textContent=JSON.stringify(d);const out=xml?'<?xml version="1.0" encoding="UTF-8"?>\\n'+new XMLSerializer().serializeToString(root):'<!doctype html>\\n'+root.outerHTML;return {out,bytes:new Blob([out]).size};};
              const before=exp(data),base=exp({}).bytes-2;
              panel.removeAttribute('hidden');const visible=!panel.hasAttribute('hidden'),during=exp(data);
              panel.setAttribute('hidden','hidden');const after=exp(data),again=parse(before.out);
              return {format:xml?'XML':'HTML',initial,visible,export_equal:before.out===during.out&&during.out===after.out,exact_reparse:!again.querySelector('parsererror')&&again.querySelectorAll('#help-text').length===1&&again.getElementById('help-text').textContent===text&&again.getElementById('help-text').children.length===0&&again.getElementById('help-panel').hasAttribute('hidden'),no_injection:globalThis.injected===undefined,template_bytes:base,store_bytes:new Blob([JSON.stringify(data)]).size,blob_bytes:before.bytes,exact_size:before.bytes===base+new Blob([JSON.stringify(data)]).size};
            }''',{'xml':xml,'raw':sample(xml),'text':TEXT,'data':PAYLOAD})
            assert all(result[k] for k in ('initial','visible','export_equal','exact_reparse','no_injection','exact_size')),result
            results.append(result)
        assert not requests,requests
        version=browser.version
        browser.close()
    return {'scope':'detached DOMParser only; no production core/real file/GUI/editor/stage/session; file navigation blocked by environment','browser':version,'network_requests':len(requests),'results':results}

if __name__=='__main__':
    print(json.dumps(run(),ensure_ascii=False,indent=2))
