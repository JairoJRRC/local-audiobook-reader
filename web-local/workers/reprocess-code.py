"""Regenerate code presentation locally while keeping stable audio/annotation anchors."""
import argparse
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile

import pymupdf
from pdf_layout import extract, save

SPACE = re.compile(r'\s+')
def source_text(block):
    return block.get('sourceMarker', '') + block['text']


def without_space(text):
    return SPACE.sub('', text)


def ranges(blocks):
    end = 0
    for i, block in enumerate(blocks):
        start = end
        end += len(without_space(source_text(block)))
        if end > start:
            yield start, end, i, block


def render_codes(legacy, repaired, stored):
    # Refuse to guess which cached translated text to hide.
    if len(legacy) != len(stored) or any(
        a['kind'] != b['kind'] or (a['kind'] == 'code' and a['text'] != b['text'])
        for a, b in zip(legacy, stored)
    ):
        raise ValueError('la estructura anterior no coincide con los bloques guardados')
    if ''.join(without_space(source_text(b)) for b in legacy) != ''.join(without_space(source_text(b)) for b in repaired):
        raise ValueError('cambió el orden del contenido al extraer el código')
    for block in stored:
        block.pop('renderText', None)
        block.pop('hideInReader', None)
        block.pop('renderKind', None)
    old_ranges = list(ranges(legacy))
    for start, end, _, block in ranges(repaired):
        if block['kind'] != 'code':
            continue
        hits = [(a, b, i, v) for a, b, i, v in old_ranges if b > start and a < end]
        if not hits or hits[0][0] != start or hits[-1][1] != end:
            raise ValueError('un fragmento de código comparte bloque con texto')
        if any(v['kind'] not in ('code', 'paragraph', 'ordered') for _, _, _, v in hits):
            raise ValueError('no se puede separar código de texto sin revisar')
        first = stored[hits[0][2]]
        first['renderText'] = block['text']
        if first['kind'] != 'code':
            first['renderKind'] = 'code'
        for _, _, i, _ in hits[1:]:
            stored[i]['hideInReader'] = True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    folder = args.folder.resolve()
    failures, writes = {}, {}
    with pymupdf.open(folder/'original.pdf') as pdf:
        for n, page in enumerate(pdf, 1):
            legacy = extract(page, folder, n, render_figures=False, preserve_code=False, mark_lists=True)
            repaired = extract(page, folder, n, render_figures=False, mark_lists=True)
            if not any(b['kind'] == 'code' for b in legacy+repaired):
                continue
            file = folder/f'p{n}.json'
            try:
                data = json.loads(file.read_bytes())
                render_codes(legacy, repaired, data['blocks'])
                if n == 25 and any(v['kind'] == 'code' and '"trends"' in v['text'] for v in legacy):
                    parsed = json.loads(next(b['renderText'] for b in data['blocks'] if '"trends"' in b.get('renderText', '')))
                    assert len(parsed['trends']) == 2
                writes[n] = data
            except (ValueError, OSError, AssertionError, KeyError, StopIteration) as e:
                failures[n] = str(e)
    print(json.dumps({'paginas_validadas': list(writes), 'pendientes': failures}, ensure_ascii=False))
    if args.apply and writes:
        backup = Path(tempfile.mkdtemp(prefix='respaldo-codigo-', dir=folder))
        for n, data in writes.items():
            file = folder/f'p{n}.json'
            shutil.copy2(file, backup/file.name)
            assert len(data['blocks']) == len(json.loads(file.read_bytes())['blocks'])
            save(file, data)
        print(f'Publicadas y respaldadas: {len(writes)}', flush=True)
    return bool(failures)


if __name__ == '__main__':
    sys.exit(main())
