"""Independent stdlib RFC6901/6902 interpreter and detached replay of authenticated M.
No production JS invoked. Root remove/move-from-root policy per accepted N3.
"""
import copy,json,sys,random,hashlib,base64
from importlib.machinery import SourceFileLoader
from pathlib import Path
codec=SourceFileLoader('n3_bytes',str(Path(__file__).with_name('n2-oracle.py'))).load_module()
def tokens(p):
    if not isinstance(p,str) or (p and not p.startswith('/')):raise ValueError('pointer')
    if p=='':return []
    result=[]
    for s in p[1:].split('/'):
        t='';i=0
        while i<len(s):
            if s[i]=='~':
                if i+1>=len(s) or s[i+1] not in '01':raise ValueError('escape')
                t+= {'0':'~','1':'/'}[s[i+1]];i+=2
            else:t+=s[i];i+=1
        result.append(t)
    return result
def idx(s,n,insert=False):
    if s=='-' and insert:return n
    if not s or any(c not in '0123456789' for c in s) or len(s)>1 and s[0]=='0':raise ValueError('index')
    k=int(s)
    if k>n or k==n and not insert:raise ValueError('bounds')
    return k
def at(s,t):
    for k in t:
        if isinstance(s,list):s=s[idx(k,len(s))]
        elif isinstance(s,dict):s=s[k]
        else:raise ValueError('parent')
    return s
def equal(a,b):
    if isinstance(a,bool) or isinstance(b,bool):return type(a)==type(b) and a==b
    if isinstance(a,(int,float)) and isinstance(b,(int,float)):return a==b
    if type(a)!=type(b):return False
    if isinstance(a,dict):return a.keys()==b.keys() and all(equal(a[k],b[k]) for k in a)
    if isinstance(a,list):return len(a)==len(b) and all(equal(x,y) for x,y in zip(a,b))
    return a==b
def apply(s,ops):
    # Independent mutable deep-copy implementation, not COW.
    s=copy.deepcopy(s)
    def change(t,v,kind):
        nonlocal s
        if not t:
            if kind=='remove':raise ValueError('root remove')
            s=v;return
        p=at(s,t[:-1]);k=t[-1]
        if isinstance(p,list):
            i=idx(k,len(p),kind=='add')
            if kind=='remove':p.pop(i)
            elif kind=='replace':p[i]=v
            else:p.insert(i,v)
        elif isinstance(p,dict):
            if kind!='add' and k not in p:raise KeyError(k)
            if kind=='remove':del p[k]
            else:p[k]=v
        else:raise ValueError('parent')
    for op in ops:
        k=op['op'];t=tokens(op['path'])
        if k=='test':
            if not equal(at(s,t),op['value']):raise ValueError('test')
        elif k=='remove':change(t,None,k)
        elif k in ['add','replace']:change(t,copy.deepcopy(op['value']),k)
        elif k in ['copy','move']:
            src=tokens(op['from'])
            if k=='move' and (not src or len(t)>len(src) and t[:len(src)]==src):raise ValueError('move')
            v=copy.deepcopy(at(s,src))
            if k=='move':change(src,None,'remove')
            change(t,v,'add')
        else:raise ValueError('op')
    return s
def vectors():
    r=random.Random(486263);out=[]
    for i in range(2400):
        s={'a':[0,1,{'x':2},3], 'b':{'':None,'a/b':i,'~':True,'__proto__':{'safe':1}},'v':i}
        choices=[
         [{'op':'add','path':'/a/-','value':i}],
         [{'op':'move','from':'/a/0','path':'/a/3'}],
         [{'op':'copy','from':'/b/a~1b','path':'/a/1'}],
         [{'op':'copy','from':'','path':'/b/root'}],
         [{'op':'replace','path':'/b/','value':False},{'op':'remove','path':'/v'}],
         [{'op':'test','path':'/b/~0','value':1}],
         [{'op':'test','path':'/b/~0','value':True}],
         [{'op':'move','from':'/b','path':'/b/sub'}],
         [{'op':'replace','path':'','value':None},{'op':'add','path':'','value':{'z':i}}],
         [{'op':'remove','path':'/a/00'}],
         [{'op':'add','path':'/b/~2','value':0}],
         [{'op':'copy','from':'/b/__proto__','path':'/__proto__'}],
         [{'op':'move','from':'/v','path':'/b/v'},{'op':'add','path':'/a/0','value':i}],
         [{'op':'replace','path':'/a/4','value':0}],
         [{'op':'remove','path':'/missing'}],
         [{'op':'add','path':'/a/2/x','value':i},{'op':'test','path':'/a/2/x','value':i}],
         [{'op':'move','from':'/a/2','path':'/a/2'}]]
        ops=copy.deepcopy(r.choice(choices))
        if i%7==0:ops.append({'op':'add','path':'/v','value':[i,'Учебный😀']})
        try:expected=apply(s,ops);out.append(dict(S=s,P=ops,ok=True,expected=expected))
        except (ValueError,KeyError,IndexError,TypeError):out.append(dict(S=s,P=ops,ok=False))
    print(json.dumps(out,ensure_ascii=False))
def replay():
    data=json.load(sys.stdin);D=b'';S=None;prev=None;states={}
    for i,rec in enumerate(data['events']):
        M=bytes.fromhex(rec['M']);raw=base64.urlsafe_b64decode(rec['head']);H=hashlib.sha256(M).digest()
        assert raw[16:]==H
        assert M[0]==(0 if i==0 else 1)
        if i:
            assert M[1:49]==prev and len(M[49:73])==24;pos=73
        else:pos=1
        assert raw[:16]==hashlib.sha256(prev if i else H).digest()[:16]
        n=M[pos];A=M[pos+1:pos+1+n];D=codec.patch(D,A)
        B=codec.decode(M[pos+1+n:],D);P=json.loads(B.decode('utf8'))
        S=P if not i else apply(S,P)
        assert isinstance(S,dict)
        if str(i) in data['checkpoints']:
            expected=data['checkpoints'][str(i)]
            assert D.hex()==expected['dictionary'] and equal(S,expected['S'])
            states[str(i)]={'dictionaryBytes':len(D),'nodes':len(S.get('transactions',{}).get('rows',[]))}
        prev=raw
    assert equal(S,data['final'])
    print(json.dumps(dict(events=len(data['events']),states=states,finalDictionary=D.hex(),rows=len(S.get('transactions',{}).get('rows',[])))))
if __name__=='__main__':
    replay() if len(sys.argv)>1 and sys.argv[1]=='replay' else vectors()
