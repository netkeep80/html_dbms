"""Independent generated mixed draft prefixes; no production code called."""
import copy
import json
import random
import sys
from importlib.machinery import SourceFileLoader
from pathlib import Path
oracle = SourceFileLoader('n3', str(Path(__file__).with_name('n3-oracle.py'))).load_module()

def vectors(seed):
    rng = random.Random(seed)
    deep = {'leaf': 0}
    for _ in range(25):
        deep = {'x': deep}
    initial = {'a': list(range(48)), 'b': {'': None, 'a/b': 1, '~': False, '~1': 3, '__proto__': 'safe'},
               'wide': {f'k{i}': [i, 'x'*17] for i in range(128)}, 'deep': deep, 'entry': None}
    state = copy.deepcopy(initial)
    tests = []
    leaf = '/deep' + '/x'*25 + '/leaf'
    for i in range(96):
        index = rng.randrange(len(state['a']))
        k = f'k{rng.randrange(128)}'
        value = [i, rng.randrange(1000000), 'Учебный😀/~']
        actions = [
            [{'op':'copy','from':'/b/a~1b','path':'/a/1'},{'op':'remove','path':'/a/0'}],
            [{'op':'move','from':f'/a/{index}','path':'/a/0'}],
            [{'op':'copy','from':f'/wide/{k}','path':'/b/~01'},{'op':'replace','path':f'/wide/{k}','value':value}],
            [{'op':'replace','path':leaf,'value':value},{'op':'copy','from':leaf,'path':'/b/'}],
            [{'op':'add','path':'/b/temp','value':value},{'op':'move','from':'/b/temp','path':'/b/__proto__'}],
            [{'op':'copy','from':'/b','path':'/clone'},{'op':'test','path':'/clone','value':state['b']},{'op':'remove','path':'/clone'}],
            [{'op':'add','path':'/a/-','value':value},{'op':'remove','path':f'/a/{index}'}],
            [{'op':'test','path':'/b/~0','value':False},{'op':'replace','path':'/b/a~1b','value':i}],
        ]
        ops = copy.deepcopy(rng.choice(actions))
        code = None
        if i % 13 == 12:
            ops = [{'op':'replace','path':'','value':copy.deepcopy(initial)}]
        elif i % 7 == 6:
            bad = [
                ({'op':'remove','path':'/no-such-field'},'INVALID_POINTER'),
                ({'op':'test','path':'/b/~0','value':0},'INVALID_PATCH'),
                ({'op':'move','from':'/b','path':'/b/sub'},'INVALID_PATCH'),
                ({'op':'replace','path':'','value':None},'INVALID_ROOT'),
                ({'op':'add','path':'/b/~2','value':0},'INVALID_POINTER'),
                ({'op':'remove','path':'/a/00'},'INVALID_POINTER'),
            ]
            op,code = rng.choice(bad)
            ops.append(op)
        try:
            result = oracle.apply(state, ops)
            if not isinstance(result,dict):
                raise ValueError('root object')
        except (ValueError, KeyError, IndexError, TypeError):
            assert code is not None, (seed,i,ops)
        else:
            assert code is None, (seed,i,ops)
            state = result
        tests.append({'ops':ops,'code':code,'expected':copy.deepcopy(state)})
    return {'seed':seed,'initial':initial,'tests':tests}

if __name__ == '__main__':
    print(json.dumps(vectors(int(sys.argv[1])),ensure_ascii=False,separators=(',',':')))
