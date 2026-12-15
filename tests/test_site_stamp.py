"""tools/site_stamp.py: the app's id comes from the app's bytes and each seed has its own
version, so a seed refresh changes neither index.html nor the service worker."""
import json
import pathlib
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / 'tools'))
import site_stamp  # noqa: E402


def _site(root, html=b"<script>const TC_BUILD_ID = '__TC_BUILD_ID__';</script>", sw=b"const CACHE_VERSION = 'tc-app-__BUILD_ID__';", seeds=None):
    site = pathlib.Path(root)
    (site / 'seeds').mkdir(parents=True, exist_ok=True)
    (site / 'index.html').write_bytes(html)
    (site / 'sw.js').write_bytes(sw)
    for name, data in (seeds or {'a.json.gz': b'one', 'b.json.gz': b'two'}).items():
        (site / 'seeds' / name).write_bytes(data)
    return site


def test_seed_refresh_leaves_the_app_untouched():
    with tempfile.TemporaryDirectory() as d1, tempfile.TemporaryDirectory() as d2:
        s1 = _site(d1)
        s2 = _site(d2, seeds={'a.json.gz': b'one', 'b.json.gz': b'CHANGED'})
        id1, id2 = site_stamp.stamp(s1), site_stamp.stamp(s2)
        assert id1 == id2 and len(id1) == 12
        assert (s1 / 'index.html').read_bytes() == (s2 / 'index.html').read_bytes()
        assert (s1 / 'sw.js').read_bytes() == (s2 / 'sw.js').read_bytes()
        assert id1.encode() in (s1 / 'index.html').read_bytes() and b'__TC_BUILD_ID__' not in (s1 / 'index.html').read_bytes()
        assert ('tc-app-' + id1).encode() in (s1 / 'sw.js').read_bytes()
        m1 = json.loads((s1 / 'seeds' / 'manifest.json').read_text())['files']
        m2 = json.loads((s2 / 'seeds' / 'manifest.json').read_text())['files']
        assert m1['a.json.gz'] == m2['a.json.gz'] and m1['b.json.gz'] != m2['b.json.gz']
        assert 'manifest.json' not in m1 and all(len(v) == 12 for v in m1.values())


def test_app_change_changes_the_id():
    with tempfile.TemporaryDirectory() as d1, tempfile.TemporaryDirectory() as d2, tempfile.TemporaryDirectory() as d3:
        base = site_stamp.stamp(_site(d1))
        assert site_stamp.stamp(_site(d2, html=b"<b>new</b><script>const TC_BUILD_ID = '__TC_BUILD_ID__';</script>")) != base
        assert site_stamp.stamp(_site(d3, sw=b"/* new */const CACHE_VERSION = 'tc-app-__BUILD_ID__';")) != base


def test_refuses_a_site_it_cannot_stamp():
    with tempfile.TemporaryDirectory() as d:
        site = _site(d, html=b'<html></html>')
        try:
            site_stamp.stamp(site)
        except SystemExit:
            return
        raise AssertionError('stamped an index.html with no marker')


def test_real_files_carry_the_markers():
    root = pathlib.Path(__file__).resolve().parent.parent
    assert site_stamp.APP_MARK in (root / 'index.html').read_text()
    assert ("tc-app-" + site_stamp.SW_MARK) in (root / 'sw.js').read_text()
    assert 'tools/site_stamp.py _site' in (root / '.github' / 'workflows' / 'pages.yml').read_text()


if __name__ == '__main__':
    for name, fn in list(globals().items()):
        if name.startswith('test_') and callable(fn):
            fn(); print('  PASS:', name)
    print('ALL PASS')
