#!/usr/bin/env python3
"""Conservative reuse of raw BASE evidence from successful current-repo main CI."""
import hashlib
import io
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import sysconfig
import zipfile
from pathlib import Path

SCHEMA = 'hdbms-coverage-reuse/1'
MANIFEST = 'reuse.json'
LIMIT = 64 * 1024 * 1024
HARNESS = ('.github/workflows/quality.yml', 'tools/ci-browser.sh',
           'package.json', 'package-lock.json', 'tests/coverage-structural.sh',
           'tests/coverage-structural.cjs', 'tests/coverage-browser.py',
           'tests/coverage-builder.py', 'tests/coverage-builder.test.py',
           'tests/coverage-browser.test.py', 'tests/coverage-gate.test.cjs',
           'tests/coverage-reuse.py', 'tests/coverage-reuse.test.py')
ENV = ('ImageOS', 'ImageVersion', 'RUNNER_OS', 'RUNNER_ARCH', 'LANG',
       'LC_ALL', 'LC_CTYPE', 'TZ', 'PATH', 'CI', 'NODE_OPTIONS',
       'NODE_PATH', 'PYTHONPATH', 'PYTHONHASHSEED', 'PYTHONOPTIMIZE',
       'PLAYWRIGHT_BROWSERS_PATH', 'LD_LIBRARY_PATH', 'LD_PRELOAD',
       'SSL_CERT_FILE', 'SSL_CERT_DIR', 'OPENSSL_CONF', 'PYTHONUTF8', 'PYTHONIOENCODING',
       'PYTHONNOUSERSITE', 'PYTHONWARNINGS', 'NODE_EXTRA_CA_CERTS')


def need(ok, message):
    if not ok:
        raise ValueError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def file_hash(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def command(*args):
    return subprocess.check_output(args, timeout=90)


def tree_hash(root):
    root = Path(root)
    need(root.is_dir(), 'dependency tree missing')
    h = hashlib.sha256()
    count = 0
    for p in sorted(root.rglob('*')):
        name = p.relative_to(root).as_posix()
        if '__pycache__' in p.parts or p.suffix == '.pyc':
            continue
        if p.is_symlink():
            value = 'link:' + os.readlink(p)
        elif p.is_file():
            value = 'file:' + file_hash(p)
        elif p.is_dir():
            continue
        else:
            raise ValueError('unsupported dependency file')
        h.update(json.dumps([name, value], ensure_ascii=True).encode() + b'\n')
        count += 1
    need(count > 0, 'empty dependency tree')
    return h.hexdigest()


def environment():
    need(all(os.environ.get(k) for k in ENV[:4]), 'unknown runner image')
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = Path(pw.chromium.executable_path)
        need(browser.is_file(), 'Chromium missing')
    cache = Path(os.environ.get('PLAYWRIGHT_BROWSERS_PATH') or Path.home()/'.cache/ms-playwright')
    # The cache contains bookkeeping with checkout-specific paths; hash the actual
    # installed browser distributions, not the mutable .links directory.
    browsers = {p.name: tree_hash(p) for p in sorted(cache.iterdir())
                if p.is_dir() and not p.name.startswith('.')}
    need(any(k.startswith('chromium-') for k in browsers) and
         any(k.startswith('chromium_headless_shell-') for k in browsers), 'incomplete Chromium install')
    python = shutil.which('python3')
    node = shutil.which('node')
    need(python and node, 'missing executables')
    return {'harness': {p: file_hash(p) for p in HARNESS},
            'env': {k: os.environ.get(k) for k in ENV},
            'extra': {k: digest(v.encode()) for k,v in sorted(os.environ.items()) if k.startswith('HDBMS_')},
            'osPackages': digest(command('dpkg-query', '-W', '-f=${Package}=${Version}\n')),
            'osRelease': file_hash('/etc/os-release'),
            'platform': platform.uname()._asdict() | {'node': ''},
            'cpuCount': os.cpu_count(),
            'systemPython': [file_hash(python), command(python, '-VV').decode().strip()],
            'python': [file_hash(sys.executable), sys.version, tree_hash(sysconfig.get_path('purelib'))],
            'node': [file_hash(node), json.loads(command(node, '-p', 'JSON.stringify(process.versions)'))],
            'npmTree': tree_hash('node_modules'), 'browsers': browsers}


def identity(ref, env):
    need(re.fullmatch(r'[0-9a-f]{40}', ref), 'non-exact ref')
    return {'ref': ref, 'tree': command('git', 'rev-parse', ref+'^{tree}').decode().strip(), 'environment': env}


def inventory(directory):
    result = {}
    for p in sorted(directory.iterdir()):
        if p.name == MANIFEST:
            continue
        need(p.is_file() and not p.is_symlink() and p.suffix == '.json', 'unexpected evidence entry')
        result[p.name] = {'bytes': p.stat().st_size, 'sha256': file_hash(p)}
    return result


def check_payload(directory, ref):
    meta = json.loads((directory/'meta.json').read_text())
    builder = json.loads((directory/'builder-map.json').read_text())
    need(meta['ref'] == ref and builder['ref'] == ref, 'wrong evidence ref')
    need(builder['sha256'] == digest(command('git', 'show', ref+':build.py')), 'builder source mismatch')
    need(meta['files'], 'missing source maps')
    for p, m in meta['files'].items():
        need(m['sha256'] == digest(command('git', 'show', ref+':'+p)), 'source mismatch '+p)
    raw = json.loads((directory/'builder-coverage.json').read_text())
    need(raw['meta']['branch_coverage'] and len(raw['files']) == 1, 'invalid raw builder data')
    need(set(builder['elements']) == {'statements','lines','functions','branches'} and
         all(builder['elements'].values()), 'incomplete builder map')
    observed = set()
    for p in directory.iterdir():
        if not re.fullmatch(r'(node-|browser-).+\.json', p.name):
            continue
        sample = json.loads(p.read_text())
        for name, data in sample.items():
            target = meta['files'][name]['coverage']
            need(data['hash'] == target['hash'], 'wrong instrumentation hash')
            for k in ('s','f','b'):
                need(data[k].keys() == target[k].keys(), 'incomplete counter IDs')
                for key, value in data[k].items():
                    if k == 'b':
                        need(isinstance(value,list) and len(value) == len(target[k][key]), 'wrong branch count')
                        values = value
                    else:
                        values = [value]
                    need(all(type(v) is int and v >= 0 for v in values), 'invalid counter')
            observed.add(name)
    need(observed == set(meta['files']), 'unobserved source')
    need(list(directory.glob('node-*.json')) and list(directory.glob('browser-*.json')), 'missing measurement modality')
    # Checkpoint receipts are retained; the original strict report gate still
    # independently checks source identities, changed elements and regressions.
    for p in directory.glob('browser-*.json'):
        test = p.name[len('browser-'):-len('.json')]
        receipt = json.loads((directory/('checkpoints-'+test+'.json')).read_text())
        need(receipt['ref'] == ref and receipt['expected'] == receipt['seen'], 'native receipt mismatch')
        need(receipt['testSha256'] == digest(command('git', 'show', ref+':tests/'+test+'.py')), 'native source mismatch')
        need(len(receipt['receipts']) == sum(receipt['expected'].values()), 'incomplete native receipts')


def seal(directory, key, run, attempt):
    check_payload(directory, key['ref'])
    payload = {'schema': SCHEMA, 'key': key, 'run': run, 'attempt': attempt,
               'files': inventory(directory)}
    (directory/MANIFEST).write_text(json.dumps(payload, sort_keys=True, indent=2)+'\n')


def api(path):
    return command('gh', 'api', path)


def trusted_run(run, repo, ref):
    return (run.get('event') == 'push' and run.get('head_branch') == 'main' and
            run.get('head_sha') == ref and run.get('status') == 'completed' and
            run.get('conclusion') == 'success' and
            run.get('head_repository',{}).get('full_name') == repo and
            run.get('path') == '.github/workflows/quality.yml')


def unpack(raw, digest_string, key, run, attempt, destination):
    need(len(raw) <= LIMIT and digest_string == 'sha256:'+digest(raw), 'archive digest mismatch')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist()
        need(len(names) == len(set(names)) and sum(i.file_size for i in z.infolist()) <= LIMIT, 'invalid archive bounds')
        m = json.loads(z.read('head/'+MANIFEST))
        need(m['schema'] == SCHEMA and m['key'] == key and m['run'] == run and m['attempt'] == attempt, 'evidence identity mismatch')
        files = m['files']
        need(isinstance(files,dict) and {'meta.json','builder-map.json','builder-coverage.json'} <= files.keys(), 'incomplete manifest')
        need(set(n for n in names if n.startswith('head/')) == {'head/'+f for f in files}|{'head/'+MANIFEST}, 'incomplete archive')
        for name, info in files.items():
            need(re.fullmatch(r'[A-Za-z0-9_.-]+\.json', name) and name != MANIFEST, 'invalid evidence name')
            data = z.read('head/'+name)
            need(info == {'bytes':len(data), 'sha256':digest(data)}, 'evidence file digest mismatch')
            (destination/name).write_bytes(data)
    check_payload(destination, key['ref'])


def restore(key, destination):
    repo = os.environ['GITHUB_REPOSITORY']
    ref = key['ref']
    prefix = 'repos/'+repo+'/actions/'
    runs = json.loads(api(prefix+'workflows/quality.yml/runs?head_sha='+ref+'&branch=main&event=push&status=success&per_page=10'))['workflow_runs']
    for run in runs:
        if not trusted_run(run, repo, ref):
            continue
        run_id, attempt = run['id'], run['run_attempt']
        jobs = json.loads(api(prefix+f'runs/{run_id}/attempts/{attempt}/jobs?per_page=100'))['jobs']
        if not any(j['name'] == 'structural-coverage' and j['conclusion'] == 'success' for j in jobs):
            continue
        artifacts = json.loads(api(prefix+f'runs/{run_id}/artifacts?per_page=100'))['artifacts']
        matches = [a for a in artifacts if a['name'] == 'structural-coverage' and not a['expired']]
        if len(matches) != 1:
            continue
        a = matches[0]
        if not a.get('digest') or a['size_in_bytes'] > LIMIT:
            continue
        raw = api(prefix+f"artifacts/{a['id']}/zip")
        try:
            unpack(raw, a['digest'], key, run_id, attempt, destination)
        except Exception as e:
            for p in destination.iterdir():
                p.unlink()
            print('BASE EVIDENCE REJECTED:', type(e).__name__, str(e)[:200], flush=True)
            continue
        print('BASE EVIDENCE REUSED', ref, 'run', run_id, 'artifact', a['id'], flush=True)
        return True
    return False


def main():
    mode, *args = sys.argv[1:]
    if mode == 'environment':
        Path(args[0]).write_text(json.dumps(environment(), sort_keys=True))
    elif mode == 'restore':
        ref, env, dest = args
        directory = Path(dest)
        directory.mkdir()
        try:
            if restore(identity(ref,json.loads(Path(env).read_text())), directory):
                return
        except Exception as e:
            print('BASE EVIDENCE UNAVAILABLE:', type(e).__name__, str(e)[:200], flush=True)
        shutil.rmtree(directory)
        raise SystemExit(1)
    elif mode == 'seal':
        ref, env, dest = args
        seal(Path(dest), identity(ref,json.loads(Path(env).read_text())),
             int(os.environ['GITHUB_RUN_ID']), int(os.environ['GITHUB_RUN_ATTEMPT']))
    else:
        raise ValueError('unknown mode')


if __name__ == '__main__':
    main()
