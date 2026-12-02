"""Independent CPython lexical cross-check; no writes to BASE."""
import ast
import hashlib
import io
import json
import subprocess
import tokenize
from pathlib import Path

ROOT = Path(__file__).resolve().parent
data = json.loads(subprocess.check_output(['git', 'show', '0b8c6feeec7ae56fc3897df6f31e7e64e4f47235:docs/review-66/r0-comments.json'], text=True, encoding='utf-8'))
base = data['base']
out = []
for file in data['files']:
    if not file['path'].endswith('.py'):
        continue
    raw = subprocess.check_output(['git', 'show', base + ':' + file['path']])
    assert hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\0' + raw).hexdigest() == file['sha']
    source = raw.decode('utf-8')
    lines = source.splitlines(keepends=True)
    actual = []
    for t in tokenize.tokenize(io.BytesIO(raw).readline):
        if t.type != tokenize.COMMENT:
            continue
        line, col = t.start
        prefix = lines[line - 1][:col]
        start = len(''.join(lines[:line - 1]).encode('utf-8')) + len(prefix.encode('utf-8'))
        actual.append((start, start + len(t.string.encode('utf-8')), t.string))
    expected = [(r['startByte'], r['endByte'], r['text']) for r in file['rows']]
    assert actual == expected, (file['path'], actual, expected)
    tree = ast.parse(source, filename=file['path'], type_comments=True)
    docstrings = sum(ast.get_docstring(n, clean=False) is not None for n in ast.walk(tree) if isinstance(n,(ast.Module,ast.ClassDef,ast.FunctionDef,ast.AsyncFunctionDef)))
    out.append({'path': file['path'], 'comments': len(actual), 'docstrings_not_comments': docstrings})
print(json.dumps({'base':base,'files':out,'all_exact':True},ensure_ascii=False,indent=2))
