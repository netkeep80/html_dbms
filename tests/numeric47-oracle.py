"""Independent bounded N0 oracle, no production dependency."""
import json
import math
import random
import re
import struct
from decimal import Decimal

GRAMMAR = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?", re.ASCII)
M = Decimal(9007199254740991)

def oracle(s):
    if not GRAMMAR.fullmatch(s):
        return ['SYNTAX', None]
    # Explicit resource bounds on the exact test oracle, not candidate production semantics.
    assert len(s) <= 2000
    exp = re.search(r'[eE]([+-]?[0-9]+)$', s)
    assert exp is None or abs(int(exp[1])) <= 2000
    d = Decimal(s)
    if d.is_zero():
        return ['NEGATIVE_ZERO', None] if d.is_signed() else ['OK', '0000000000000000']
    x = float(d)
    if not math.isfinite(x):
        return ['OVERFLOW', None]
    if x == 0:
        return ['UNDERFLOW', None]
    if d == d.to_integral_value():
        reason = 'UNSAFE_INTEGER' if d.copy_abs() > M else 'OK'
    else:
        reason = 'FRACTION_TO_INTEGER' if x.is_integer() else 'OK'
    return [reason, struct.pack('>d', x).hex() if reason == 'OK' else None]

def vectors():
    fixed = [
        '0','-0','0.0','-0.0','0e+1000','-0e-1000','1','1.0','1e0','-1',
        '9007199254740990','9007199254740991','9007199254740992','9007199254740993',
        '-9007199254740990','-9007199254740991','-9007199254740992','-9007199254740993',
        '90071992547409910e-1','90071992547409920e-1','9.007199254740993e15',
        '-9.007199254740993E+15','9007199254740991.0','9007199254740991.1',
        '0.1','0.10000000000000001','0.3','0.30000000000000004','1.5','-1.5',
        '1.00000000000000001','0.99999999999999999','-0.99999999999999999',
        '4503599627370495.5','4503599627370495.75','4503599627370496.5',
        '1e308','1.7976931348623157e308','1.7976931348623159e308','1e309','-1e309',
        '1e-400','-1e-400','5e-324','-5e-324','2e-324','3e-324',
        '2.2250738585072014e-308','2.225073858507201e-308','1e-323',
        '01','-01','+1','1.','1e','1e+','.1','NaN','Infinity','0x10','1_0','１','',
        '1e0000000000000000000000000000000000000000000000000000000000000001',
        '1000000000000000000000000000000000000000000e-42',
        '1.'+'0'*1000+'1','0.'+'0'*1000+'1'
    ]
    # Exact dyadic midpoint 2^-1075 and its decimal neighbors, signs; ties near 1.
    for k, offset in [(1075,0),(53,1),(54,1)]:
        c = offset*10**k + 5**k
        for delta in [-1,0,1]:
            for sign in ['', '-']:
                fixed.append(sign+str(c+delta)+'e-'+str(k))
    rng=random.Random(4701)
    generated=[]
    for _ in range(2400):
        integer = str(rng.randrange(10**rng.randrange(1,18)))
        frac = ''.join(str(rng.randrange(10)) for _ in range(rng.randrange(1,40)))
        generated.append(rng.choice(['','-'])+integer+rng.choice(['','.'+frac])+rng.choice(['','e'+str(rng.randrange(-400,340))]))
    return [{'text':s,'expected':oracle(s)[0],'bits':oracle(s)[1]} for s in fixed+generated]

if __name__ == '__main__':
    print(json.dumps(vectors(), ensure_ascii=False))
