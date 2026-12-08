"""C1 real native HTML file and HTTPS, exact download and independent fault witnesses."""
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import hashlib,json,os,re,ssl,subprocess,time
from playwright.sync_api import sync_playwright,expect
from browser_network import block_service_workers
from browser_editor_helpers import create_database,close_editor,fill_patch,submit_patch,read_value,open_editor,help_roundtrip
ROOT=Path(__file__).resolve().parents[1]
def extract(raw,kind):
    m=re.search(rb'<script id="db-store" type="application/json">(.*?)</script>',raw,re.S)
    assert m
    return json.loads(m.group(1))
def shell(raw):
    return re.sub(rb'(<script id="db-store" type="application/json">).*?(</script>)',rb'\1\2',raw,count=1,flags=re.S)
def head(p):return p.locator('#current-root').text_content()
def select(p,h):
    p.locator('#head').evaluate('(e,h)=>{e.value=h;e.dispatchEvent(new Event("input",{bubbles:true}));}',h)
    p.locator('#open-head').click();expect(p.locator('#current-root')).to_have_text(h)
def save(p,path):
    with p.expect_download() as d:p.locator('#save').click()
    d.value.save_as(path);return path.read_bytes()
def patch(p,ops):
    fill_patch(p,json.dumps(ops,ensure_ascii=False));submit_patch(p)
    expect(p.locator('#tx-preview')).to_be_visible()
    h=p.locator('#tx-candidate').text_content().split(': ',1)[1]
    p.locator('#tx-confirm').click();expect(p.locator('#current-root')).to_have_text(h)
    close_editor(p);return h
def choose(p,public=False):
    p.locator('#compact').click();expect(p.locator('#compact-preview')).to_be_visible()
    p.locator('#compact-public' if public else '#compact-private').click()
    expect(p.locator('#compact-confirm')).to_be_visible(timeout=20000)
def download(p,path,before,kind):
    h=p.locator('#compact-head').text_content().split(': ',1)[1]
    sizes=[int(x) for x in re.findall(r'-?\d+',p.locator('#compact-size').text_content())]
    assert sizes[0]==len(before) and sizes[2]==sizes[1]-sizes[0],sizes
    with p.expect_download() as d:p.locator('#compact-confirm').click()
    d.value.save_as(path);raw=path.read_bytes();assert len(raw)==sizes[1],sizes
    assert len(extract(raw,kind)['records'])==1 and shell(raw)==shell(before)
    p.wait_for_timeout(2100)
    return h,raw
def cancel(p):
    p.locator('#compact-cancel').click();expect(p.locator('#compact-preview')).to_have_count(0)
def setup(p,url):
    p.goto(url);p.wait_for_function('!!globalThis.HTML_DBMS && isSecureContext && !!crypto.subtle')
    p.wait_for_function("document.getElementById('status').textContent.length>0")
def install_hooks(p):
    p.evaluate("""()=>{
      const NativeBlob=Blob,make=URL.createObjectURL,revoke=URL.revokeObjectURL,s=crypto.subtle;
      const state=window.c58={blobCount:0,urls:0,revokes:0,crypto:0,hold:false,wrong:false,failURL:false,failNotice:false,failClick:false};
      const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(state.failClick&&this.download.startsWith('html_dbms_5_compact'))throw Error('test click fault');return click.call(this);};
      window.Blob=function(...args){const b=new NativeBlob(...(state.wrong?[['wrong']]:args));state.last=b;state.blobCount++;return b;};
      URL.createObjectURL=function(b){state.same=b===(state.prepared||state.last);if(state.failURL)throw Error('test URL fault');state.urls++;return make.call(URL,b);};
      URL.revokeObjectURL=function(u){state.revokes++;return revoke.call(URL,u);};
      for(const name of ['digest','encrypt','decrypt']){const original=s[name];s[name]=async function(...args){state.crypto++;const out=await original.apply(this,args);if(name==='digest'&&state.hold){state.entered=true;await new Promise(r=>state.release=r);state.hold=false;}return out;};}
      const status=document.getElementById('status'),desc=Object.getOwnPropertyDescriptor(Node.prototype,'textContent');
      Object.defineProperty(status,'textContent',{configurable:true,get(){return desc.get.call(this)},set(v){if(state.failNotice&&String(v).startsWith('Загрузка компактной'))throw Error('test notice fault');desc.set.call(this,v);}});
    }""")

def install_sc2_export_hooks(p):
    p.evaluate("""()=>{
        const s=window.sc2={exports:0,stringifies:0,envelopeSizes:0,allStringifies:0,serializations:0,blobs:0,dispatch:0,urls:0,revokes:0,failSerialize:false};
        const clone=Node.prototype.cloneNode,stringify=JSON.stringify,outer=Object.getOwnPropertyDescriptor(Element.prototype,'outerHTML'),NativeBlob=Blob;
        const url=URL.createObjectURL,revoke=URL.revokeObjectURL,click=HTMLAnchorElement.prototype.click,tracked=new Set();
        Node.prototype.cloneNode=function(...a){if(this.nodeType===1&&this.localName==='html'&&this.querySelector('#db-store'))s.exports++;return clone.apply(this,a)};
        // envelopeBytes() serializes empty records only for fixed envelope sizing.
        // Distinguish that constant-size calculation from export of physical slots.
        JSON.stringify=function(v,...a){s.allStringifies++;if(v&&v.format==='HTML_DBMS/5'&&v.records){if(Object.keys(v.records).length)s.stringifies++;else s.envelopeSizes++;}return stringify.call(this,v,...a)};
        Object.defineProperty(Element.prototype,'outerHTML',{...outer,get(){if(this.localName==='html'&&this.querySelector('#db-store')){s.serializations++;if(s.failSerialize)throw Error('SC2 injected HTML serializer failure');}return outer.get.call(this);}});
        window.Blob=function(...a){s.blobs++;const b=new NativeBlob(...a);s.last=b;return b};
        URL.createObjectURL=function(b){const u=url.call(this,b);tracked.add(u);s.urls++;s.same=b===s.prepared;return u};
        URL.revokeObjectURL=function(u){if(tracked.delete(u))s.revokes++;return revoke.call(this,u)};
        HTMLAnchorElement.prototype.click=function(){if(this.download.startsWith('html_dbms_5_compact'))s.dispatch++;return click.call(this)};
    }""")
def sc2_unpublish(p):
    # Publication controls are inside the initially hidden info panel.
    toggle=p.locator('#info-toggle')
    if not p.locator('#hide-head').is_visible():toggle.click()
    expect(p.locator('#hide-head')).to_be_visible()
    p.locator('#hide-head').click()
    toggle.click()
def sc2_counts(p):
    return p.evaluate("()=>Object.fromEntries(['exports','stringifies','envelopeSizes','allStringifies','serializations','blobs','dispatch','urls','revokes'].map(k=>[k,sc2[k]]))")
def sc2_isolate_coverage(p):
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

def sc2_native(ctx,tmp):
    results=[]
    for kind in ('html',):
        p=ctx.new_page();p.on('dialog',lambda d:d.accept());downloads=[]
        p.on('download',lambda d:downloads.append(d.suggested_filename) if d.suggested_filename.startswith('html_dbms_5_compact') else None)
        setup(p,(ROOT/'dist'/f'html_dbms.{kind}').as_uri())
        p.locator('#new-db').click();p.wait_for_function("document.getElementById('current-root').textContent.length===64")
        g=head(p);h=patch(p,[{'op':'add','path':'/doc','value':{'a':1}}])
        sc2_unpublish(p)
        src=tmp/f'sc2-source-{kind}.{kind}';before=save(p,src);assert extract(before,kind)['head'] is None
        install_sc2_export_hooks(p)
        # Actual field input event after verification: call stale confirmation in
        # the same task, then verify no compact dispatch and recover selection.
        choose(p,True)
        p.evaluate("""g=>{const yes=document.getElementById('compact-confirm'),f=document.getElementById('head');f.value=g;f.dispatchEvent(new Event('input',{bubbles:true}));yes.click()}""",g)
        expect(p.locator('#compact-preview')).to_have_count(0);select(p,h)
        assert not downloads and sc2_counts(p)['dispatch']==0
        # Hash changed, stale confirmation invoked before the queued hashchange.
        choose(p,True)
        p.evaluate("""g=>{const yes=document.getElementById('compact-confirm');location.hash='head='+g;yes.click()}""",g)
        expect(p.locator('#current-root')).to_have_text(g);expect(p.locator('#compact-preview')).to_have_count(0)
        assert not downloads and sc2_counts(p)['dispatch']==0;select(p,h)
        # Native HTML serializer fault after candidate/export admission.
        p.evaluate('sc2.failSerialize=true');p.locator('#compact').click();p.locator('#compact-public').click()
        p.wait_for_function("document.getElementById('status').textContent.includes('SC2 injected HTML serializer failure')")
        expect(p.locator('#compact-preview')).to_have_count(0)
        assert not downloads and sc2_counts(p)['dispatch']==0
        p.evaluate('sc2.failSerialize=false')
        # Same physical source/publication after all cancelled/refused candidates.
        assert save(p,tmp/f'sc2-unchanged-{kind}.{kind}')==before
        p.wait_for_timeout(2100)
        prior=sc2_counts(p);choose(p);counts=sc2_counts(p)
        # Exact one nonempty physical store serialization before confirmation;
        # allow the separate preparation-only constant-size envelope arithmetic
        # and payload serialization, but require zero of *all* stringify calls
        # after confirmation (the complete counter vector below).
        assert counts['envelopeSizes']>prior['envelopeSizes']
        assert counts['allStringifies']>prior['allStringifies']
        assert counts=={**prior,'exports':prior['exports']+1,'stringifies':prior['stringifies']+1,'envelopeSizes':counts['envelopeSizes'],'allStringifies':counts['allStringifies'],'serializations':prior['serializations']+1,'blobs':prior['blobs']+1},(prior,counts)
        probe=sc2_isolate_coverage(p)
        counts=sc2_counts(p)
        if probe is not None:assert counts==probe
        p.evaluate('sc2.prepared=sc2.last')
        help_roundtrip(p);assert sc2_counts(p)==counts and p.evaluate('sc2.prepared===sc2.last')
        p.locator('#help-toggle').click();expect(p.locator('#help-panel')).to_be_visible()
        # Two confirm clicks in one task, then another stale callback after removal.
        with p.expect_download() as d:
            p.evaluate("""()=>{const yes=window.sc2Yes=document.getElementById('compact-confirm');yes.click();yes.click()}""")
        dest=tmp/f'sc2-double-{kind}.{kind}';d.value.save_as(dest)
        assert p.evaluate("""({raw,kind})=>{const d=new DOMParser().parseFromString(raw,'text/html'),n=d.querySelectorAll('#help-text');return !d.querySelector('parsererror')&&d.getElementById('help-panel').hasAttribute('hidden')&&n.length===1&&n[0].textContent===document.getElementById('help-text').textContent;}""",{'raw':dest.read_text('utf8'),'kind':kind})
        p.locator('#help-close').click()
        expect(p.locator('#compact-preview')).to_have_count(0);p.evaluate('sc2Yes.click()')
        p.wait_for_function('n=>sc2.revokes===n+1',arg=counts['revokes'])
        actual=sc2_counts(p);expected={**counts,'dispatch':counts['dispatch']+1,'urls':counts['urls']+1,'revokes':counts['revokes']+1}
        assert actual==expected,(counts,actual)
        assert p.evaluate('sc2.same') is True and len(downloads)==1
        if probe is not None:
            coverage_checkpoint('sc2-after',p.main_frame,'src/app.js')
            assert sc2_counts(p)==actual
            target=Path(os.environ['HDBMS_COVERAGE_BROWSER'])/f'sc2-a04-{kind}.json'
            target.write_text(json.dumps({'beforeConfirm':counts,'afterConfirm':actual,'pullNoninterference':True},ensure_ascii=False,indent=2),'utf8')
            print('SC2-A04 PULL NONINTERFERENCE PASS',kind,flush=True)
        assert extract(dest.read_bytes(),kind)['head'] is None
        assert save(p,tmp/f'sc2-final-source-{kind}.{kind}')==before
        results.append({'format':kind,'fieldCancellation':True,'hashCancellation':True,'serializerFault':True,'beforeConfirm':counts,'afterConfirm':actual,'sameBlob':True,'downloads':len(downloads),'sourceSha256':hashlib.sha256(before).hexdigest(),'outputSha256':hashlib.sha256(dest.read_bytes()).hexdigest()})
        p.close();print('SC2 NATIVE DISPATCH PASS',kind,json.dumps(results[-1]),flush=True)
    return results

def sc2_rpc(ctx,tmp):
    # External observer, installed before the actual sandbox bootstrap, obtains
    # its genuine channel only for sending adversarial test messages. No runtime
    # API, code rewrite, or bypass of the parent's message validator.
    ctx.add_init_script("""(()=>{
        if(self===top)return;
        const Native=MessageChannel;
        window.MessageChannel=class extends Native{
            constructor(){super();if(!window.sc2Port){window.sc2Port=this.port1;window.sc2Replies={};this.port1.addEventListener('message',e=>{if(e.data?.kind==='html-dbms-reply')sc2Replies[e.data.id]=e.data});}}
        };
    })()""")
    p=ctx.new_page();p.on('dialog',lambda d:d.accept());downloads=[]
    p.on('download',lambda d:downloads.append(d.suggested_filename) if d.suggested_filename.startswith('html_dbms_5_compact') else None)
    setup(p,(ROOT/'dist'/'html_dbms.html').as_uri())
    entry={'type':'application/javascript','source':"""export async function main(db,mount){mount.textContent='SC2 ready';mount.dataset.api=Object.keys(db).sort().join(',');}"""}
    create_database(p,json.dumps({'entry':entry,'a':1}));close_editor(p);g=head(p)
    sc2_unpublish(p);before=save(p,tmp/'sc2-rpc-source.html');assert extract(before,'html')['head'] is None
    # Hold one genuine MessageEvent in the receiver's event boundary, rather
    # than simulate an old RPC with a new session's port.
    p.evaluate("""()=>{
        const desc=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'),close=MessagePort.prototype.close,send=MessagePort.prototype.postMessage;
        window.sc2Rpc={held:null,closed:new Set(),replies:[]};
        Object.defineProperty(MessagePort.prototype,'onmessage',{...desc,set(fn){
            if(typeof fn!=='function')return desc.set.call(this,fn);
            const port=this;return desc.set.call(this,function(e){
                if(e.data?.kind==='html-dbms-rpc'&&e.data.id===880002){sc2Rpc.held={port,fn,event:e};return;}
                return fn.call(this,e);
            });
        }});
        MessagePort.prototype.close=function(){sc2Rpc.closed.add(this);return close.call(this)};
        MessagePort.prototype.postMessage=function(v,...a){if(v?.kind==='html-dbms-reply'&&(v.id===880001||v.id===880002))sc2Rpc.replies.push(v);return send.call(this,v,...a)};
    }""")
    p.locator('#launch-entry').click();frame=p.frame_locator('#entry-area iframe')
    expect(frame.locator('#app')).to_have_text('SC2 ready')
    expect(frame.locator('#app')).to_have_attribute('data-api','exportJson,getHead,patch,read')
    attack=frame.locator('#app').evaluate("""()=>{
        const errors=[];
        for(const attack of [()=>parent.document.getElementById('compact').click(),()=>parent.HTML_DBMS.prepareCompact({},'')]){
            try{attack();errors.push('ALLOWED')}catch(e){errors.push(e.name)}
        }
        // The real live MessagePort, not a forged WindowProxy message.
        sc2Port.postMessage({kind:'html-dbms-rpc',id:880001,method:'prepareCompact',payload:{publish:true}});
        parent.postMessage({kind:'html-dbms-rpc',id:880003,method:'prepareCompact',payload:{publish:true}},'*');
        return errors;
    }""")
    assert attack==['SecurityError','SecurityError'],attack
    p.wait_for_function("sc2Rpc.replies.some(x=>x.id===880001)")
    reply=p.evaluate('sc2Rpc.replies.find(x=>x.id===880001)')
    assert reply['ok'] is False and 'Неизвестный RPC' in reply['error'],reply
    expect(p.locator('#compact-preview')).to_have_count(0);assert not downloads
    frame.locator('#app').evaluate("""()=>sc2Port.postMessage({kind:'html-dbms-rpc',id:880002,method:'patch',payload:{operations:[{op:'add',path:'/SC2_FORGED',value:true}]}})""")
    p.wait_for_function('!!sc2Rpc.held')
    # Trusted user starts candidate with publication choice but never confirms.
    choose(p,True);expect(p.locator('#entry-area iframe')).to_have_count(0)
    assert p.evaluate('sc2Rpc.closed.has(sc2Rpc.held.port)')
    p.evaluate("async()=>{const x=sc2Rpc.held;await x.fn.call(x.port,x.event)}")
    expect(p.locator('#tx-preview')).to_have_count(0);assert not downloads
    cancel(p);p.locator('#launch-entry').click();expect(p.frame_locator('#entry-area iframe').locator('#app')).to_have_text('SC2 ready')
    # Replay the identical delayed event while a new session exists.
    p.evaluate("async()=>{const x=sc2Rpc.held;await x.fn.call(x.port,x.event)}")
    assert p.evaluate('sc2Rpc.replies.filter(x=>x.id===880002).length')==0
    expect(p.locator('#tx-preview')).to_have_count(0);expect(p.locator('#compact-preview')).to_have_count(0)
    assert head(p)==g and not downloads
    after=save(p,tmp/'sc2-rpc-unchanged.html');assert after==before and extract(after,'html')['head'] is None
    result={'unknownRpc':reply,'directAccess':attack,'oldPortClosed':True,'oldGenuineEventDeliveredAfterRevoke':True,'oldEventReplies':0,'compactDownloads':len(downloads),'sourceSha256':hashlib.sha256(before).hexdigest(),'afterSha256':hashlib.sha256(after).hexdigest(),'publication':None}
    p.close();print('SC2 SANDBOX RPC PASS',json.dumps(result,ensure_ascii=False),flush=True);return result

def export79_https(ctx,origin,tmp):
    # Reuse the real loopback TLS server; no route fulfillment or modified HTML.
    p=ctx.new_page();downloads=[];errors=[]
    p.on('dialog',lambda d:d.accept());p.on('download',lambda d:downloads.append(d.suggested_filename))
    p.on('pageerror',lambda e:errors.append(str(e)))
    try:
        url=origin+'html_dbms.html'
        response=p.goto(url)
        assert response.ok and response.url==url and response.body()==(ROOT/'dist'/'html_dbms.html').read_bytes()
        assert p.evaluate("()=>location.protocol==='https:'&&isSecureContext&&!!crypto.subtle")
        p.wait_for_function("document.getElementById('status').textContent.length>0")
        project={'name':'Учебный 😀','n':1.25}
        source="""export function main(db,mount){
          mount.textContent='Export';mount.dataset.state='ready';
          mount.onclick=async()=>{mount.dataset.state='pending';try{
            const value=await db.read('/projects/P1');
            const receipt=await db.exportJson(JSON.stringify({projects:{P1:value}},null,2)+'\\n','project-P1.json');
            mount.dataset.receipt=JSON.stringify(receipt);mount.dataset.state='done';
          }catch(e){mount.dataset.error=e.message;mount.dataset.state='cancelled';}};
        }"""
        root={'entry':{'type':'application/javascript','source':source},'projects':{'P1':project,'P2':{'n':2}}}
        create_database(p,json.dumps(root,ensure_ascii=False));close_editor(p)
        h=head(p);before=save(p,tmp/'export79-https-before.html');n=len(downloads)
        p.locator('#launch-entry').click();frame=p.frame_locator('#entry-area iframe')
        expect(frame.locator('#app')).to_have_attribute('data-state','ready')
        assert p.locator('#entry-area iframe').get_attribute('sandbox')=='allow-scripts'
        expected=(json.dumps({'projects':{'P1':project}},ensure_ascii=False,indent=2)+'\n').encode('utf8')
        frame.locator('#app').click();expect(p.locator('#json-export-preview')).to_be_visible()
        assert p.locator('#json-export-text').text_content().encode('utf8')==expected
        p.locator('#json-export-cancel').click();expect(frame.locator('#app')).to_have_attribute('data-state','cancelled')
        assert 'CANCELLED' in frame.locator('#app').get_attribute('data-error')
        expect(p.locator('#json-export-preview')).to_have_count(0)
        p.wait_for_timeout(350);assert len(downloads)==n
        frame.locator('#app').click();expect(p.locator('#json-export-preview')).to_be_visible()
        assert len(downloads)==n
        with p.expect_download() as d:p.locator('#json-export-confirm').click()
        assert d.value.suggested_filename=='project-P1.json' and d.value.path().read_bytes()==expected
        expect(frame.locator('#app')).to_have_attribute('data-state','done')
        assert json.loads(frame.locator('#app').get_attribute('data-receipt'))=={'filename':'project-P1.json','bytes':len(expected),'initiated':True}
        assert len(downloads)==n+1 and head(p)==h
        assert save(p,tmp/'export79-https-after.html')==before
        assert not errors,errors
        print('HDBMS-43 HTTPS EXACT DIST / CANCEL NO DOWNLOAD / EXACT UTF8 / UNCHANGED STORE PASS',len(expected),hashlib.sha256(expected).hexdigest(),flush=True)
    finally:p.close()

with TemporaryDirectory(prefix='hdbms58-') as td,sync_playwright() as pw:
    tmp=Path(td)
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',str(tmp/'key.pem'),'-out',str(tmp/'cert.pem')],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(tmp/'cert.pem',tmp/'key.pem');server.socket=tls.wrap_socket(server.socket,server_side=True)
    Thread(target=server.serve_forever,daemon=True).start();origin='https://127.0.0.1:'+str(server.server_port)+'/'
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True,ignore_https_errors=True,viewport={'width':1440,'height':900})
    network=[];ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) and not r.url.startswith(origin) else None)
    ctx.route('http**/*',lambda r:r.continue_() if r.request.url.startswith(origin) else r.abort());block_service_workers(ctx,network)
    evidence=[]
    try:
        for transport in ['file','https']:
            for kind in ['html']:
                p=ctx.new_page();p.on('dialog',lambda d:d.accept());errors=[];downloads=[]
                p.on('pageerror',lambda e:errors.append(str(e)));p.on('download',lambda d:downloads.append(d))
                url=(ROOT/'dist'/f'html_dbms.{kind}').as_uri() if transport=='file' else origin+f'html_dbms.{kind}'
                setup(p,url);p.locator('#new-db').click();p.wait_for_function("document.getElementById('current-root').textContent.length===64")
                g=head(p)
                S={'text':'界😀','array':[1,True,None],'$refs':'user value','a/b':{'~':False,'__proto__':'safe'}}
                h=patch(p,[{'op':'add','path':'/doc','value':S}])
                before=save(p,tmp/f'before-{transport}.{kind}')
                assert extract(before,kind)['head']==h and len(extract(before,kind)['records'])==2
                # cancel before and after actual candidate verification
                n=len(downloads);p.locator('#compact').click();cancel(p)
                choose(p);assert len(downloads)==n;cancel(p);assert len(downloads)==n
                # historical genesis, already known public IDH -> private copy
                select(p,g);choose(p);assert p.locator('#compact-source').text_content().endswith(g)
                assert p.locator('#compact-head').text_content().endswith(g)
                assert 'не отзывает доступ' in p.locator('#compact-access').text_content()
                old,raw=download(p,tmp/f'genesis-{transport}.{kind}',before,kind)
                assert old==g and extract(raw,kind)['head'] is None
                assert set(extract(raw,kind)['records'].items())<=set(extract(before,kind)['records'].items())
                assert head(p)==g and save(p,tmp/f'unchanged-{transport}.{kind}')==before
                # actual multi-event compact, publication explicit
                select(p,h);choose(p,True);assert '2 → 1' in p.locator('#compact-count').text_content()
                dest=tmp/f'compact-{transport}.{kind}';new,raw=download(p,dest,before,kind)
                data=extract(raw,kind);assert data['head']==new and head(p)==h
                assert save(p,tmp/f'after-{transport}.{kind}')==before
                whitespace=tmp/f'whitespace-{transport}.{kind}'
                whitespace.write_bytes(raw+b'\n'*11) # separate variant, retain original exact download
                other=ctx.new_page();other.on('dialog',lambda d:d.accept())
                other.goto(whitespace.as_uri());expect(other.locator('#current-root')).to_have_text(new)
                assert other.locator('#entry-area iframe').count()==0 and read_value(other)=={'entry':None,'doc':S}
                choose(other);assert other.locator('#compact-head').text_content().endswith(new)
                samefile=tmp/f'idempotent-{transport}.{kind}'
                _,same=download(other,samefile,raw,kind);assert extract(same,kind)['records']==data['records'] and extract(same,kind)['head'] is None
                # private file requires explicit known IDH, then ordinary patch/reopen
                other.goto(samefile.as_uri());expect(other.locator('#current-root')).to_have_text('Не открыта')
                select(other,new);choose(other,True)
                assert '+62' in other.locator('#compact-size').text_content()
                assert 'не размер исходного файла' in other.locator('#compact-size').text_content()
                _,published=download(other,tmp/f'republished-{transport}.{kind}',same,kind)
                assert extract(published,kind)['records']==data['records'] and extract(published,kind)['head']==new
                assert whitespace.read_bytes()==raw+b'\n'*11 and dest.read_bytes()==raw
                nexthead=patch(other,[{'op':'add','path':'/subsequent','value':True}])
                saved=tmp/f'subsequent-{transport}.{kind}';after=save(other,saved);assert len(extract(after,kind)['records'])==2
                other.goto(saved.as_uri()+'#head='+nexthead);expect(other.locator('#current-root')).to_have_text(nexthead)
                assert read_value(other,'/subsequent') is True
                open_editor(other,'history');assert other.locator('#ed-tree').is_visible();close_editor(other);other.close()
                evidence.append({'transport':transport,'format':kind,'source':h,'head':new,'sourceBytes':len(before),'targetBytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()})
                assert not errors,errors;p.close();print('C1 NATIVE PASS',transport,kind,flush=True)
        # Approved 720-row autonomous cash from exact native delivery, unchanged fixture.
        cash=os.environ.get('HDBMS_CASH_DEMO')
        if cash:
            p=ctx.new_page();p.on('dialog',lambda d:d.accept());setup(p,Path(cash).resolve().as_uri())
            g=head(p);assert len(g)==64
            before=save(p,tmp/'cash-source.html');choose(p)
            assert p.locator('#compact-head').text_content().endswith(g)
            target=tmp/'compact-cash.html';new,raw=download(p,target,before,'html')
            assert extract(raw,'html')['records']==extract(before,'html')['records'] and extract(raw,'html')['head'] is None
            p.goto(target.as_uri()+'#head='+new);expect(p.locator('#current-root')).to_have_text(new)
            assert p.locator('#entry-area iframe').count()==0
            p.locator('#launch-entry').click();expect(p.frame_locator('#entry-area iframe').locator('#cash-count')).to_contain_text('720')
            p.close();print('C1 APPROVED CASH NATIVE PASS',flush=True)
        # Separate native fault/counter witness: actual native crypto and Blob, no replacement codec.
        p=ctx.new_page();decisions={'discard':True,'stop':True}
        def dialog(d):
            if 'Отбросить несохранённый' in d.message and not decisions['discard']:d.dismiss()
            elif 'Остановить приложение' in d.message and not decisions['stop']:d.dismiss()
            else:d.accept()
        p.on('dialog',dialog);downloads=[];p.on('download',lambda d:downloads.append(d))
        setup(p,(ROOT/'dist'/'html_dbms.html').as_uri())
        entry={'type':'application/javascript','source':"export async function main(db,mount){mount.textContent='ready';mount.dataset.compact=typeof db.prepareCompact;mount.onclick=async()=>{try{await db.patch([{op:'add',path:'/rpc',value:true}]);}catch(e){mount.textContent='cancelled'}}}"}
        create_database(p,json.dumps({'entry':entry,'a':1}));close_editor(p);g=head(p)
        fill_patch(p,'[{"op":"add","path":"/unsaved","value":42}]');p.locator('#ed-append').click()
        expect(p.locator('#ed-apply')).to_be_enabled();decisions['discard']=False
        p.locator('#compact').evaluate('e=>e.click()');expect(p.locator('#json-editor')).to_be_visible();assert p.locator('#compact-preview').count()==0
        decisions['discard']=True;p.locator('#compact').evaluate('e=>e.click()');expect(p.locator('#compact-preview')).to_be_visible();cancel(p)
        assert read_value(p)=={'entry':entry,'a':1}
        p.locator('#launch-entry').click();frame=p.frame_locator('#entry-area iframe');expect(frame.locator('#app')).to_have_text('ready');assert frame.locator('#app').get_attribute('data-compact')=='undefined'
        frame.locator('#app').click();expect(p.locator('#tx-preview')).to_be_visible()
        p.locator('#compact').evaluate('e=>e.click()');assert p.locator('#compact-preview').count()==0
        p.locator('#tx-cancel').click();expect(frame.locator('#app')).to_have_text('cancelled')
        decisions['stop']=False;p.locator('#compact').click();assert p.locator('#entry-area iframe').count()==1
        decisions['stop']=True;p.locator('#compact').click();expect(p.locator('#compact-preview')).to_be_visible()
        assert p.locator('#entry-area iframe').count()==0
        p.locator('#launch-entry').evaluate('e=>e.click()');assert p.locator('#entry-area iframe').count()==0;cancel(p)
        install_hooks(p)
        # cancellation during native await; retry must succeed
        p.evaluate('c58.hold=true');p.locator('#compact').click();p.locator('#compact-private').click();p.wait_for_function('c58.entered')
        held=p.evaluate('c58.crypto');help_roundtrip(p);assert p.evaluate('c58.crypto')==held
        cancel(p);p.evaluate('c58.release()');p.wait_for_function("document.getElementById('status').textContent.includes('STALE_TRANSACTION')")
        assert not downloads
        # superseding open while waiting for confirmation
        choose(p);p.locator('#open-head').click();expect(p.locator('#current-root')).to_have_text(g);assert p.locator('#compact-preview').count()==0
        # actual Blob size and URL failures
        p.evaluate('c58.wrong=true');p.locator('#compact').click();p.locator('#compact-private').click()
        p.wait_for_function("document.getElementById('status').textContent.includes('COMPACTION_MISMATCH')");p.evaluate('c58.wrong=false');assert not downloads
        choose(p);p.evaluate('c58.failURL=true');p.locator('#compact-confirm').click()
        p.wait_for_function("document.getElementById('status').textContent.includes('test URL fault')");p.evaluate('c58.failURL=false');assert not downloads
        choose(p);p.evaluate('c58.failClick=true');p.locator('#compact-confirm').click()
        p.wait_for_function("document.getElementById('status').textContent.includes('test click fault')");p.evaluate('c58.failClick=false');assert not downloads
        choose(p);p.locator('#compact-copy-id').click();p.evaluate("window.oldCopy=document.getElementById('compact-copy-id')");cancel(p)
        choose(p);p.evaluate('window.oldCopy.click()');expect(p.locator('#compact-confirm')).to_be_visible();cancel(p)
        # exact same Blob, zero additional cryptography or construction after confirm; revoke once
        choose(p);counts=p.evaluate('({crypto:c58.crypto,blob:c58.blobCount,urls:c58.urls,revokes:c58.revokes})')
        p.evaluate('c58.prepared=c58.last;c58.failNotice=true')
        with p.expect_download() as d:p.locator('#compact-confirm').click()
        d.value.save_as(tmp/'fault-success.html')
        p.locator('#open-head').click();p.locator('#head').evaluate('(e)=>{e.dispatchEvent(new Event("input",{bubbles:true}));}')
        p.wait_for_function('n=>c58.revokes===n+1',arg=counts['revokes'])
        # No replay of compact candidate after confirm; superseding open was invalidated before its replay.
        actual=p.evaluate('({crypto:c58.crypto,blob:c58.blobCount,urls:c58.urls,revokes:c58.revokes,same:c58.same})')
        assert actual=={**counts,'urls':counts['urls']+1,'revokes':counts['revokes']+1,'same':True},(counts,actual)
        assert len(downloads)==1
        select(p,g);assert read_value(p)=={'entry':entry,'a':1}
        p.close();print('C1 NATIVE FAULT/IDENTITY PASS',flush=True)
        # Separate one-seam mutation, never a production acceptance artifact.
        if os.environ.get('HDBMS_COMPACT_EVIDENCE'):
            source=(ROOT/'dist'/'html_dbms.html').read_text('utf8')
            seam='  url=URL.createObjectURL(blob);const a=makeElement(\'a\');'
            assert source.count(seam)==1
            mutant=tmp/'mutant-rebuild.html';mutant.write_text(source.replace(seam,"  url=URL.createObjectURL(new Blob([blob],{type:blob.type}));const a=makeElement('a');"),'utf8')
            p=ctx.new_page();p.on('dialog',lambda d:d.accept());setup(p,mutant.as_uri())
            p.locator('#new-db').click();p.wait_for_function("document.getElementById('current-root').textContent.length===64")
            install_hooks(p);choose(p);p.evaluate('c58.prepared=c58.last')
            b=p.evaluate('c58.blobCount')
            with p.expect_download() as d:p.locator('#compact-confirm').click()
            d.value.save_as(tmp/'mutant-output.html');p.wait_for_function('c58.revokes===1')
            assert p.evaluate('c58.blobCount')==b+1 and not p.evaluate('c58.same')
            p.close();print('C1 MUTANT KILLED rebuild-Blob',flush=True)
        sc2_results={'dispatch':sc2_native(ctx,tmp),'rpc':sc2_rpc(ctx,tmp)}
        export79_https(ctx,origin,tmp)
        assert not network,network
        out=os.environ.get('HDBMS_COMPACT_EVIDENCE')
        if out:
            dest=Path(out);dest.mkdir(parents=True,exist_ok=True)
            (dest/'native.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2),'utf8')
            (dest/'sc2-native.json').write_text(json.dumps(sc2_results,ensure_ascii=False,indent=2),'utf8')
            for row in evidence:
                exact=tmp/f"compact-{row['transport']}.{row['format']}"
                assert exact.stat().st_size==row['targetBytes'] and hashlib.sha256(exact.read_bytes()).hexdigest()==row['sha256']
            for pattern in ('compact-*.*','before-*.*','genesis-*.*','idempotent-*.*','republished-*.*','subsequent-*.*','whitespace-*.*','cash-source.html','fault-success.html','sc2-*.*'):
                for p in tmp.glob(pattern):(dest/p.name).write_bytes(p.read_bytes())
            (dest/'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n' for p in sorted(dest.iterdir()) if p.is_file()),'utf8')
    finally:ctx.close();browser.close();server.shutdown()
