"""O2: reuse only an externally approved, exact BASE artifact. Never cache PASS.
The repository variable is the trust root; PR-produced manifests are not authority.
"""
import hashlib,json,os,re,shutil,stat,subprocess,sys,sysconfig,zipfile,io
from pathlib import Path
from collections import Counter
from urllib.request import Request,build_opener,HTTPRedirectHandler,urlopen
from urllib.error import HTTPError
from urllib.parse import urlsplit
from tempfile import TemporaryDirectory
from importlib.util import spec_from_file_location,module_from_spec

PRODUCERS=('package.json','package-lock.json','tools/ci-browser.sh','.github/workflows/quality.yml',
           'tests/coverage-structural.sh','tests/coverage-structural.cjs','tests/coverage-gate.test.cjs',
           'tests/coverage-browser.py','tests/coverage-browser.test.py','tests/coverage-builder.py',
           'tests/coverage-builder.test.py','tests/coverage-base.py','tests/coverage-base.test.py')
MODULES=('src/core.js','src/browser-core.js','src/app.js','src/sandbox.js','src/json-editor.js',
         'src/core-node.cjs','examples/cash/build-demo.cjs','examples/cash/build-pages.cjs',
         'examples/cash/cash-entry.js','examples/cash/entry-source.cjs','examples/cash/import-model.cjs',
         'examples/cash/synthetic-pages.cjs')
BROWSERS=('browser_n3','browser_preview49','browser_editor60','browser_editor60_wide',
          'browser_editor60_faults','browser_editor60_boundaries','browser_compact58')
MAX_ARCHIVE=64*1024*1024;MAX_UNPACKED=128*1024*1024

def require(ok,message):
    if not ok:raise ValueError(message)
def canonical(value):return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode('utf8')
def sha(raw):return hashlib.sha256(raw).hexdigest()
def digest(path):
    with Path(path).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(path):return json.loads(Path(path).read_bytes())
def write(path,value):Path(path).write_bytes(canonical(value))
def cmd(*args):return subprocess.check_output(args,stderr=subprocess.STDOUT)
def git(*args):return cmd('git',*args)
def tree(ref):return git('rev-parse',ref+'^{tree}').decode().strip()
def source(ref,path):return git('show',ref+':'+path)
def shahex(s,n=64):return isinstance(s,str) and re.fullmatch('[0-9a-f]{'+str(n)+'}',s) is not None

def directory(path):
    """Hash installed bytes, executable modes and symlinks, not installation times."""
    path=Path(path);require(path.is_dir(),f'missing input directory {path}')
    entries=[]
    for p in sorted(path.rglob('*')):
        mode=stat.S_IMODE(p.lstat().st_mode);name=p.relative_to(path).as_posix()
        if p.is_symlink():entries.append([name,mode,'link',os.readlink(p)])
        elif p.is_file():entries.append([name,mode,'file',digest(p)])
        elif p.is_dir():entries.append([name,mode,'dir'])
        else:raise ValueError(f'unknown installed entry {p}')
    require(bool(entries),f'empty input directory {path}')
    return sha(canonical(entries))

def fingerprint(base,head):
    from playwright.sync_api import sync_playwright
    # Explicit, secret-free whitelist; run IDs, random temp paths and the pin
    # are not inputs to BASE semantics. The driver fixes its own test env.
    env_keys=('ImageOS','ImageVersion','RUNNER_OS','RUNNER_ARCH','RUNNER_ENVIRONMENT',
              'GITHUB_ACTIONS','GITHUB_EVENT_NAME','CI','HOME','PATH','GITHUB_WORKSPACE',
              'RUNNER_TEMP','RUNNER_TOOL_CACHE','LANG','LANGUAGE','LC_ALL','LC_CTYPE',
              'LC_COLLATE','LC_NUMERIC','LC_TIME','LC_MESSAGES','TZ','NODE_OPTIONS','NODE_PATH',
              'NODE_ICU_DATA','UV_THREADPOOL_SIZE','PYTHONPATH','PYTHONHOME','PYTHONHASHSEED',
              'PYTHONNOUSERSITE','PYTHONDONTWRITEBYTECODE','PLAYWRIGHT_BROWSERS_PATH',
              'LD_LIBRARY_PATH','LD_PRELOAD','OPENSSL_CONF','SSL_CERT_FILE','SSL_CERT_DIR')
    env={k:os.environ.get(k) for k in env_keys}
    require(all(env[k] for k in env_keys[:9]),'incomplete hosted runner identity')
    require(env['RUNNER_ENVIRONMENT']=='github-hosted' and env['GITHUB_WORKSPACE'] and env['RUNNER_TEMP'],'unsupported runner profile')
    require(not any(k.startswith('HDBMS_') and k!='HDBMS_BASE_PIN' for k in os.environ),'unexpected HDBMS test environment')
    require(not any(env[k] for k in ('PYTHONPATH','PYTHONHOME','NODE_PATH','NODE_ICU_DATA','LD_PRELOAD')),'unidentified runtime override')
    producers={}
    for p in PRODUCERS:
        raw=source(head,p);require(Path(p).read_bytes()==raw,'dirty producer '+p)
        producers[p]={'sha256':sha(raw),'mode':git('ls-tree',head,'--',p).split()[0].decode()}
    exe={}
    for name in ('node','npm','python3','bash','git','tar','openssl','ldd'):
        p=shutil.which(name);require(p,name+' not installed');exe[name]=str(Path(p).resolve())
    exe['venv-python']=str(Path(sys.executable).resolve())
    with sync_playwright() as pw:
        chromium=Path(pw.chromium.executable_path)
        browsers=chromium.parents[2]
        # Playwright's full Chromium and headless-shell are both installed.
        revision=chromium.parents[1].name.removeprefix('chromium-')
        shells=list(browsers.glob(f'chromium_headless_shell-{revision}/chrome-linux/headless_shell'))
        require(chromium.is_file() and len(shells)==1,'incomplete Chromium install')
        exe.update(chromium=str(chromium),headless=str(shells[0]))
    versions={k:cmd(*args).decode().strip() for k,args in {
        'node':('node','--version'),'npm':('npm','--version'),'python':(sys.executable,'-VV'),
        'systemPython':('python3','-VV'),'pip':(sys.executable,'-m','pip','freeze','--all'),
        'playwright':(sys.executable,'-m','playwright','--version'),'openssl':('openssl','version','-a'),
        'git':('git','--version'),'kernel':('uname','-srvmo')}.items()}
    installed={'node_modules':directory('node_modules'),'npm':directory(Path(exe['npm']).parent.parent),
               'venv':directory(sys.prefix),'stdlib':directory(sysconfig.get_path('stdlib')),
               'browsers':directory(browsers)}
    # Shared objects actually linked by these executables and installed native
    # extensions, plus the complete OS package inventory and image identity.
    libs={};targets={Path(p) for p in exe.values()}
    for root in (Path(sys.prefix),Path(sysconfig.get_path('stdlib')),Path('node_modules'),browsers):
        targets.update(p for p in root.rglob('*.so*') if p.is_file())
    for root in (Path(sys.prefix),Path('node_modules'),browsers):
        targets.update(p for p in root.rglob('*') if p.is_file() and p.stat().st_mode&0o111)
    for p in sorted(targets):
        with p.open('rb') as f:
            if f.read(4)!=b'\x7fELF':continue
        res=subprocess.run(['ldd',str(p.resolve())],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        require('not found' not in res.stdout,'unresolved shared library '+str(p))
        require(res.returncode==0 or any(x in res.stdout for x in ('not a dynamic executable','statically linked')), 'ldd failed '+str(p))
        for lib in re.findall(r'(?:=>\s+|^\s*)(/[^\s]+)\s+\(',res.stdout,re.M):
            q=Path(lib).resolve()
            if str(q) not in libs:libs[str(q)]=digest(q)
    os_info={p:digest(p) for p in ('/etc/os-release','/etc/ld.so.cache')}
    os_info['packages']=sha(canonical(sorted(cmd('dpkg-query','-W','-f=${binary:Package}=${Version}\\n').decode().splitlines())))
    cpu=Path('/proc/cpuinfo').read_text();mem=Path('/proc/meminfo').read_text()
    resource={'cpus':len(os.sched_getaffinity(0)), 'model':sorted(set(re.findall(r'^model name\s*:\s*(.*)$',cpu,re.M))),
              'flags':sorted(set(re.findall(r'^flags\s*:\s*(.*)$',cpu,re.M))),
              'memoryClassMiB':int(re.search(r'^MemTotal:\s+(\d+)',mem,re.M)[1])//(256*1024)*256,
              'limits':{p:Path(p).read_text().strip() for p in ('/sys/fs/cgroup/cpu.max','/sys/fs/cgroup/memory.max') if Path(p).exists()}}
    require(resource['model'] and resource['flags'] and len(resource['limits'])==2,'unknown resource profile')
    return {'schema':'hdbms-base-input/1','base':base,'tree':tree(base),'producers':producers,
            'env':env,'versions':versions,'executables':{k:[p,digest(p)] for k,p in exe.items()},
            'installed':installed,'sharedLibraries':libs,'os':os_info,'resources':resource}

def inventory(folder):
    require(folder.is_dir(),'missing BASE directory')
    result={}
    for p in sorted(folder.iterdir()):
        require(p.is_file() and not p.is_symlink(),'non-file BASE entry')
        if p.name!='base-output.json':result[p.name]=digest(p)
    return result

def validate(folder,base):
    """Validate complete raw evidence; no code from the artifact is executed."""
    names=set(inventory(folder));fixed={'meta.json','builder-map.json','builder-coverage.json'}
    fixed|={f'{prefix}-{test}.json' for prefix in ('browser','checkpoints') for test in BROWSERS}
    fixed|={'sc2-a04-html.json','sc2-a04-xml.json'}
    nodes={n for n in names if re.fullmatch(r'node-[0-9]+\.json',n)}
    require(bool(nodes) and names==fixed|nodes,'missing or extra raw BASE files')
    meta=read(folder/'meta.json');maps=meta['files']
    require(meta['ref']==base and set(maps)==set(MODULES),'BASE ref/module inventory')
    for name,m in maps.items():
        raw=source(base,name);c=m['coverage']
        require(m['sha256']==sha(raw) and m['lines']==len(raw.decode().split('\n')),'original source '+name)
        require(c['path']==name and shahex(c['hash'],40),'original map '+name)
        for k,mk in (('s','statementMap'),('f','fnMap'),('b','branchMap')):
            require(set(c[k])==set(c[mk]),'map IDs '+name)
            for i,v in c[k].items():
                require((isinstance(v,list) and len(v)==len(c[mk][i]['locations']) and all(type(x) is int and x==0 for x in v)) if k=='b' else type(v) is int and v==0,'nonzero/invalid original map '+name)
    observed=set()
    for f in sorted(nodes|{f'browser-{t}.json' for t in BROWSERS}):
        sample=read(folder/f);require(bool(sample) and set(sample)<=set(maps),'sample module inventory '+f)
        for name,c in sample.items():
            spec=maps[name]['coverage'];observed.add(name)
            require(c['hash']==spec['hash'],'sample runtime hash '+name)
            for k in ('s','f','b'):
                require(c[k].keys()==spec[k].keys(),'sample IDs '+name)
                for i,v in c[k].items():
                    if k=='b':require(isinstance(v,list) and len(v)==len(spec[k][i]),'sample branch arity '+name)
                    require(all(type(x) is int and x>=0 for x in (v if k=='b' else [v])),'invalid sample counter '+name)
    require(observed==set(maps),'unobserved BASE module')
    loader=spec_from_file_location('pull',Path(__file__).with_name('coverage-browser.py'));pull=module_from_spec(loader);loader.loader.exec_module(pull)
    for t in BROWSERS:
        c=read(folder/f'checkpoints-{t}.json');raw=source(base,'tests/'+t+'.py');p=pull.Pull({})
        adapted=pull.adapt(t,raw.decode(),p)
        require(c['ref']==base and c['testSha256']==sha(raw) and c['adaptedSha256']==sha(adapted.encode()),'checkpoint source '+t)
        require(c['expected']==c['seen']==p.expected,'checkpoint completeness '+t)
        actual=Counter((r['label'],r['ordinal']) for r in c['receipts'])
        expected=Counter((label,i) for label,n in p.expected.items() for i in range(1,n+1))
        require(actual==expected and type(c['reads']) is int and c['reads']>=sum(expected.values()),'checkpoint receipt '+t)
        require(all(r['modules'] and set(r['modules'])<=set(maps) for r in c['receipts']),'checkpoint module '+t)
    for kind in ('html','xml'):
        c=read(folder/f'sc2-a04-{kind}.json');expected=dict(c['beforeConfirm'])
        require(set(expected)==set(('exports','stringifies','envelopeSizes','allStringifies','xmlSerializations','blobs','dispatch','urls','revokes')),'SC2 vector')
        for k in ('dispatch','urls','revokes'):expected[k]+=1
        require(c['pullNoninterference'] is True and c['afterConfirm']==expected,'SC2 PULL')
    b=read(folder/'builder-map.json');raw=read(folder/'builder-coverage.json');elements=b['elements'];src=source(base,'build.py')
    require(b['ref']==base and b['sha256']==sha(src) and b['sourceLines']==len(src.decode().splitlines()),'builder source')
    require(raw['meta']['branch_coverage'] is True and len(raw['files'])==1,'builder raw evidence')
    sample=next(iter(raw['files'].values()));require(set(elements)=={'statements','lines','functions','branches'},'builder map inventory')
    for kind in ('statements','lines'):
        for hit,key in ((True,'executed_lines'),(False,'missing_lines')):
            require(sorted(e['start'] for e in elements[kind] if e['hit'] is hit)==sorted(sample[key]),'builder raw lines')
    for hit,key in ((True,'executed_branches'),(False,'missing_branches')):
        require(sorted([e['start'],e['label']] for e in elements['branches'] if e['hit'] is hit)==sorted(sample[key]),'builder raw arcs')
    calls={tuple(c) for c in b['calls']}
    require(bool(calls) and all(e['hit']==((e['start'],e['label']) in calls) for e in elements['functions']),'builder call profile')
    return inventory(folder)

def producer(head):
    return {'repository':os.environ['GITHUB_REPOSITORY'],'run':int(os.environ['GITHUB_RUN_ID']),
            'attempt':int(os.environ['GITHUB_RUN_ATTEMPT']),'head':head,'tree':tree(head),'jobName':'structural-coverage'}

def seal(reports,base,head):
    manifest=read(reports/'base-input.json');require(manifest['base']==base and manifest['tree']==tree(base),'seal BASE identity')
    require(not (reports/'base'/'base-output.json').exists(),'BASE already sealed')
    files=validate(reports/'base',base)
    output={'schema':'hdbms-base-output/1','fingerprint':sha(canonical(manifest)),'producer':producer(head),'files':files}
    write(reports/'base'/'base-output.json',output)
    print('O2 SEALED BASE',output['fingerprint'],digest(reports/'base'/'base-output.json'),len(files),'files',flush=True)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kw):return None

def api(path,token,archive=False):
    url='https://api.github.com'+path
    req=Request(url,headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'})
    try:
        with build_opener(NoRedirect()).open(req,timeout=60) as r:
            require(not archive,'expected signed artifact redirect');return json.load(r)
    except HTTPError as e:
        if not archive or e.code not in (301,302,303,307,308):raise
        target=e.headers['Location'];u=urlsplit(target)
        require(u.scheme=='https' and u.hostname and not u.username and not u.password,'unsafe archive redirect')
        # Never forward the GitHub token to artifact storage.
        with urlopen(target,timeout=60) as r:return r.read(MAX_ARCHIVE+1)

def check_pin(pin):
    require(set(pin)=={'schema','repository','run','attempt','job','artifact','head','tree','fingerprint','archiveSha256','manifestSha256'},'pin inventory')
    require(pin['schema']=='hdbms-base-pin/1','pin schema')
    for k in ('run','attempt','job','artifact'):require(type(pin[k]) is int and pin[k]>0,'pin '+k)
    for k in ('head','tree','fingerprint','archiveSha256','manifestSha256'):require(shahex(pin[k],40 if k in ('head','tree') else 64),'pin '+k)
    require(pin['repository']==os.environ['GITHUB_REPOSITORY'],'pin repository')

def download(pin,token):
    require(bool(token),'missing read-only Actions token')
    prefix='/repos/'+pin['repository']+'/actions/'
    run=api(prefix+f"runs/{pin['run']}/attempts/{pin['attempt']}",token)
    job=api(prefix+f"jobs/{pin['job']}",token)
    art=api(prefix+f"artifacts/{pin['artifact']}",token)
    require(run['id']==pin['run'] and run['run_attempt']==pin['attempt'] and run['head_sha']==pin['head'] and run['conclusion']=='success' and run['status']=='completed','untrusted run')
    require(run['path'].split('@')[0]=='.github/workflows/quality.yml' and run['repository']['full_name']==pin['repository'],'untrusted workflow')
    require(job['id']==pin['job'] and job['run_id']==pin['run'] and job['run_attempt']==pin['attempt'] and job['name']=='structural-coverage' and job['head_sha']==pin['head'] and job['conclusion']=='success' and job['status']=='completed','untrusted job')
    name='structural-coverage' if pin['attempt']==1 else f"structural-coverage-attempt-{pin['attempt']}"
    require(art['id']==pin['artifact'] and art['name']==name and not art['expired'] and art['digest']=='sha256:'+pin['archiveSha256'],'untrusted artifact')
    require(art['workflow_run']['id']==pin['run'] and art['workflow_run']['head_sha']==pin['head'],'artifact producer')
    require(0<art['size_in_bytes']<=MAX_ARCHIVE,'artifact size')
    raw=api(prefix+f"artifacts/{pin['artifact']}/zip",token,True)
    require(len(raw)==art['size_in_bytes'],'archive length');return raw

def restore(raw,pin,manifest,dest):
    require(len(raw)<=MAX_ARCHIVE and sha(raw)==pin['archiveSha256'],'archive digest')
    require(not dest.exists(),'destination must be fresh')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=z.infolist();names=[i.filename for i in infos]
        require(len(names)==len(set(names)) and sum(i.file_size for i in infos)<=MAX_UNPACKED,'unsafe ZIP inventory')
        require(all(not i.is_dir() and not stat.S_ISLNK(i.external_attr>>16) and re.fullmatch(r'(?:base/|head/)?[A-Za-z0-9_.-]+\.json',i.filename) for i in infos),'unsafe ZIP entry')
        require(z.testzip() is None,'ZIP CRC')
        require(z.read('base-input.json')==canonical(manifest),'input fingerprint contents')
        rawout=z.read('base/base-output.json');require(sha(rawout)==pin['manifestSha256'],'output manifest digest')
        output=json.loads(rawout);require(output['schema']=='hdbms-base-output/1' and output['fingerprint']==pin['fingerprint']==sha(canonical(manifest)),'output fingerprint')
        require(output['producer']=={k:pin[k] for k in ('repository','run','attempt','head','tree')}|{'jobName':'structural-coverage'},'output producer')
        files=output['files'];require(isinstance(files,dict) and 'base-output.json' not in files,'output manifest files');expected={'base/'+p for p in files}|{'base/base-output.json'}
        require({n for n in names if n.startswith('base/')}==expected,'BASE manifest inventory')
        with TemporaryDirectory(dir=dest.parent) as tmp:
            staging=Path(tmp)/'base';staging.mkdir()
            for p,d in files.items():
                require(re.fullmatch(r'[A-Za-z0-9_.-]+\.json',p) and shahex(d),'manifest entry')
                data=z.read('base/'+p);require(sha(data)==d,'BASE file digest '+p);(staging/p).write_bytes(data)
            (staging/'base-output.json').write_bytes(rawout)
            require(validate(staging,manifest['base'])==files,'BASE semantic validation')
            staging.rename(dest)

def prepare(reports,base,head):
    token=os.environ.pop('GH_TOKEN','')
    manifest=fingerprint(base,head);write(reports/'base-input.json',manifest);key=sha(canonical(manifest))
    rawpin=os.environ.get('HDBMS_BASE_PIN','');mode='cold';reason='no approved pin'
    if rawpin:
        pin=json.loads(rawpin);check_pin(pin)
        if pin['fingerprint']!=key:reason='input fingerprint mismatch'
        else:
            require(tree(pin['head'])==pin['tree'],'approved producer tree')
            restore(download(pin,token),pin,manifest,reports/'base');mode='warm';reason='approved BASE'
    write(reports/'base-reuse.json',{'mode':mode,'reason':reason,'fingerprint':key,**({'pin':pin} if mode=='warm' else {})})
    print('O2 BASE',mode,key,reason,flush=True)

if __name__=='__main__':
    action,folder,base,head=sys.argv[1:];reports=Path(folder)
    {'prepare':prepare,'seal':seal}[action](reports,base,head)
