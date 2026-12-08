// LightBurn project reader (.lbrn = FormatVersion 0, .lbrn2 = FormatVersion 1). Both are XML. Output: shapes as paths in
// millimetres, y pointing down (LightBurn is y-up), grouped by layer, plus embedded images and the saved thumbnail.
// Format knowledge: public files (tests/corpus.txt) and the MIT parsers lbrnts (tscircuit) and OpenBurn. Notes on
// what was found by reading files, not documented by LightBurn:
// - Rect / Ellipse / Polygon / Bitmap are centred on the origin of their XForm "a b c d e f".
// - .lbrn2 vertex lists: "V<x> <y>" then optional c0x/c0y (out handle), c1x/c1y (in handle); a coordinate equal to 0
//   is left out, and the handle (1, 0) (written "c0x1") means "no handle". Legacy .lbrn writes the same as attributes.
// - Primitives: "L<i> <j>" line, "B<i> <j>" cubic Bézier (handles c0 of i, c1 of j), or "LineClosed"/"LineOpen".
// - VertID / PrimID: a path may reuse the vertex list or primitive list of an earlier path with the same id.
// - Polygon: N corners on an Rx × Ry ellipse, the first one straight up (checked against saved thumbnails).
// - Text: the letter outlines are in <BackupPath>, in the text's own frame: placed with the Text's XForm. (The XForm
//   inside BackupPath is usually the same; where it differs, the saved thumbnail follows the Text's XForm.)
// - MirrorX / MirrorY: the machine origin corner; applied so the drawing looks as LightBurn shows it.
// - Bitmap copies have no Data; they reuse the last image with the same SourceHash.
import { parseXml, child, childrenNamed, XmlError } from './xml.js';

export class LbrnError extends Error {}

// LightBurn's 30 layer colours C00…C29 and the tool layers T1, T2 (approximate: taken from screenshots).
export const PALETTE = ['#000000', '#0000ff', '#ff0000', '#00e000', '#d0d000', '#ff8000', '#00e0e0', '#ff00ff',
  '#b4b4b4', '#0000a0', '#a00000', '#00a000', '#a0a000', '#c08000', '#00a0ff', '#a000a0', '#808080', '#7d87b9',
  '#bb7784', '#4a6fe3', '#d33f6a', '#8cd78c', '#f0b98d', '#f6c4e1', '#fa9ed4', '#500a78', '#b45a00', '#004754',
  '#86fa88', '#ffdb66', '#f36926', '#0c96d9'];
export const layerColor = (i) => PALETTE[i] ?? '#000000';
const layerName = (i) => (i === 30 ? 'T1' : i === 31 ? 'T2' : `C${String(i).padStart(2, '0')}`);

const NUM = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const num = (s, dflt = 0) => {
  if (s == null || s === '') return dflt;
  if (!NUM.test(String(s).trim())) throw new LbrnError(`not a number: "${String(s).slice(0, 20)}"`);
  return +s;
};
const IDENT = [1, 0, 0, 1, 0, 0];
function xform(el) {
  const x = child(el, 'XForm');
  if (!x) return IDENT;
  const v = x.text.trim().split(/\s+/).map((s) => num(s));
  if (v.length !== 6) throw new LbrnError('bad XForm');
  return v;
}
const mul = (p, l) => [p[0] * l[0] + p[2] * l[1], p[1] * l[0] + p[3] * l[1], p[0] * l[2] + p[2] * l[3],
  p[1] * l[2] + p[3] * l[3], p[0] * l[4] + p[2] * l[5] + p[4], p[1] * l[4] + p[3] * l[5] + p[5]];
// to page space: y down
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], -(m[1] * x + m[3] * y + m[5])];

// ---- vertices and primitives -------------------------------------------------------------------------------------
const handle = (x, y) => (x == null && y == null ? null : ((x ?? 0) === 1 && (y ?? 0) === 0 ? null : [x ?? 0, y ?? 0]));

export function parseVertString(s) {
  const out = [];
  const parts = s.split('V');
  if (parts[0].trim()) throw new LbrnError('bad vertex list');
  for (let k = 1; k < parts.length; k++) {
    const m = /^\s*([-+\d.eE]+)\s+([-+\d.eE]+)((?:\s*c[01][xy][-+\d.eE]+|\s*[A-Za-z])*)\s*$/.exec(parts[k]);
    if (!m) throw new LbrnError(`bad vertex "V${parts[k].slice(0, 30)}"`);
    const c = {};
    for (const t of m[3].matchAll(/(c[01][xy])([-+\d.eE]+)/g)) c[t[1]] = num(t[2]);
    out.push({ x: num(m[1]), y: num(m[2]), c0: handle(c.c0x, c.c0y), c1: handle(c.c1x, c.c1y) });
  }
  return out;
}

function parsePrimString(s) {
  const t = s.trim();
  if (t === '') return null;
  if (/^LineClosed$/i.test(t)) return { kind: 'closed' };
  if (/^LineOpen$/i.test(t)) return { kind: 'open' };
  const list = [];
  const re = /([LB])\s*(\d+)\s+(\d+)/y;
  let i = 0;
  while (i < t.length) {
    re.lastIndex = i;
    const m = re.exec(t);
    if (!m) throw new LbrnError(`bad primitive list near "${t.slice(i, i + 20)}"`);
    list.push({ bez: m[1] === 'B', a: +m[2], b: +m[3] });
    i = re.lastIndex;
    while (i < t.length && /\s/.test(t[i])) i++;
  }
  return { kind: 'list', list };
}

/** Vertex + primitive lists of a Path (or BackupPath) element, resolving shared VertID / PrimID. */
function pathLists(el, ctx) {
  let verts = null, prims = null;
  const vl = child(el, 'VertList'), pl = child(el, 'PrimList');
  if (vl) {
    const vs = childrenNamed(vl, 'Vert');
    verts = vs.length ? vs.map((v) => ({ x: num(v.attrs.x ?? v.attrs.vx), y: num(v.attrs.y ?? v.attrs.vy), c0: null, c1: null }))
      : parseVertString(vl.text);
  } else if (childrenNamed(el, 'V').length) {
    verts = childrenNamed(el, 'V').map((v) => ({
      x: num(v.attrs.vx), y: num(v.attrs.vy),
      c0: handle(v.attrs.c0x != null ? num(v.attrs.c0x) : null, v.attrs.c0y != null ? num(v.attrs.c0y) : null),
      c1: handle(v.attrs.c1x != null ? num(v.attrs.c1x) : null, v.attrs.c1y != null ? num(v.attrs.c1y) : null),
    }));
  }
  if (pl) {
    const ps = childrenNamed(pl, 'Prim');
    prims = ps.length ? { kind: 'list', list: ps.map((p, i) => ({ bez: p.attrs.type === '1', a: i, b: (i + 1) % ps.length })) }
      : parsePrimString(pl.text);
  } else if (childrenNamed(el, 'P').length) {
    prims = { kind: 'list', list: childrenNamed(el, 'P').map((p) => ({ bez: /^B/i.test(p.attrs.T ?? 'L'), a: num(p.attrs.p0), b: num(p.attrs.p1) })) };
  }
  const vid = el.attrs.VertID, pid = el.attrs.PrimID;
  if (verts) { if (vid != null) ctx.verts.set(vid, verts); }
  else if (vid != null) verts = ctx.verts.get(vid) ?? null;
  if (prims) { if (pid != null) ctx.prims.set(pid, prims); }
  else if (pid != null) prims = ctx.prims.get(pid) ?? null;
  if (!verts) return null;
  return { verts, prims: prims ?? { kind: 'closed' } };
}

/** Build page-space subpaths ({points:[{x,y,in?,out?}], closed}) from lists and a matrix. */
function buildSubpaths(verts, prims, m) {
  let list;
  if (prims.kind === 'list') list = prims.list;
  else {
    list = [];
    for (let i = 0; i + 1 < verts.length; i++) list.push({ bez: false, a: i, b: i + 1 });
    if (prims.kind === 'closed' && verts.length > 2) list.push({ bez: false, a: verts.length - 1, b: 0 });
  }
  const P = verts.map((v) => ap(m, v.x, v.y));
  const subs = [];
  let cur = null, last = -1, first = -1;
  const finish = () => {
    if (!cur) return;
    if (cur.points.length > 1 && last === first) {
      // closing segment back to the first point: keep its handles on (last point → first point)
      const end = cur.points.pop();
      cur.points[0].in = end.in;
      cur.closed = true;
    }
    subs.push(cur); cur = null;
  };
  for (const pr of list) {
    const a = verts[pr.a], b = verts[pr.b];
    if (!a || !b) throw new LbrnError(`primitive refers to vertex ${a ? pr.b : pr.a} of ${verts.length}`);
    if (!cur || pr.a !== last) { finish(); cur = { points: [{ x: P[pr.a][0], y: P[pr.a][1] }], closed: false }; first = pr.a; }
    const pa = cur.points[cur.points.length - 1];
    const pb = { x: P[pr.b][0], y: P[pr.b][1] };
    if (pr.bez && (a.c0 || b.c1)) {
      const c0 = a.c0 ? ap(m, a.c0[0], a.c0[1]) : P[pr.a];
      const c1 = b.c1 ? ap(m, b.c1[0], b.c1[1]) : P[pr.b];
      pa.out = [c0[0] - pa.x, c0[1] - pa.y];
      pb.in = [c1[0] - pb.x, c1[1] - pb.y];
    }
    cur.points.push(pb);
    last = pr.b;
  }
  finish();
  if (!list.length && verts.length === 1) subs.push({ points: [{ x: P[0][0], y: P[0][1] }], closed: false });
  return subs;
}

// ---- primitive shapes ---------------------------------------------------------------------------------------------
const K = 0.5522847498;
function rectSubpath(w, h, r, m) {
  // Counter-clockwise in LightBurn space, starting on the bottom side; rounded corners as quarter-circle Béziers.
  const x = w / 2, y = h / 2;
  r = Math.max(0, Math.min(r, x, y));
  if (r < 1e-9) return buildSubpaths([[-x, -y], [x, -y], [x, y], [-x, y]].map(([a, b]) => ({ x: a, y: b, c0: null, c1: null })), { kind: 'closed' }, m);
  const k = r * K;
  const V = [
    { x: -x + r, y: -y, c0: null, c1: [-x + r - k, -y] }, { x: x - r, y: -y, c0: [x - r + k, -y], c1: null },
    { x: x, y: -y + r, c0: null, c1: [x, -y + r - k] }, { x: x, y: y - r, c0: [x, y - r + k], c1: null },
    { x: x - r, y: y, c0: null, c1: [x - r + k, y] }, { x: -x + r, y: y, c0: [-x + r - k, y], c1: null },
    { x: -x, y: y - r, c0: null, c1: [-x, y - r + k] }, { x: -x, y: -y + r, c0: [-x, -y + r - k], c1: null },
  ];
  const L = [];
  for (let i = 0; i < 8; i++) L.push({ bez: i % 2 === 1, a: i, b: (i + 1) % 8 });
  return buildSubpaths(V, { kind: 'list', list: L }, m);
}

function ellipseSubpath(rx, ry, m) {
  const kx = rx * K, ky = ry * K;
  const V = [
    { x: rx, y: 0, c0: [rx, ky], c1: [rx, -ky] }, { x: 0, y: ry, c0: [-kx, ry], c1: [kx, ry] },
    { x: -rx, y: 0, c0: [-rx, -ky], c1: [-rx, ky] }, { x: 0, y: -ry, c0: [kx, -ry], c1: [-kx, -ry] },
  ];
  return buildSubpaths(V, { kind: 'list', list: [0, 1, 2, 3].map((i) => ({ bez: true, a: i, b: (i + 1) % 4 })) }, m);
}

function polygonSubpath(rx, ry, n, m) {
  n = Math.round(n);
  if (!(n >= 3 && n <= 1000)) throw new LbrnError(`polygon with ${n} sides`);
  const V = [];
  for (let i = 0; i < n; i++) { const t = Math.PI / 2 + (2 * Math.PI * i) / n; V.push({ x: rx * Math.cos(t), y: ry * Math.sin(t), c0: null, c1: null }); }
  return buildSubpaths(V, { kind: 'closed' }, m);
}

// ---- document -----------------------------------------------------------------------------------------------------
function b64bytes(s) {
  const clean = s.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw new LbrnError('bad base64 data');
  if (typeof atob === 'function') { const bin = atob(clean); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}
function imageMime(b) {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  return null;
}

/**
 * @param {Uint8Array|string} input file bytes or text
 * @returns {{formatVersion:number, appVersion:string, layers:{index:number,name:string,type:string,color:string,hidden:boolean,output:boolean,used:number}[],
 *   shapes:{layer:number, kind:string, path:{subpaths:any[]}}[], images:{layer:number, mime:string, data:Uint8Array, m:number[], w:number, h:number}[],
 *   texts:{layer:number, str:string, font:string, h:number, m:number[], align:number, valign:number}[],
 *   thumbnail:Uint8Array|null, warnings:string[], notes:string}}
 */
export function parseLightBurn(input) {
  let text = input;
  if (typeof input !== 'string') {
    const b = input;
    if (b.length >= 2 && ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0x1f && b[1] === 0x8b))) throw new LbrnError('this is a compressed archive, not a LightBurn project: unzip it first');
    text = new TextDecoder('utf-8').decode(b); // a stray bad byte (e.g. in a note) should not lose the whole drawing
  }
  if (text.indexOf('\0') >= 0) throw new LbrnError('not a text file (a LightBurn project is XML)');
  let root;
  try { root = parseXml(text); }
  catch (e) { if (e instanceof XmlError) throw new LbrnError(`damaged file: ${e.message}`); throw e; }
  if (root.name !== 'LightBurnProject') throw new LbrnError(`not a LightBurn project (root element <${root.name}>)`);
  const warnings = new Set();
  const ctx = { verts: new Map(), prims: new Map(), images: new Map() };
  const layers = new Map();
  for (const cs of childrenNamed(root, 'CutSetting').concat(childrenNamed(root, 'CutSetting_Img'))) {
    const iv = child(cs, 'index')?.attrs.Value;
    const index = iv == null ? 0 : Math.round(num(iv));
    const name = child(cs, 'name')?.attrs.Value || layerName(index);
    const val = (k) => child(cs, k)?.attrs.Value;
    layers.set(index, { index, name, type: cs.attrs.type ?? (cs.name === 'CutSetting_Img' ? 'Image' : 'Cut'), color: layerColor(index),
      hidden: val('hide') === '1', output: val('doOutput') !== '0', used: 0 });
  }
  const shapes = [], images = [], texts = [];
  const useLayer = (i) => {
    if (!layers.has(i)) layers.set(i, { index: i, name: layerName(i), type: i >= 30 ? 'Tool' : 'Cut', color: layerColor(i), hidden: false, output: i < 30, used: 0 });
    layers.get(i).used++;
    return i;
  };
  const addPath = (layer, kind, subpaths) => { if (subpaths.length) shapes.push({ layer: useLayer(layer), kind, path: { subpaths } }); };
  let count = 0;
  const walk = (el, pm, depth) => {
    if (depth > 200) throw new LbrnError('groups nested too deep');
    if (++count > 2e6) throw new LbrnError('too many shapes');
    const type = el.attrs.Type ?? '';
    const layer = Math.round(num(el.attrs.CutIndex, 0));
    if (!(layer >= 0 && layer < 1000)) throw new LbrnError(`bad layer index ${el.attrs.CutIndex}`);
    const m = mul(pm, xform(el));
    if (!m.every(Number.isFinite)) throw new LbrnError('bad transform');
    switch (type) {
      case 'Group': {
        const ch = child(el, 'Children');
        if (ch) for (const c of childrenNamed(ch, 'Shape')) walk(c, m, depth + 1);
        return;
      }
      case 'Rect': {
        const w = num(el.attrs.W), h = num(el.attrs.H);
        if (w > 0 || h > 0) addPath(layer, type, rectSubpath(w, h, num(el.attrs.Cr), m));
        return;
      }
      case 'Ellipse': {
        const rx = num(el.attrs.Rx), ry = num(el.attrs.Ry);
        if (rx > 0 || ry > 0) addPath(layer, type, ellipseSubpath(rx, ry, m));
        return;
      }
      case 'Polygon': {
        const rx = num(el.attrs.Rx), ry = num(el.attrs.Ry);
        if (rx > 0 || ry > 0) addPath(layer, type, polygonSubpath(rx, ry, num(el.attrs.N, 6), m));
        return;
      }
      case 'Path': {
        const l = pathLists(el, ctx);
        if (!l) { warnings.add('path_missing'); return; }
        addPath(layer, type, buildSubpaths(l.verts, l.prims, m));
        return;
      }
      case 'Text': {
        const bp = child(el, 'BackupPath');
        const l = bp && el.attrs.HasBackupPath !== '0' ? pathLists(bp, ctx) : null;
        if (l && l.verts.length) { addPath(layer, type, buildSubpaths(l.verts, l.prims, m)); return; }
        const str = el.attrs.Str ?? '';
        if (str.trim()) {
          useLayer(layer);
          texts.push({ layer, str, font: (el.attrs.Font ?? 'Arial').split(',')[0], h: num(el.attrs.H, 10), m, align: num(el.attrs.Ah, 0), valign: num(el.attrs.Av, 0) });
          warnings.add('text_font');
        }
        return;
      }
      case 'Bitmap': {
        // Copies of an image carry no Data: they reuse the last image saved with the same SourceHash.
        const d = el.attrs.Data, hash = el.attrs.SourceHash ?? '';
        const w = num(el.attrs.W), h = num(el.attrs.H);
        const data = d ? b64bytes(d) : ctx.images.get(hash);
        if (!data) { warnings.add('image_missing'); return; }
        if (d) ctx.images.set(hash, data);
        const mime = imageMime(data);
        if (!mime) { warnings.add('image_missing'); return; }
        useLayer(layer);
        images.push({ layer, mime, data, m, w, h });
        return;
      }
      default:
        if (type) warnings.add('unknown_shape');
    }
  };
  // MirrorX / MirrorY record the machine's origin corner; coordinates are machine coordinates. Mirroring them gives the
  // drawing as LightBurn shows it on screen (and as its saved thumbnail shows it).
  const flip = (a) => (/^(true|1)$/i.test(root.attrs[a] ?? '') ? -1 : 1);
  const top = [flip('MirrorX'), 0, 0, flip('MirrorY'), 0, 0];
  // A damaged shape (bad number, bad vertex list, bad image data) is skipped and reported; the rest still converts.
  let damaged = 0, firstError = null;
  const guarded = (el, m, depth) => {
    if ((el.attrs.Type ?? '') === 'Group' && child(el, 'Children')) {
      let gm;
      try { gm = mul(m, xform(el)); } catch (e) { if (!(e instanceof LbrnError)) throw e; damaged++; firstError ??= e; return; }
      if (depth > 200) throw new LbrnError('groups nested too deep');
      for (const c of childrenNamed(child(el, 'Children'), 'Shape')) guarded(c, gm, depth + 1);
      return;
    }
    try { walk(el, m, depth); } catch (e) { if (!(e instanceof LbrnError) || /too (deep|many)/.test(e.message)) throw e; damaged++; firstError ??= e; }
  };
  for (const s of childrenNamed(root, 'Shape')) guarded(s, top, 0);
  if (damaged) {
    if (!shapes.length && !images.length && !texts.length) throw firstError;
    warnings.add('damaged');
  }
  let thumbnail = null;
  const th = child(root, 'Thumbnail')?.attrs.Source;
  if (th) { try { const b = b64bytes(th); if (imageMime(b)) thumbnail = b; } catch { /* preview only */ } }
  return {
    formatVersion: num(root.attrs.FormatVersion, 0), appVersion: root.attrs.AppVersion ?? '',
    layers: [...layers.values()].filter((l) => l.used).sort((a, b) => a.index - b.index),
    shapes, images, texts, thumbnail, warnings: [...warnings], notes: child(root, 'Notes')?.attrs.Notes ?? '',
  };
}

/** Page-space corners of an image (centred W × H box under its matrix). */
export function imageCorners(img) {
  const x = img.w / 2, y = img.h / 2;
  return [[-x, y], [x, y], [x, -y], [-x, -y]].map(([a, b]) => ap(img.m, a, b));
}
export { ap as toPage };
