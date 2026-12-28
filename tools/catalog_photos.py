"""Attach selected front image revisions and English labels by exact OFF barcode."""
import hashlib
import json
import re
import sys
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

catalog = Path(__file__).resolve().parents[1] / 'catalog'
manifest = json.loads((catalog / 'stores.json').read_text())
paths = sorted((catalog / 'data').glob('*.json'))
codes = pa.array(sorted({row[4] for path in paths for row in json.loads(path.read_text()) if row[4]}))
lookup = {}
columns = ['code', 'images.list.element.key', 'images.list.element.rev', 'product_name']
for batch in pq.ParquetFile(sys.argv[1]).iter_batches(batch_size=65536, columns=columns, use_threads=False):
    for item in batch.filter(pc.is_in(batch.column('code'), value_set=codes)).to_pylist():
        images = {v['key'][6:]: v['rev'] for v in item['images'] or []
                  if v['rev'] and re.fullmatch('front_[a-z]{2}', v['key'] or '')}
        names = {n['lang']: ' '.join((n['text'] or '').split()) for n in item['product_name'] or []}
        lookup[item['code']] = images, names.get('en', '')[:150]
total = localized = 0
for path in paths:
    rows = json.loads(path.read_text())
    for row in rows:
        images, english = lookup.get(row[4], ({}, ''))
        rev = next((f'{lang}.{images[lang]}' for lang in (path.stem[:2], 'en', *images) if lang in images), '')
        del row[9:]
        if not (rev or english):
            continue
        if len(row) == 8:
            row.append(False)
        row.append(rev)
        total += bool(rev)
        if english and english != row[0]:
            row.append(english)
            localized += 1
    path.write_text('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows) + '\n]\n')
    manifest[path.stem]['hash'] = hashlib.sha256(path.read_bytes()).hexdigest()[:12]
(catalog / 'stores.json').write_text(json.dumps(manifest, ensure_ascii=False, separators=(',', ':')) + '\n')
print(total, 'front photos,', localized, 'English labels')
