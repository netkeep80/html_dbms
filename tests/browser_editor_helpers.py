"""Native editor user actions shared by regression witnesses. No test-only runtime API.
Read a committed historical IDH through the actual verified container; if an
entry is active use a separate saved/reopened container so reading cannot revoke
the genuine RPC session under test.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
from playwright.sync_api import expect

def select_value(page,selector,value):
    # Playwright input_value/select_option assume HTML tagName casing; XHTML
    # controls are genuine HTML elements with lower-case names in XML.
    page.locator(selector).evaluate('(e,v)=>{e.value=v;e.dispatchEvent(new Event("change",{bubbles:true}));}',value)
    assert page.locator(selector).evaluate('e=>e.value')==value

def open_editor(page,mode='data'):
    panel=page.locator('#json-editor')
    if not panel.is_visible():
        page.locator('#debug-toggle' if mode=='debug' else '#editor-toggle').click()
    expect(panel).to_be_visible()
    if page.locator('#ed-mode').evaluate('e=>e.value')!=mode:select_value(page,'#ed-mode',mode)
    if mode!='data' or page.locator('#current-root').text_content()!='Не открыта':
        expect(page.locator('#ed-tree h3')).to_be_visible()
    else:
        expect(page.locator('#ed-genesis')).to_be_visible()

def close_editor(page):
    panel=page.locator('#json-editor')
    if panel.is_visible():
        page.wait_for_function("!document.getElementById('json-editor').inert")
        page.locator('#ed-close').click()
        expect(panel).to_be_hidden()

def create_database(page,raw):
    open_editor(page)
    page.locator('#patch-text').fill(raw)
    page.locator('#ed-genesis').click()
    page.wait_for_function("document.getElementById('current-root').textContent.length===64")

def draft(page):
    open_editor(page)
    if page.locator('#ed-edit').is_enabled():page.locator('#ed-edit').click()
    expect(page.locator('#ed-actions')).to_be_visible()

def fill_patch(page,raw):
    draft(page);page.locator('#patch-text').fill(raw)

def submit_patch(page):
    page.locator('#ed-append').click()
    page.wait_for_function("""()=>document.getElementById('patch-text').value==='' ||
        !!document.getElementById('ed-message').textContent""")
    if page.locator('#patch-text').evaluate('e=>e.value')!='':return
    expect(page.locator('#ed-apply')).to_be_enabled()
    page.locator('#ed-apply').click()

def import_draft(page):
    draft(page)
def apply_import(page):
    expect(page.locator('#ed-apply')).to_be_enabled()
    page.locator('#ed-apply').click()

def exact_value(page):
    expect(page.locator('#ed-exact')).to_be_visible();page.locator('#ed-exact').click()
    chunks=[page.locator('#value').text_content()]
    nxt=page.locator('#ed-text-next')
    while nxt.is_enabled():
        nxt.click();chunks.append(page.locator('#value').text_content())
    return json.loads(''.join(chunks))

def read_value(page,pointer=''):
    if page.locator('#entry-area iframe').count():
        # Preserve the active sandbox under test. Reopen the committed physical
        # state on a second page; this additionally verifies authenticated replay.
        h=page.locator('#current-root').text_content()
        fmt='xml' if 'xml' in page.evaluate('document.contentType') else 'html'
        with TemporaryDirectory(prefix='hdbms-editor-read-') as tmp:
            with page.expect_download() as d:page.locator('#save').click()
            path=Path(tmp)/('witness.'+fmt);d.value.save_as(path)
            other=page.context.new_page();other.on('dialog',lambda d:d.accept())
            try:
                other.goto(path.as_uri()+'#head='+h)
                expect(other.locator('#current-root')).to_have_text(h)
                return read_value(other,pointer)
            finally:other.close()
    open_editor(page)
    if page.locator('#ed-discard').is_enabled():
        page.locator('#ed-discard').click();expect(page.locator('#ed-edit')).to_be_enabled()
    page.locator('#ed-pointer').fill(pointer);page.locator('#ed-read').click()
    result=exact_value(page);close_editor(page);return result

def debug_value(page,close=True):
    open_editor(page,'debug');value=exact_value(page)
    if close:close_editor(page)
    return value

def set_head_during_preview(page,h):
    page.locator('#head').evaluate('(e,h)=>{e.value=h;e.dispatchEvent(new Event("input",{bubbles:true}));}',h)

def save_current(page):
    page.locator('#ed-save' if page.locator('#json-editor').is_visible() else '#save').click()


def help_roundtrip(page, trigger='#help-toggle'):
    panel=page.locator('#help-panel');expect(panel).to_be_hidden()
    snapshot="""()=>{const $=id=>document.getElementById(id);return {
      head:$('head').value,root:$('current-root').textContent,store:$('store-summary').textContent,
      report:$('validation-report').textContent,status:$('status').textContent,hash:location.hash,
      edHidden:$('json-editor').hidden,edInert:$('json-editor').inert,
      mainInert:document.querySelector('main').inert,headerInert:document.querySelector('header').inert,
      location:$('ed-location').textContent,message:$('ed-message').textContent,patch:$('patch-text').value,
      pointer:$('ed-pointer').value,mode:$('ed-mode').value,
      preview:$('tx-preview')?.textContent??null,compact:$('compact-preview')?.textContent??null};}"""
    before=page.evaluate(snapshot)
    handles=page.evaluate_handle("()=>['help-text','json-editor','tx-preview','compact-preview','ed-properties','value'].map(id=>document.getElementById(id)).concat(document.querySelector('#entry-area iframe'))")
    try:
        page.locator(trigger).click();expect(panel).to_be_visible()
        assert page.evaluate("document.activeElement.id")=='help-close'
        assert page.locator('#help-text').evaluate('e=>e.childNodes.length===1&&e.firstChild.nodeType===3')
        assert page.evaluate(snapshot)==before
        page.locator('#help-close').click();expect(panel).to_be_hidden()
        assert page.evaluate('document.activeElement.id')==trigger[1:]
        assert page.evaluate(snapshot)==before
        assert page.evaluate("old=>['help-text','json-editor','tx-preview','compact-preview','ed-properties','value'].map(id=>document.getElementById(id)).concat(document.querySelector('#entry-area iframe')).every((n,i)=>n===old[i])",handles)
    finally:handles.dispose()
