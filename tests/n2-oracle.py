"""Independent N3 byte model: Python, no JS codec invocation. External tests only."""
import json,sys,hashlib,base64
W=16384
def patch(d,a):
    if len(a)>64: raise ValueError('delta')
    return (d+a)[-W:]
def choose(d,b):
    n=min(64,len(b)//3)
    if n<12:return b''
    p=min(24,n)
    if b[:p] not in d:return b[:p]
    if n>=24 and b[-n:-n+12] not in d:return b[-n:]
    m=min(32,n);at=len(b)//3;anchor=min(12,m//2)
    if b[at:at+anchor] not in d:return b[at:at+m]
    return b''
def encode(b,d):
    # Reference encoder via bucket -> last two absolute positions; independent data structure.
    v=d+b
    buckets={}
    def key(i): return (v[i]*251*251+v[i+1]*251+v[i+2])%4096
    def add(i):
        if i+2<len(v):
            k=key(i);buckets[k]=([i]+buckets.get(k,[]))[:2]
    for i in range(max(0,len(d)-2)):add(i)
    out=bytearray(len(b).to_bytes(4,'big'));literal=bytearray()
    def flush():
        if literal:out.append(len(literal)-1);out.extend(literal);literal.clear()
    i=len(d)
    while i<len(v):
        candidates=[]
        if i+3<len(v):
            for p in buckets.get(key(i),[]):
                if 1<=i-p<=65535:
                    n=next((j for j in range(min(130,len(v)-i)) if v[p+j]!=v[i+j]),min(130,len(v)-i))
                    candidates.append((n,p))
        n,p=max(candidates,default=(0,0))
        if n>=4:
            flush();out.append(128+n-3);out.extend((i-p).to_bytes(2,'big'))
            for j in range(n):add(i+j)
            i+=n
        else:
            literal.append(v[i]);add(i);i+=1
            if len(literal)==128:flush()
    flush();return bytes(out)
def decode(c,d,limit=40*1024*1024):
    if len(c)<4 or len(d)>W:raise ValueError('header')
    n=int.from_bytes(c[:4],'big')
    if n>limit:raise ValueError('limit')
    v=bytearray(d);i=4
    while len(v)-len(d)<n:
        if i>=len(c):raise ValueError('eof')
        t=c[i];i+=1
        if t<128:
            k=t+1
            if i+k>len(c):raise ValueError('literal')
            v.extend(c[i:i+k]);i+=k
        else:
            k=t-125
            if i+2>len(c):raise ValueError('distance')
            dist=int.from_bytes(c[i:i+2],'big');i+=2
            if not 1<=dist<=len(v):raise ValueError('distance')
            for _ in range(k):v.append(v[-dist])
        if len(v)-len(d)>n:raise ValueError('length')
    if i!=len(c):raise ValueError('trailing')
    return bytes(v[len(d):])
def vector(d,b,prev=None,stamp=None):
    a=choose(d,b);new=patch(d,a);c=encode(b,new)
    assert decode(c,new)==b
    m=(b'\0' if prev is None else b'\1'+prev+stamp.encode('ascii'))+bytes([len(a)])+a+c
    h=hashlib.sha256(m).digest();ident=hashlib.sha256(h if prev is None else prev).digest()[:16]
    return dict(D=d.hex(),delta=a.hex(),nextD=new.hex(),B=b.hex(),C=c.hex(),M=m.hex(),hash=h.hex(),id=ident.hex(),head=base64.urlsafe_b64encode(ident+h).decode())
def main():
    import random
    rng=random.Random(6263);vectors=[];d=b''
    b=b'{"a":[],"note":"synthetic"}'
    g=vector(d,b);vectors.append(g);d=bytes.fromhex(g['nextD']);prev=base64.urlsafe_b64decode(g['head'])
    stamp='2026-01-01T00:00:00.000Z'
    for i in range(3):
        b=('[{"op":"add","path":"/a/-","value":{"name":"synthetic","n":%d}}]'%i).encode()
        x=vector(d,b,prev,stamp);vectors.append(x);d=bytes.fromhex(x['nextD']);prev=base64.urlsafe_b64decode(x['head'])
    cases=[]
    for i in range(250):
        d=rng.randbytes(rng.randrange(0,100))
        b=(d[-12:]+rng.randbytes(rng.randrange(0,100)))*rng.randrange(1,6)
        if i%3==0:b=b'abc'*rng.randrange(0,200)
        a=choose(d,b);new=patch(d,a);c=encode(b,new);assert decode(c,new)==b
        cases.append(dict(D=d.hex(),B=b.hex(),delta=a.hex(),nextD=new.hex(),C=c.hex()))
    # Oracle boundary and strict EOF witnesses independent of JS.
    for d,b in [(b'x'*16384,b'Y'*1000),(b'abcdef'*2730+b'0123',b'abcdef'*700),(b'',b''),(b'',bytes(range(256))*10)]:
        a=choose(d,b);new=patch(d,a);c=encode(b,new);assert decode(c,new)==b
        cases.append(dict(D=d.hex(),B=b.hex(),delta=a.hex(),nextD=new.hex(),C=c.hex()))
        for bad in (c+b'\0',c[:3]):
            try:decode(bad,new)
            except ValueError:pass
            else:raise AssertionError('strict EOF')
    assert patch(b'x'*16384,b'y'*64)==b'x'*16320+b'y'*64
    for bad in (bytes([0,0,0,4,129,0,0]),bytes([0,0,0,4,129,0,1]),bytes([0,0,0,4,0,65])):
        try:decode(bad,b'')
        except ValueError:pass
        else:raise AssertionError('invalid token')
    print(json.dumps(dict(vectors=vectors,cases=cases)))
if __name__=='__main__':main()
