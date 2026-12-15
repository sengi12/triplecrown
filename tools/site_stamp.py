#!/usr/bin/env python3
"""Stamp a Pages artifact so a data refresh does not invalidate the app, and vice versa.

The site deploys a dozen times a day in season, nearly always for a seed refresh. Stamping
the commit id into index.html and the service worker made every one of those a new app: a
1.3MB page to download again, every cached seed thrown away. Instead:

  * the APP id is a hash of what the app is made of (index.html and sw.js as built). A
    seed-only deploy leaves both files byte-identical, so the browser's revalidation is a
    304 and the service worker is not replaced.
  * every seed gets its own version: seeds/manifest.json maps each file to a hash of its
    bytes. The app reads the (tiny, never cached) manifest first and asks for
    `file?v=<hash>`, so an unchanged seed is served from the device and a changed one can
    never be served stale.

Usage: python3 tools/site_stamp.py _site   (after index.html, sw.js and seeds/ are in place)
"""
import hashlib
import json
import pathlib
import sys

APP_MARK, SW_MARK = '__TC_BUILD_ID__', '__BUILD_ID__'


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:12]


def seed_manifest(seeds_dir: pathlib.Path) -> dict:
    files = {p.name: _sha(p.read_bytes()) for p in sorted(seeds_dir.glob('*')) if p.is_file() and p.name != 'manifest.json'}
    return {'v': 1, 'files': files}


def app_id(index_html: bytes, sw_js: bytes) -> str:
    return _sha(index_html + b'\0' + sw_js)


def stamp(site: pathlib.Path) -> str:
    index, sw, seeds = site / 'index.html', site / 'sw.js', site / 'seeds'
    html, worker = index.read_bytes(), sw.read_bytes()
    if APP_MARK.encode() not in html:
        raise SystemExit(f'{index}: {APP_MARK} not found — already stamped, or the build changed')
    if SW_MARK.encode() not in worker:
        raise SystemExit(f'{sw}: {SW_MARK} not found')
    ident = app_id(html, worker)
    index.write_bytes(html.replace(APP_MARK.encode(), ident.encode()))
    sw.write_bytes(worker.replace(SW_MARK.encode(), ident.encode()))
    if seeds.is_dir():
        (seeds / 'manifest.json').write_text(json.dumps(seed_manifest(seeds), separators=(',', ':'), sort_keys=True) + '\n')
    return ident


if __name__ == '__main__':
    print('app id', stamp(pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '_site')))
