"""Native Chromium HTML/XML compression experiment, unchanged /4 containers."""
from pathlib import Path
import json,subprocess
from playwright.sync_api import sync_playwright
from browser_network import block_service_workers
ROOT=Path(__file__).resolve().parents[1]
TESTS=ROOT/'tests'
source=(TESTS/'protocol5-stream.cjs').read_text('utf8').split('module.exports=')[0]
oracle=json.loads(subprocess.check_output(['python3',str(TESTS/'protocol5-oracle.py')],text=True))
golden=json.loads((TESTS/'protocol5-golden.json').read_text('utf8'))
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context()
    network=[]
    block_service_workers(ctx,network)
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    ctx.route('http**/*',lambda r:r.abort())
    for kind in ('html','xml'):
        page=ctx.new_page()
        page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri(),wait_until='domcontentloaded')
        assert page.evaluate('isSecureContext && !!crypto.subtle')
        assert page.evaluate('HTML_DBMS.VERSION')=='HTML_DBMS/4'
        result=page.evaluate('async args=>{'+source+'\nreturn probe(args.corpus,args.golden);}',{'corpus':oracle['corpus'],'golden':golden})
        assert result['strict'],result['outcomes']
        subprocess.run(['python3',str(TESTS/'protocol5-oracle.py'),'verify'],input=json.dumps(result['native']),text=True,check=True)
        print('P0 NATIVE BROWSER',kind,browser.version,json.dumps({'strict':result['strict'],'golden':result['golden'],'outcomes':result['outcomes'],'native':[{k:v for k,v in x.items() if k not in ('B','C')} for x in result['native']],'bomb':result['bomb'],'encodeBelow':result['encodeBelow']}))
        page.close()
    assert not network,network
    ctx.close();browser.close()
