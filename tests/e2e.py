"""Browser test: serve dist/, open the French page, convert the 2 fixtures (+ CORPUS sample if set) and 1 bad file,
download SVG, DXF, PDF, PNG, JPG and the ZIP and check them (ezdxf, PyMuPDF, Pillow); then the other languages and a
guide page. Usage: python3 build.py && python3 tests/e2e.py   (E2E_URL=https://... tests the live site)"""
import os, sys, threading, http.server, functools, zipfile, tempfile, glob
import ezdxf, pymupdf
http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
from PIL import Image
from playwright.sync_api import sync_playwright
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', 'dist')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=root))
threading.Thread(target=srv.serve_forever, daemon=True).start()
site = os.environ.get('E2E_URL') or f'http://127.0.0.1:{srv.server_address[1]}/'
fx = [os.path.join(here, 'fixtures', f) for f in ('features.lbrn2', 'legacy.lbrn')]
tmp = tempfile.mkdtemp()
bad = os.path.join(tmp, 'broken.lbrn2'); open(bad, 'w').write(open(fx[0], encoding='utf-8').read()[:1500])
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(accept_downloads=True)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(f'{site}fr/')
    assert 'LBRN' in pg.title() and pg.locator('html').get_attribute('lang') == 'fr'
    pg.set_input_files('#pick', fx + [bad])
    pg.wait_for_selector('.file >> nth=2')
    f0, f1, f2 = (pg.locator('.file').nth(i) for i in range(3))
    assert 'Impossible de lire' in f2.inner_text(), f2.inner_text()
    t0 = f0.inner_text()
    assert 'Outline cut' in t0 and 'police : Gill Sans' in t0 and 'Calques masqués non inclus : C05' in t0, t0
    assert f0.locator('svg path').count() == 9 and f0.locator('svg image').count() == 2 and f0.locator('svg text').count() == 1
    assert f0.locator('figure img').count() == 1, 'saved thumbnail shown'
    with pg.expect_download() as d: f0.locator('a', has_text='DXF').click()
    doc = ezdxf.readfile(d.value.path()); assert not doc.audit().has_errors
    assert len([e for e in doc.modelspace() if e.dxftype() == 'POLYLINE']) == 9
    assert {l.dxf.name for l in doc.layers} >= {'Outline_cut', 'C01', 'T1'} and 'C05' not in {l.dxf.name for l in doc.layers}
    with pg.expect_download() as d: f0.locator('a', has_text='SVG').click()
    svg = open(d.value.path(), encoding='utf-8').read(); assert svg.count('<path') == 9 and 'data:image/png;base64' in svg
    assert d.value.suggested_filename == 'features.svg'
    with pg.expect_download() as d: f0.locator('a', has_text='PDF').click()
    pdoc = pymupdf.open(d.value.path()); assert len(pdoc[0].get_drawings()) >= 9
    with pg.expect_download() as d: f0.locator('button.png').click()
    im = Image.open(d.value.path()); assert im.format == 'PNG' and round(im.info['dpi'][0]) == 300 and im.mode == 'RGBA', im.info
    px = im.convert('RGBA').getdata(); assert any(r > 150 and g < 80 and b_ < 80 and a > 200 for r, g, b_, a in px), 'red image drawn'
    with pg.expect_download() as d: f0.locator('button.jpg').click()
    im = Image.open(d.value.path()); assert im.format == 'JPEG' and im.info.get('dpi') == (300, 300)
    # options: hidden layers, black lines
    pg.check('#hidden'); pg.wait_for_timeout(200)
    f0 = pg.locator('.file').nth(0); assert f0.locator('svg path').count() == 10
    pg.check('#black'); pg.wait_for_timeout(200)
    with pg.expect_download() as d: pg.locator('.file').nth(0).locator('a', has_text='SVG').click()
    s2 = open(d.value.path(), encoding='utf-8').read(); assert '#0000ff' not in s2 and 'data-layer="5"' in s2
    with pg.expect_download() as d: pg.click('#all')
    z = zipfile.ZipFile(d.value.path()); names = sorted(z.namelist()); assert z.testzip() is None
    assert names == ['features.dxf', 'features.pdf', 'features.svg', 'legacy.dxf', 'legacy.pdf', 'legacy.svg'], names
    # real public files, if downloaded (sh tests/fetch_corpus.sh)
    corpus = sorted(glob.glob(os.path.join(os.environ.get('CORPUS', '/nonexistent'), '*')))[:12]
    if corpus:
        pg.reload(); pg.set_input_files('#pick', corpus); pg.wait_for_selector(f'.file >> nth={len(corpus) - 1}')
        assert pg.locator('.file .err').count() == 0, pg.locator('.file .err').first.inner_text()
    pg.goto(site); assert pg.locator('html').get_attribute('lang') == 'en'
    for l in ('de', 'nl', 'es', 'it', 'pt'): pg.goto(f'{site}{l}/'); assert 'LightBurn' in pg.locator('h1').inner_text()
    pg.goto(f'{site}de/lbrn2-in-dxf-umwandeln/'); assert 'DXF' in pg.locator('h1').inner_text() and pg.locator('#pick').count() == 1
    pg.set_input_files('#pick', fx[:1]); pg.wait_for_selector('.file svg')
    with pg.expect_download() as d: pg.locator('.file a[download$=".dxf"]').first.click()
    assert open(d.value.path()).read().startswith('0\r\nSECTION') or open(d.value.path(), newline='').read().startswith('0\r\nSECTION')
    pg.goto(site); assert pg.locator('footer nav.guides a').count() == 5
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.goto(f'{site}fr/')
    pg.set_input_files('#pick', fx[:1]); pg.wait_for_selector('.file svg')
    os.makedirs(os.path.join(here, '..', 'docs'), exist_ok=True)
    pg.screenshot(path=os.path.join(here, '..', 'docs', 'screenshot-mobile-fr.png'), full_page=False)
    b.close()
assert not errors, errors
print('e2e ok')
