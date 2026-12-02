"""Produce a standalone HTML container from readable sources.

No protocol encoding/serialization, encryption, or runtime JS is changed by this builder.
"""
from html import escape
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / 'src'
DIST = ROOT / 'dist'
SCRIPTS = {'/* CORE_JS */': 'core.js', '/* APP_JS */': 'app.js'}
HELP_MARKER = '<!-- ARCHITECTURE_TEXT -->'


def html_script_safe(code):
    """Prevent HTML tokenizer from ending a raw-text script element early.

    JavaScript's escaped slash has the same value inside strings and template
    literals.
    """
    return re.sub(r'</script(?=[\s/>])', lambda m: '<\\/'+m.group(0)[2:], code, flags=re.I)



def replace_once(source, marker, value):
    if source.count(marker) != 1:
        raise ValueError('Expected exactly one marker: ' + marker)
    return source.replace(marker, value)


def literal(text):
    """Многострочный JS template literal, сохраняющий исходный текст как значение."""
    return '\x60' + text.replace('\\', '\\\\').replace('\x60', '\\\x60').replace('\x24{', '\\\x24{') + '\x60'


def compile_sources():
    """Один ограниченный модульный стык; никакого произвольного JS-компилятора."""
    read = lambda name: (SOURCE / name).read_text(encoding='utf-8')
    core = read('core.js')
    browser = read('browser-core.js')
    # Явно поддерживаем только фактическую форму двух модулей: один завершающий
    # export списка имён и один import этого подмножества. При смене формы отказ.
    exports = re.search(r'^export \{([A-Za-z0-9_,]+)\};\n?\Z', core, re.M)
    imports = re.search(r"^import \{([A-Za-z0-9_,]+)\} from '\./core\.js';\n", browser, re.M)
    if not exports or not imports or not set(imports[1].split(',')) <= set(exports[1].split(',')):
        raise ValueError('Unsupported core module boundary')
    body = core[:exports.start()]
    surface = browser[:imports.start()] + browser[imports.end():]
    core = "(function(){\n'use strict';\n" + body + surface + "\n})();"
    sandbox = replace_once(read('sandbox.html'), '/* SANDBOX_JS */', read('sandbox.js').rstrip('\n'))
    app = replace_once(read('app.js'), "'/* SANDBOX_DOCUMENT */'", literal(sandbox))
    app = replace_once(app, '/* JSON_EDITOR */', read('json-editor.js').rstrip('\n'))
    architecture = (SOURCE / 'architecture.txt').read_bytes().decode('utf-8') + '\nЛИЦЕНЗИЯ (оригинал):\n' + (ROOT / 'LICENSE').read_bytes().decode('utf-8')
    if re.search(r'[\x00\r]', architecture):
        raise ValueError('Invalid help text NUL or CR')
    return {'template': read('index.html'), 'app.js': app.strip(), 'core.js': core.strip(), 'help': escape(architecture, quote=False)}


def sources(compiled):
    html = compiled['template']
    for marker, name in SCRIPTS.items():
        code = compiled[name]
        code = html_script_safe(code)
        if html.count(marker) != 1:
            raise ValueError(f'{name}: expected exactly one insertion marker')
        html = html.replace(marker, code)
    return html


def build():
    compiled = compile_sources()
    html = sources(compiled)
    if any(marker in html for marker in SCRIPTS):
        raise ValueError('Unexpanded source marker')
    html = replace_once(html, HELP_MARKER, compiled['help'])
    DIST.mkdir(exist_ok=True)
    (DIST / 'html_dbms.html').write_text(html, encoding='utf-8')
    print('Built HTML', len(html.encode('utf-8')), 'bytes')


if __name__ == '__main__':
    build()
