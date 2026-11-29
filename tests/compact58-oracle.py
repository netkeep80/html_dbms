"""Independent Python replay and canonical genesis bytes. AES-GCM authenticated by Node crypto, not production WebCrypto."""
import json,sys,hashlib,base64
from pathlib import Path
from importlib.machinery import SourceFileLoader
o=SourceFileLoader('c1_json',str(Path(__file__).with_name('n3-oracle.py'))).load_module()
def unique_pairs(pairs):
    out={}
    for k,v in pairs:
        assert k not in out
        out[k]=v
    return out
def reject_constant(token):
    raise ValueError(token)
def replay(events):
    D=b'';S=None;prev=None
    for i,e in enumerate(events):
        M=bytes.fromhex(e['M']);raw=base64.urlsafe_b64decode(e['head']);H=hashlib.sha256(M).digest()
        assert M[0]==(0 if i==0 else 1) and raw[16:]==H
        assert raw[:16]==hashlib.sha256(prev if i else H).digest()[:16]
        if i:assert M[1:49]==prev
        pos=73 if i else 1;n=M[pos];A=M[pos+1:pos+1+n]
        D=o.codec.patch(D,A);B=o.codec.decode(M[pos+1+n:],D);P=json.loads(B.decode('utf8'),object_pairs_hook=unique_pairs,parse_constant=reject_constant)
        S=P if not i else o.apply(S,P);prev=raw
    return S,B,D
d=json.load(sys.stdin)
s,_,_=replay(d['source']);assert len(d['candidate'])==1, 'candidate event count'
e=d['candidate'][0]
assert bytes.fromhex(e['M'])[0]==0, 'candidate genesis tag'
if 'candidate_slots' in d:
    expected=base64.urlsafe_b64encode(base64.urlsafe_b64decode(e['head'])[:16]).decode().rstrip('=')
    assert d['candidate_slots']==[expected], 'candidate physical slots'
t,B,D=replay(d['candidate']);assert o.equal(s,t), 'candidate semantic equality'
v=o.codec.vector(b'',B);assert v['M']==d['candidate'][0]['M'] and v['head']==d['candidate'][0]['head'] and v['nextD']==D.hex()
print(json.dumps({'events':len(d['source']),'newEvents':1,'dictionaryBytes':len(D),'head':v['head']}))
