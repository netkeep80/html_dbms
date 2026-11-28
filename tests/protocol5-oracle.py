"""Independent RFC1951 oracle; bounded synthetic corpus, no production dependency."""
import json,random,sys,zlib,hashlib,base64,gzip
from pathlib import Path
ROOT=Path(__file__).resolve().parent

def raw(data,level=6,strategy=zlib.Z_DEFAULT_STRATEGY):
    obj=zlib.compressobj(level,zlib.DEFLATED,-15,8,strategy)
    return obj.compress(data)+obj.flush()

def strict(data,limit):
    d=zlib.decompressobj(-15)
    out=d.decompress(data,limit+1)
    if len(out)>limit or d.unconsumed_tail:
        raise ValueError('limit')
    if not d.eof or d.unused_data:
        raise ValueError('not exactly one finished stream')
    return out

def corpus():
    rng=random.Random(5701)
    cases=[('empty',b''),('short',b'abc'),('unicode','Учебный JSON 🧪\\n'.encode()*20),
           ('repeated',b'abc123'*2048),('random',rng.randbytes(32768)),
           ('json',json.dumps([{'name':'Синтетика','n':i,'value':i%7} for i in range(500)],ensure_ascii=False,separators=(',',':')).encode())]
    result=[]
    for name,b in cases:
        c=raw(b)
        assert strict(c,len(b))==b
        result.append({'name':name,'B':b.hex(),'C':c.hex(),'zlib':zlib.compress(b).hex(),'gzip':gzip.compress(b,mtime=0).hex()})
    return result

def verify(native):
    for item in native:
        b=bytes.fromhex(item['B']);c=bytes.fromhex(item['C'])
        assert len(b)<=1024*1024 and len(c)<=2*1024*1024
        assert strict(c,len(b))==b,item['name']
    print('PYTHON STRICT NATIVE OUTPUT PASS',len(native),'zlib',zlib.ZLIB_RUNTIME_VERSION)

def golden_check():
    prev=None
    for g in json.loads((ROOT/'protocol5-golden.json').read_text()):
        b=g['json'].encode();c=bytes.fromhex(g['compressed']);h=hashlib.sha256(c).digest()
        ident=hashlib.sha256(base64.urlsafe_b64decode(prev) if prev else h).digest()[:16]
        assert len(b)==g['B'] and len(c)==g['C'] and strict(c,len(b))==b
        assert h.hex()==g['hash'] and ident.hex()==g['id']
        assert base64.urlsafe_b64encode(ident+h).decode()==g['head']
        prev=g['head']
    # Same data admits different C. All are strict RFC1951 and decode to exactly B.
    b=b'{"synthetic":"'+b'abc123'*2000+b'"}'
    variants=[raw(b,l) for l in (0,1,6,9)]+[raw(b,6,zlib.Z_FIXED)]
    assert strict(bytes([3,252]),0)==b''
    assert len(set(variants))>=2 and all(strict(c,len(b))==b for c in variants)
    for c in [b'\x07',b'\x01\x01\x00\x00\x00a',variants[2][:-1],variants[2]+b'\0',variants[2]+variants[2],zlib.compress(b),gzip.compress(b,mtime=0),b'']:
        try:strict(c,len(b))
        except (ValueError,zlib.error):pass
        else:raise AssertionError('strict failure')
    return {'B':b.hex(),'variants':[c.hex() for c in variants],'lengths':[len(c) for c in variants]}

if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='verify':verify(json.load(sys.stdin))
    else:print(json.dumps({'corpus':corpus(),'different':golden_check(),'zlib':zlib.ZLIB_RUNTIME_VERSION}))
