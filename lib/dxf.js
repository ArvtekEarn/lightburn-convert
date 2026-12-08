// DXF writer: R12 (AC1009) ASCII, millimetres, the version every laser, cutter and CNC program reads. One DXF layer per
// LightBurn layer (same name, nearest AutoCAD colour). Curves are flattened to polylines within `tolerance` mm.
// DXF has y up: y is mirrored about the top of the design so nothing goes negative. Images and text without saved
// outlines are not in the DXF (the page lists them). flattenCubic()/polylines() come from studio3-convert.
/** Flatten one cubic Bézier into points (excluding the start) within tol mm, by recursive subdivision. */
function flattenCubic(p0, p1, p2, p3, tol, out, depth = 0) {
  // flatness: max distance of control points to the chord
  const dx = p3[0] - p0[0], dy = p3[1] - p0[1];
  const len = Math.hypot(dx, dy);
  const dist = (p) => len < 1e-9 ? Math.hypot(p[0] - p0[0], p[1] - p0[1]) : Math.abs((p[0] - p0[0]) * dy - (p[1] - p0[1]) * dx) / len;
  if (depth >= 16 || Math.max(dist(p1), dist(p2)) <= tol) { out.push(p3); return; }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p3), d = mid(a, b), e = mid(b, c), m = mid(d, e);
  flattenCubic(p0, a, d, m, tol, out, depth + 1);
  flattenCubic(m, e, c, p3, tol, out, depth + 1);
}

/** Polylines (arrays of [x, y] in page mm, y down) for a parsed path. */
export function polylines(path, tol = 0.01) {
  const lines = [];
  for (const sp of path.subpaths) {
    const pts = sp.points;
    if (!pts.length) continue;
    const out = [[pts[0].x, pts[0].y]];
    const seg = (a, b) => {
      if (!a.out && !b.in) { out.push([b.x, b.y]); return; }
      const c1 = a.out ? [a.x + a.out[0], a.y + a.out[1]] : [a.x, a.y];
      const c2 = b.in ? [b.x + b.in[0], b.y + b.in[1]] : [b.x, b.y];
      flattenCubic([a.x, a.y], c1, c2, [b.x, b.y], tol, out);
    };
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
    if (sp.closed && pts.length > 1) {
      seg(pts[pts.length - 1], pts[0]);
      out.pop(); // closing point equals the first; the closed flag draws that edge
    }
    lines.push({ closed: sp.closed && out.length > 1, points: out });
  }
  return lines;
}

const num = (n) => {
  const s = (+n.toFixed(4)).toString();
  return s === '-0' ? '0' : s;
};

// nearest of the 9 basic AutoCAD colours (1 red, 2 yellow, 3 green, 4 cyan, 5 blue, 6 magenta, 7 black/white, 8, 9 greys)
const ACI = [[1, 255, 0, 0], [2, 255, 255, 0], [3, 0, 255, 0], [4, 0, 255, 255], [5, 0, 0, 255], [6, 255, 0, 255],
  [7, 0, 0, 0], [8, 128, 128, 128], [9, 192, 192, 192]];
export function aci(hex) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  let best = 7, bd = Infinity;
  for (const [i, R, G, B] of ACI) { const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
const lname = (s) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 31) || 'LAYER';

/**
 * @param {ReturnType<import('./lbrn.js').parseLightBurn>} doc
 * @param {{ tolerance?: number, layers?: Set<number>|null }} [opts]
 */
export function toDxf(doc, opts = {}) {
  const tol = opts.tolerance ?? 0.01;
  const sel = opts.layers ?? null;
  const shapes = doc.shapes.filter((s) => !sel || sel.has(s.layer));
  const all = shapes.map((s) => polylines(s.path, tol));
  let flipY = -Infinity;
  for (const ls of all) for (const l of ls) for (const p of l.points) flipY = Math.max(flipY, p[1]);
  if (!Number.isFinite(flipY)) flipY = 0;
  const names = new Map(), used = new Set();
  for (const L of doc.layers) {
    let n = lname(L.name), i = 2;
    while (used.has(n.toUpperCase())) n = `${lname(L.name).slice(0, 28)}_${i++}`;
    used.add(n.toUpperCase()); names.set(L.index, { n, c: aci(L.color) });
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const body = [];
  const g = (code, value) => body.push(String(code), String(value));
  shapes.forEach((s, k) => {
    const layer = names.get(s.layer)?.n ?? '0';
    for (const l of all[k]) {
      if (l.points.length < 2) continue;
      g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, l.closed ? 1 : 0);
      for (const [x, y0] of l.points) {
        const y = flipY - y0;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        g(0, 'VERTEX'); g(8, layer); g(10, num(x)); g(20, num(y)); g(30, 0);
      }
      g(0, 'SEQEND'); g(8, layer);
    }
  });
  if (!Number.isFinite(minX)) { minX = minY = 0; maxX = maxY = 1; }
  const layerTable = [...names.values()].filter((v, i) => !sel || sel.has([...names.keys()][i]));
  const head = [
    0, 'SECTION', 2, 'HEADER',
    9, '$ACADVER', 1, 'AC1009',
    9, '$INSBASE', 10, 0, 20, 0, 30, 0,
    9, '$EXTMIN', 10, num(minX), 20, num(minY), 30, 0,
    9, '$EXTMAX', 10, num(maxX), 20, num(maxY), 30, 0,
    9, '$MEASUREMENT', 70, 1,
    9, '$INSUNITS', 70, 4,
    0, 'ENDSEC',
    0, 'SECTION', 2, 'TABLES',
    0, 'TABLE', 2, 'LTYPE', 70, 1,
    0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0,
    0, 'ENDTAB',
    0, 'TABLE', 2, 'LAYER', 70, layerTable.length + 1,
    0, 'LAYER', 2, '0', 70, 0, 62, 7, 6, 'CONTINUOUS',
    ...layerTable.flatMap(({ n, c }) => [0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS']),
    0, 'ENDTAB',
    0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES',
  ].map(String);
  return [...head, ...body, '0', 'ENDSEC', '0', 'EOF', ''].join('\r\n');
}
