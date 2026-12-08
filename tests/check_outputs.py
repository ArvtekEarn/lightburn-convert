"""Check converted files in a folder (made by tests/dump.mjs): every DXF passes ezdxf's audit and has as many polylines
as the SVG has subpaths; every PDF opens in PyMuPDF with a page the size of the SVG; and, where LightBurn saved a
thumbnail, our drawing matches it: both are reduced to ink masks cropped to their ink, scaled to 128 px and compared
(share of thumbnail ink within 3 px of ours and the reverse). Usage: python3 tests/check_outputs.py DIR [--min 0.8]"""
import sys, os, glob, re, io
import ezdxf, pymupdf, numpy as np
from PIL import Image, ImageFilter
d = sys.argv[1]; MIN = float(sys.argv[sys.argv.index('--min') + 1]) if '--min' in sys.argv else 0.8
def mask(img):
    a = np.asarray(img.convert('LA'), dtype=np.float32)
    ink = (a[..., 1] > 40) & (a[..., 0] < 200)
    ys, xs = np.nonzero(ink)
    if not len(xs): return None
    crop = ink[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    im = Image.fromarray((crop * 255).astype(np.uint8))
    s = 128 / max(im.size); im = im.resize((max(1, round(im.size[0] * s)), max(1, round(im.size[1] * s))), Image.BOX)
    return np.asarray(im) > 20
def score(a, b):
    if a is None or b is None: return None
    H, W = max(a.shape[0], b.shape[0]), max(a.shape[1], b.shape[1])
    pad = lambda m: np.pad(m, ((0, H - m.shape[0]), (0, W - m.shape[1])))
    a, b = pad(a), pad(b)
    dil = lambda m: np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
    return min((a & dil(b)).sum() / max(1, a.sum()), (b & dil(a)).sum() / max(1, b.sum()))
known = {l.split()[0] for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'thumb_known.txt')) if l.strip() and not l.startswith('#')}
bad = []; scores = []
for svg in sorted(glob.glob(os.path.join(d, '*.svg'))):
    base = svg[:-4]; s = open(svg, encoding='utf-8').read()
    ds = ' '.join(re.findall(r'<path d="([^"]*)"', s))
    n_sub = len(re.findall(r'M[-\d.e]+ [-\d.e]+(?=[LCZ])', ds))  # subpaths with at least one segment
    doc = ezdxf.readfile(base + '.dxf')
    if doc.audit().has_errors: bad.append((svg, 'dxf audit'))
    n_pl = len([e for e in doc.modelspace() if e.dxftype() == 'POLYLINE'])
    if n_pl != n_sub: bad.append((svg, f'dxf {n_pl} polylines vs {n_sub} subpaths'))
    pdf = pymupdf.open(base + '.pdf'); w_mm = float(re.search(r'width="([\d.]+)mm"', s).group(1))
    if abs(pdf[0].rect.width / 72 * 25.4 - w_mm) > 0.01: bad.append((svg, 'pdf size'))
    th = base + '.thumb.png'
    if os.path.exists(th) and '<image' not in s and '<text' not in s:
        pix = pdf[0].get_pixmap(dpi=max(1, int(min(150, 72 * 1500 / max(pdf[0].rect.width, pdf[0].rect.height, 1)))), alpha=True)
        ours = Image.open(io.BytesIO(pix.tobytes('png')))
        sc = score(mask(Image.open(th)), mask(ours))
        if sc is not None:
            scores.append((sc, os.path.basename(svg)))
            if sc < MIN and os.path.basename(base) not in known: bad.append((svg, f'thumbnail match {sc:.2f}'))
for b in bad: print('FAIL', *b)
if scores:
    v = sorted(x for x, _ in scores)
    print(f'thumbnail match on {len(v)} files: min {v[0]:.2f}, median {v[len(v)//2]:.2f}; below {MIN}: {sum(x < MIN for x in v)} (known stale thumbnails: tests/thumb_known.txt)')
    for sc, n in sorted(scores)[:8]: print(f'  {sc:.2f} {n}')
print('outputs', 'ok' if not bad else 'FAILED', len(glob.glob(os.path.join(d, '*.svg'))), 'files')
sys.exit(1 if bad else 0)
