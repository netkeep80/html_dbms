"""Independent native transport witness. Fixture counters are never product evidence."""
import json,os,subprocess,sys
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,Page
ROOT=Path(__file__).resolve().parent
MODE=os.environ.get('HDBMS_TRANSPORT_FIXTURE')
if MODE:
    if MODE in ('cdp','conflict'):
        # Drop only the high-level Page.console delivery, not the actual
        # emission. The independent Runtime.consoleAPICalled must recover it.
        original_on=Page.on
        def on(self,event,handler):
            if event!='console':return original_on(self,event,handler)
            def filtered(message):
                if message.text.startswith('HDBMS-COVERAGE/2 '):
                    packet=json.loads(message.text[len('HDBMS-COVERAGE/2 '):])
                    if packet['reason']=='terminal' and 'child0' in packet['data']:
                        if MODE=='cdp':return
                        # Deliberately corrupt a fixture duplicate; the raw
                        # observer must disagree and the gate must fail closed.
                        from types import SimpleNamespace
                        packet['data']['child0']['s']['1']+=1
                        message=SimpleNamespace(text='HDBMS-COVERAGE/2 '+json.dumps(packet))
                handler(message)
            return original_on(self,event,filtered)
        Page.on=on
    transport=(ROOT/'coverage-transport.js').read_text('utf8')
    with sync_playwright() as pw:
        opts={'executable_path':os.environ['O1_TEST_CHROMIUM']} if 'O1_TEST_CHROMIUM' in os.environ else {}
        browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],**opts)
        ctx=browser.new_context();page=ctx.new_page()
        page.evaluate("source=>{globalThis.__coverage__={host:{hash:'fixture',s:{'0':1},f:{},b:{}}};(0,eval)(source)}",transport)
        for i in range(8):
            with page.expect_event('frameattached') as added:
                page.evaluate('''([i,transport,mode])=>{const f=document.createElement('iframe');f.sandbox='allow-scripts';
                  f.srcdoc=`<script>globalThis.__coverage__={child${i}:{hash:'fixture',s:{'0':1,'1':0},f:{},b:{}}};
                  addEventListener('pagehide',e=>{if(e.isTrusted)__coverage__.child${i}.s[1]++});
                  if(${i}===0){const original=console.debug.bind(console);console.debug=s=>{const r=JSON.parse(s.slice('HDBMS-COVERAGE/2 '.length));if(${JSON.stringify(mode)}==='realm'||${JSON.stringify(mode)}==='terminal'&&r.reason==='terminal'||${JSON.stringify(mode)}==='sequence'&&r.seq===2)return;original(s)}};
                  ${transport}window.ready=true;</script>`;document.body.appendChild(f)}''',[i,transport,MODE])
            child=added.value;child.wait_for_function('window.ready===true',timeout=5000)
            if i==0:child.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))")
            if i==1:child.evaluate('__hdbmsCoverageControl.pause()')
            if i!=7:
                with page.expect_event('framedetached',predicate=lambda f:f==child):page.evaluate("document.querySelector('iframe').remove()")
                assert child.is_detached()
        page.evaluate('__coverage__.host.s[0]=2')
        page.close();ctx.close();browser.close()
else:
    for mode,error in [('normal',None),('cdp',None),('conflict','conflicting terminal duplicate'),('realm','unobserved iframe lifetime'),('terminal','unobserved terminal snapshot'),('sequence','coverage sequence')]:
        with TemporaryDirectory(prefix='hdbms-transport-') as tmp:
            env={**os.environ,'HDBMS_COVERAGE_BROWSER':tmp,'HDBMS_TRANSPORT_FIXTURE':mode}
            run=subprocess.run([sys.executable,str(ROOT/'coverage-browser.py'),str(Path(__file__).resolve())],env=env,text=True,capture_output=True,timeout=60)
            sample=Path(tmp)/'browser-coverage-transport.test.json'
            if error:
                assert run.returncode!=0 and error in run.stderr and not sample.exists(),(mode,run.stdout,run.stderr)
                print('COVERAGE TRANSPORT NEGATIVE PASS',mode,flush=True)
            else:
                assert run.returncode==0,(run.stdout,run.stderr)
                raw=json.loads(sample.read_text());assert raw['host']['s']=={'0':2}
                assert set(raw)=={'host',*[f'child{i}' for i in range(8)]}
                assert all(raw[f'child{i}']['s']=={'0':1,'1':1} for i in range(8))
                ledger=json.loads((Path(tmp)/'transport-coverage-transport.test.json').read_text())
                assert ledger['pages']==[{'id':1,'attached':8,'starts':8,'closed':True}]
                assert len(ledger['realms'])==9 and all(r['terminal'] for r in ledger['realms'].values())
                if mode=='cdp':assert any(r['terminal_via']=='cdp' for r in ledger['realms'].values()),ledger
                assert 'Task exception was never retrieved' not in run.stderr and 'TargetClosedError' not in run.stderr,run.stderr
                print(run.stdout.strip());print('COVERAGE TRANSPORT TERMINAL COUNTERS PASS',flush=True)
