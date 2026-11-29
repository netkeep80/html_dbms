"""Negative structural gate witnesses on real Python coverage and Git refs.
This uses the same collector and classifier as the production builder gate;
only the tiny, deliberately defective test source and its caller differ.
"""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

spec = importlib.util.spec_from_file_location('gate', Path(__file__).with_name('coverage-builder.py'))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

SOURCE = """def f(flag):
    if flag:
        # deletion-only within the parent span
        return 1
    return 0

def g():
    return 7
"""

with TemporaryDirectory(prefix='builder-gate-') as tmp:
    root = Path(tmp)
    repo = root/'repo'
    repo.mkdir()
    cwd = Path.cwd()
    os.chdir(repo)
    try:
        def git(*args):
            return subprocess.check_output(['git', *args], text=True).strip()
        git('init', '-q')
        git('config', 'user.name', 'Builder coverage witness')
        git('config', 'user.email', 'coverage@example.invalid')
        def commit(source):
            (repo/'build.py').write_text(source, encoding='utf8')
            git('add', 'build.py')
            git('commit', '-qm', 'fixture')
            return git('rev-parse', 'HEAD')
        def collect(ref, label, flags=(False, True), call_g=True):
            git('checkout', '-q', '--detach', ref)
            out = root/label
            out.mkdir()
            def exercise(_, b):
                for flag in flags:
                    assert b.f(flag) == int(flag)
                if call_g:
                    assert b.g() == 7
            gate.measure(repo, out, ref, exercise)
            return out
        def check(a, b, expected):
            dest = root/'report.json'
            assert gate.report(a, b, dest) == expected
            report = json.loads(dest.read_text('utf8'))
            assert report['pass'] == expected
            return report
        base = commit(SOURCE)
        old = collect(base, 'base')
        # Both the enclosing branch and its function are genuinely changed.
        head = commit(SOURCE.replace('if flag:', 'if bool(flag):').replace('return 7', 'return 7 + 0'))
        full = collect(head, 'full')
        check(old, full, True)
        missed = collect(head, 'missed', (True,), False)
        report = check(old, missed, False)
        assert any(x['kind'] == 'branches' for x in report['uncoveredChanged'])
        assert any(x['kind'] == 'functions' and x['label'] == 'g' for x in report['uncoveredChanged'])
        # Deleting a comment inside the branch leaves no added executable
        # lines, but the enclosing range no longer maps contiguously.
        deleted = commit(SOURCE.replace('        # deletion-only within the parent span\n', ''))
        incomplete = collect(deleted, 'deleted', (True,))
        report = check(old, incomplete, False)
        assert any(x['kind'] == 'branches' for x in report['uncoveredChanged'])
        assert report['metrics']['functions']['changed']['total'] > 0
        check(old, collect(deleted, 'deleted-full'), True)
        # Reject identity mismatch before classification.
        map_file = full/'builder-map.json'
        saved = map_file.read_text('utf8')
        data = json.loads(saved)
        data['sha256'] = '0'*64
        map_file.write_text(json.dumps(data), encoding='utf8')
        try:
            gate.report(old, full, root/'invalid.json')
        except AssertionError:
            pass
        else:
            raise AssertionError('wrong source hash accepted')
        map_file.write_text(saved, encoding='utf8')
        try:
            gate.report(old, root/'missing', root/'invalid.json')
        except FileNotFoundError:
            pass
        else:
            raise AssertionError('missing map accepted')
        print('N60 PYTHON BUILDER GATE NEGATIVE SELFTEST PASS', flush=True)
    finally:
        os.chdir(cwd)
