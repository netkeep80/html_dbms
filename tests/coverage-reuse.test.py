"""Independent local acceptance and negative controls for exact BASE evidence."""
import importlib.util
import io
import json
import os
import subprocess
import tempfile
import zipfile
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('reuse', Path(__file__).with_name('coverage-reuse.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def put(p, x):
    p.write_text(json.dumps(x))


def archive(p, changes=None):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        files = {'head/'+f.name: f.read_bytes() for f in p.iterdir()}
        for k, v in (changes or {}).items():
            if v is None:
                del files[k]
            else:
                files[k] = v
        for k, v in files.items():
            z.writestr(k, v)
    return b.getvalue()


def reject(fn):
    try:
        fn()
    except (ValueError, KeyError, FileNotFoundError, zipfile.BadZipFile):
        return
    raise AssertionError('unexpected reuse')


with tempfile.TemporaryDirectory() as tmp:
    old = os.getcwd()
    os.chdir(tmp)
    try:
        def git(*args):
            return subprocess.check_output(['git', *args], stderr=subprocess.DEVNULL)
        git('init','-q')
        git('config','user.email','ci@example.invalid')
        git('config','user.name','CI test')
        Path('build.py').write_text('pass\n')
        Path('core.js').write_text('let x=1;\n')
        Path('tests').mkdir(); Path('tests/browser_example.py').write_text('pass\n')
        git('add','.'); git('commit','-qm','base')
        ref = git('rev-parse','HEAD').decode().strip()
        env = {'test':'exact toolchain'}
        key = m.identity(ref,env)
        p = Path('source'); p.mkdir()
        cov = {'hash':'exact-hash','s':{'0':0},'f':{'0':0},'b':{'0':[0,0]}}
        put(p/'meta.json',{'ref':ref,'files':{'core.js':{'sha256':m.file_hash('core.js'),'coverage':cov}}})
        put(p/'builder-map.json',{'ref':ref,'sha256':m.file_hash('build.py'),'elements':{k:[{'hit':True}] for k in ('statements','lines','functions','branches')}})
        put(p/'builder-coverage.json',{'meta':{'branch_coverage':True},'files':{'build.py':{}}})
        put(p/'node-1.json',{'core.js':{**cov,'s':{'0':1},'b':{'0':[1,1]}}})
        put(p/'browser-browser_example.json',{'core.js':cov})
        put(p/'checkpoints-browser_example.json',{'ref':ref,'testSha256':m.file_hash('tests/browser_example.py'),'expected':{'a':1},'seen':{'a':1},'receipts':[{'label':'a'}]})
        m.seal(p,key,42,1)
        raw = archive(p)
        def load(raw=raw, key=key, run=42, attempt=1, digest=None):
            with tempfile.TemporaryDirectory(dir=tmp) as d:
                m.unpack(raw,digest or 'sha256:'+m.digest(raw),key,run,attempt,Path(d))
                assert m.inventory(Path(d)) == m.inventory(p)
        load()
        reject(lambda:load(digest='sha256:'+'0'*64))
        reject(lambda:load(key={**key,'environment':{'test':'different'}}))
        reject(lambda:load(key={**key,'ref':'0'*40}))
        reject(lambda:load(run=43))
        reject(lambda:load(attempt=2))
        reject(lambda:load(raw=archive(p,{'head/node-1.json':None})))
        reject(lambda:load(raw=archive(p,{'head/node-1.json':b'{}'})))
        reject(lambda:load(raw=archive(p,{'head/../../outside.json':b'{}'})))
        # Even with a freshly recomputed file digest, invalid counters are refused.
        original=(p/'node-1.json').read_bytes()
        put(p/'node-1.json',{'core.js':{**cov,'s':{'0':-1}}})
        reject(lambda:m.seal(p,key,42,1))
        (p/'node-1.json').write_bytes(original)
        receipt=(p/'checkpoints-browser_example.json').read_bytes()
        (p/'checkpoints-browser_example.json').unlink()
        reject(lambda:m.seal(p,key,42,1))
        (p/'checkpoints-browser_example.json').write_bytes(receipt)
        # Correct metadata from a PR or fork is never trusted.
        run={'event':'push','head_branch':'main','head_sha':ref,'status':'completed','conclusion':'success','head_repository':{'full_name':'owner/repo'},'path':'.github/workflows/quality.yml'}
        assert m.trusted_run(run,'owner/repo',ref)
        for delta in ({'event':'pull_request'},{'head_repository':{'full_name':'other/repo'}},{'conclusion':'failure'},{'head_sha':'0'*40},{'path':'.github/workflows/other.yml'}):
            assert not m.trusted_run(run|delta,'owner/repo',ref)
        # Restore from a successful same-repository push and exact attempt.
        run.update(id=42,run_attempt=1)
        artifact={'id':19,'name':'structural-coverage','expired':False,'digest':'sha256:'+m.digest(raw),'size_in_bytes':len(raw)}
        def api(path):
            if '/workflows/' in path:return json.dumps({'workflow_runs':[run]}).encode()
            if '/attempts/' in path:return b'{"jobs":[{"name":"structural-coverage","conclusion":"success"}]}'
            if path.endswith('/zip'):return raw
            if '/artifacts?' in path:return json.dumps({'artifacts':[artifact]}).encode()
            raise AssertionError(path)
        with patch.dict(os.environ,{'GITHUB_REPOSITORY':'owner/repo'}),patch.object(m,'api',side_effect=api):
            with tempfile.TemporaryDirectory(dir=tmp) as d:
                assert m.restore(key,Path(d)); assert m.inventory(Path(d))==m.inventory(p)
            artifact['digest']='sha256:'+'0'*64
            with tempfile.TemporaryDirectory(dir=tmp) as d:
                assert not m.restore(key,Path(d)) and not list(Path(d).iterdir())
        # Test-only changes alter the measured commit/tree key, independently of source code.
        Path('tests/browser_example.py').write_text('print(1)\n');git('commit','-qam','test delta')
        assert m.identity(git('rev-parse','HEAD').decode().strip(),env) != key
        # No successful source, no hit. Never claim restored evidence on API failure.
        with patch.dict(os.environ,{'GITHUB_REPOSITORY':'owner/repo'}),patch.object(m,'api',return_value=b'{"workflow_runs":[]}'):
            with tempfile.TemporaryDirectory(dir=tmp) as d:
                assert not m.restore(key,Path(d)) and not list(Path(d).iterdir())
    finally:
        os.chdir(old)
print('COVERAGE BASE REUSE SELFTEST PASS: exact payload, changed input, provenance, corrupt/missing evidence, invalid counters and cold miss')
