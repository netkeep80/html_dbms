"""Live HTTPS acceptance only after separately approved deployment."""
import sys,json,hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright
url=sys.argv[1];expected=Path(sys.argv[2]).read_bytes()
with sync_playwright() as pw:
    b=pw.chromium.launch(headless=True,args=['--no-sandbox'])
    c=b.new_context(accept_downloads=True);requests=[]
    c.on('request',lambda r:requests.append(r.url))
    p=c.new_page();p.on('dialog',lambda d:d.accept())
    response=p.goto(url);assert response.ok and response.body()==expected
    p.wait_for_function("document.getElementById('head').value.length===64")
    assert p.evaluate('isSecureContext && !!crypto.subtle && HTML_DBMS.VERSION==="HTML_DBMS/5"')
    assert p.locator('iframe').count()==0;p.locator('#launch-entry').click()
    p.wait_for_function("document.querySelector('#entry-area iframe')!==null")
    f=p.locator('#entry-area iframe').element_handle().content_frame()
    f.wait_for_function("document.getElementById('app').textContent.length>100")
    p.locator('#validation-toggle').click();p.locator('#verify').click();p.wait_for_function("document.getElementById('validation-report').textContent.includes('complete')")
    assert not [u for u in requests if u.startswith(('http:','https:')) and u!=url and not u.endswith('/favicon.ico')],requests
    print('N3 LIVE HTTPS PASS',hashlib.sha256(expected).hexdigest());b.close()
