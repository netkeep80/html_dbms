"""Synthetic O2 evidence and negative trust-boundary witnesses; no product hits."""
import copy,io,json,os,zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from importlib.util import spec_from_file_location,module_from_spec
from unittest.mock import patch

loader=spec_from_file_location('reuse',Path(__file__).with_name('coverage-base.py'));m=module_from_spec(loader);loader.loader.exec_module(m)
BASE='1'*40;HEAD='2'*40;TREE='3'*40;REPO='example/fixture'
TEST='browser_preview49'
SCRIPT=b"        # Actual iframe navigation while preview is waiting, not merely during prepare.\n        assert value(page,'#value')['rpc']==1234 and 'forged' not in value(page,'#value')\n"
BUILDER=b'def f():\n    return 1\n'
def source(ref,name):
    assert ref==BASE
    return BUILDER if name=='build.py' else SCRIPT if name==f'tests/{TEST}.py' else b'fixture\n'
def reject(name,action):
    try:action()
    except (ValueError,KeyError,zipfile.BadZipFile,AssertionError):print('O2 NEGATIVE PASS',name,flush=True)
    else:raise AssertionError(name)
def zip_bytes(files):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
        for p,data in files.items():z.writestr(p,data)
    return buf.getvalue()

with TemporaryDirectory(prefix='o2-fixture-') as td,patch.object(m,'source',source),patch.object(m,'BROWSERS',(TEST,)),patch.object(m,'tree',lambda ref:TREE),patch.dict(os.environ,{'GITHUB_REPOSITORY':REPO,'GITHUB_RUN_ID':'1','GITHUB_RUN_ATTEMPT':'1'},clear=False):
    root=Path(td);cold=root/'cold';cold.mkdir();base=cold/'base';base.mkdir()
    manifest={'schema':'hdbms-base-input/1','base':BASE,'tree':TREE,'producers':{'driver':'a'},'env':{'ImageVersion':'fixture'},'versions':{'node':'24'}}
    m.write(cold/'base-input.json',manifest)
    cov={'hash':'a'*40,'s':{'0':0},'f':{'0':0},'b':{'0':[0,0]},'statementMap':{'0':{}},'fnMap':{'0':{}},'branchMap':{'0':{'locations':[{},{}]}}}
    maps={n:{'sha256':m.sha(source(BASE,n)),'lines':2,'coverage':{**cov,'path':n}} for n in m.MODULES}
    m.write(base/'meta.json',{'ref':BASE,'files':maps})
    sample={n:{'hash':'a'*40,'s':{'0':1},'f':{'0':1},'b':{'0':[1,0]}} for n in maps}
    m.write(base/'node-1.json',sample);m.write(base/f'browser-{TEST}.json',sample)
    loader=spec_from_file_location('pull',Path(__file__).with_name('coverage-browser.py'));pull=module_from_spec(loader);loader.loader.exec_module(pull)
    p=pull.Pull({});adapted=pull.adapt(TEST,SCRIPT.decode(),p)
    receipts=[{'label':k,'ordinal':i,'modules':['src/sandbox.js']} for k,n in p.expected.items() for i in range(1,n+1)]
    m.write(base/f'checkpoints-{TEST}.json',{'ref':BASE,'testSha256':m.sha(SCRIPT),'adaptedSha256':m.sha(adapted.encode()),'expected':p.expected,'seen':p.expected,'receipts':receipts,'reads':len(receipts)})
    vector=dict.fromkeys(('exports','stringifies','envelopeSizes','allStringifies','xmlSerializations','blobs','dispatch','urls','revokes'),0)
    for kind in ('html','xml'):m.write(base/f'sc2-a04-{kind}.json',{'beforeConfirm':vector,'afterConfirm':{**vector,'dispatch':1,'urls':1,'revokes':1},'pullNoninterference':True})
    lines=[{'start':i,'end':i,'hit':True,'label':'line'} for i in (1,2)]
    m.write(base/'builder-map.json',{'ref':BASE,'sha256':m.sha(BUILDER),'sourceLines':2,'calls':[[1,'f']],'elements':{'lines':lines,'statements':lines,'branches':[],'functions':[{'start':1,'end':2,'label':'f','hit':True}]}})
    m.write(base/'builder-coverage.json',{'meta':{'branch_coverage':True},'files':{'fixture/build.py':{'executed_lines':[1,2],'missing_lines':[],'executed_branches':[],'missing_branches':[]}}})
    m.seal(cold,BASE,HEAD)
    files={p.relative_to(cold).as_posix():p.read_bytes() for p in cold.rglob('*') if p.is_file()};raw=zip_bytes(files)
    pin={'schema':'hdbms-base-pin/1','repository':REPO,'run':1,'attempt':1,'job':2,'artifact':3,'head':HEAD,'tree':TREE,'fingerprint':m.sha(m.canonical(manifest)),'archiveSha256':m.sha(raw),'manifestSha256':m.sha(files['base/base-output.json'])}
    m.check_pin(pin);dest=root/'warm';m.restore(raw,pin,manifest,dest)
    assert m.inventory(dest)==m.inventory(base);print('O2 COLD/WARM FIXTURE EXACT PASS',flush=True)
    def mutated(name,change,reseal=True):
        trial=dict(files);change(trial)
        q=dict(pin)
        if reseal:
            out=json.loads(trial['base/base-output.json']);out['files']={k[5:]:m.sha(v) for k,v in trial.items() if k.startswith('base/') and k!='base/base-output.json'}
            trial['base/base-output.json']=m.canonical(out);q['manifestSha256']=m.sha(trial['base/base-output.json'])
        data=zip_bytes(trial);q['archiveSha256']=m.sha(data)
        d=root/('bad-'+name);reject(name,lambda:m.restore(data,q,manifest,d));assert not d.exists()
    def alter(f,key,fn):
        def change(d):v=json.loads(d[f]);fn(v[key]);d[f]=m.canonical(v)
        return change
    reject('archive-digest',lambda:m.restore(raw+b'x',pin,manifest,root/'bad-digest'))
    reject('manifest-digest',lambda:m.restore(raw,{**pin,'manifestSha256':'b'*64},manifest,root/'bad-manifest'))
    for field in ('base','tree','producers','env','versions'):
        reject('fingerprint-'+field,lambda field=field:m.restore(raw,pin,{**manifest,field:'changed'},root/('bad-'+field)))
    mutated('missing-fingerprint',lambda d:d.pop('base-input.json'))
    mutated('wrong-map-id',alter('base/meta.json','files',lambda x:x[m.MODULES[0]]['coverage']['statementMap'].update({'99':{}})))
    mutated('missing-module',alter('base/meta.json','files',lambda x:x.pop(m.MODULES[0])))
    mutated('missing-sample',lambda d:d.pop(f'base/browser-{TEST}.json'))
    mutated('missing-node',lambda d:d.pop('base/node-1.json'))
    mutated('missing-builder',lambda d:d.pop('base/builder-coverage.json'))
    mutated('missing-checkpoint',alter(f'base/checkpoints-{TEST}.json','seen',lambda x:x.clear()))
    mutated('wrong-hash',alter('base/node-1.json',m.MODULES[0],lambda x:x.update(hash='b'*40)))
    mutated('wrong-arm',alter('base/node-1.json',m.MODULES[0],lambda x:x['b']['0'].pop()))
    mutated('extra-file',lambda d:d.update({'base/extra.json':b'{}'}))
    mutated('unsealed-deletion',lambda d:d.pop('base/node-1.json'),False)
    mutated('file-digest',lambda d:d.update({'base/node-1.json':b'{}'}),False)
    mutated('path-traversal',lambda d:d.update({'base/../x.json':b'{}'}),False)
    run={'id':1,'run_attempt':1,'head_sha':HEAD,'conclusion':'success','status':'completed','path':'.github/workflows/quality.yml','repository':{'full_name':REPO}}
    job={'id':2,'run_id':1,'run_attempt':1,'head_sha':HEAD,'conclusion':'success','status':'completed','name':'structural-coverage'}
    art={'id':3,'name':'structural-coverage','expired':False,'digest':'sha256:'+pin['archiveSha256'],'workflow_run':{'id':1,'head_sha':HEAD},'size_in_bytes':len(raw)}
    with patch.object(m,'api',side_effect=[run,job,art,raw]):assert m.download(pin,'fixture-token')==raw
    for name,i,key,value in [('failed-run',0,'conclusion','failure'),('wrong-attempt',0,'run_attempt',2),('wrong-job',1,'name','native'),('failed-job',1,'conclusion','failure'),('expired-artifact',2,'expired',True),('wrong-artifact',2,'digest','sha256:'+'b'*64)]:
        responses=copy.deepcopy([run,job,art]);responses[i][key]=value
        with patch.object(m,'api',side_effect=responses):reject(name,lambda:m.download(pin,'fixture-token'))
    # Cold/mismatch never fetch an artifact. Warm uses the approved exact bytes.
    for mode,value in [('cold',''),('mismatch',json.dumps({**pin,'fingerprint':'b'*64})),('warm',json.dumps(pin))]:
        out=root/('prepare-'+mode);out.mkdir()
        with patch.dict(os.environ,{'HDBMS_BASE_PIN':value,'GH_TOKEN':'fixture-token'}),patch.object(m,'fingerprint',return_value=manifest),patch.object(m,'download',return_value=raw) as download:
            m.prepare(out,BASE,HEAD);assert download.call_count==(mode=='warm')
            assert (out/'base').exists()==(mode=='warm')
            assert m.read(out/'base-reuse.json')['mode']==('warm' if mode=='warm' else 'cold')
    print('O2 PIN / COLD MISS / WARM FIXTURE PASS',flush=True)
