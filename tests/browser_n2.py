"""N2 isolated codec vectors in actual shipped /4 HTML/XML contexts, no activation."""
from pathlib import Path
import json,subprocess
from playwright.sync_api import sync_playwright
from browser_network import block_service_workers
ROOT=Path(__file__).resolve().parents[1];TESTS=ROOT/'tests'
source=(TESTS/'n2-codec.cjs').read_text('utf8').split('module.exports=')[0]
data=json.loads(subprocess.check_output(['python3',str(TESTS/'n2-oracle.py')],text=True))
golden=json.loads((TESTS/'n2-golden.json').read_text('utf8'))
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context();network=[]
    block_service_workers(ctx,network)
    ctx.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    ctx.route('http**/*',lambda r:r.abort())
    for kind in ('html','xml'):
        page=ctx.new_page();page.goto((ROOT/'dist'/f'html_dbms.{kind}').as_uri(),wait_until='domcontentloaded')
        assert page.evaluate('isSecureContext && !!crypto.subtle && HTML_DBMS.VERSION==="HTML_DBMS/4"')
        result=page.evaluate('async args=>{'+source+"""
          const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
          const bytes=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
          const sha=async a=>new Uint8Array(await crypto.subtle.digest('SHA-256',a));
          const b64=b=>btoa(Array.from(b,x=>String.fromCharCode(x)).join('')).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
          const eq=(a,b)=>{if(a!==b)throw Error('vector mismatch');};
          for(const v of args.cases){const B=bytes(v.B),D=bytes(v.D),A=delta(D,B),next=applyDelta(D,A),C=encode(B,next);eq(hex(A),v.delta);eq(hex(next),v.nextD);eq(hex(C),v.C);eq(hex(decode(C,next)),v.B);}
          let previous=null;
          for(const v of args.golden){const M=message(previous,'2026-01-01T00:00:00.000Z',bytes(v.delta),bytes(v.C));eq(hex(M),v.M);const H=await sha(M),id=(await sha(previous||H)).slice(0,16);eq(hex(H),v.hash);eq(hex(id),v.id);
            const key=await crypto.subtle.importKey('raw',H,'AES-GCM',false,['encrypt']);const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:id.slice(0,12),tagLength:128},key,M));eq(b64(ct),v.ciphertext);previous=cat(id,H);
          }
          let rejected=0;for(const c of [Uint8Array.of(0,0,0,4,129,0,0),Uint8Array.of(0,0,0,4,129,0,1),Uint8Array.of(0,0,0,0,1)]){try{decode(c);}catch{rejected++;}}eq(rejected,3);
          return {cases:args.cases.length,golden:args.golden.length,rejected};
        }""",{'cases':data['cases'],'golden':golden})
        print('N2 NATIVE CODEC',kind,browser.version,json.dumps(result));page.close()
    assert not network,network
    ctx.close();browser.close()
