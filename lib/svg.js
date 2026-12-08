// SVG writer: millimetres 1:1 in the viewBox, one <g> per LightBurn layer (id = layer name, stroke = layer colour),
// embedded images as <image>, text that has no saved outlines as <text> in its font.
// pathData() and bounds() come from studio3-convert (vendored from studio3svg, MIT, (c) 2026 Zayd Mulani; see NOTICE).
import { imageCorners, toPage } from './lbrn.js';

export function pathData(path, digits = 3) {
  const f = (n) => +n.toFixed(digits);
  const parts = [];
  for (const sp of path.subpaths) {
    const pts = sp.points;
    if (!pts.length) continue;
    parts.push(`M${f(pts[0].x)} ${f(pts[0].y)}`);
    const seg = (a, b) => {
      if (!a.out && !b.in) return `L${f(b.x)} ${f(b.y)}`;
      const c1 = a.out ? [a.x + a.out[0], a.y + a.out[1]] : [a.x, a.y];
      const c2 = b.in ? [b.x + b.in[0], b.y + b.in[1]] : [b.x, b.y];
      return `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(b.x)} ${f(b.y)}`;
    };
    for (let i = 1; i < pts.length; i++) parts.push(seg(pts[i - 1], pts[i]));
    if (sp.closed) {
      if (pts.length > 1 && (pts[pts.length - 1].out || pts[0].in)) parts.push(seg(pts[pts.length - 1], pts[0]));
      parts.push('Z');
    }
  }
  return parts.join('');
}

/** Exact bounding box of the outlines (curve extrema, not control points), in mm. */
export function bounds(shapes) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  for (const s of shapes) for (const sp of s.path.subpaths) {
    const pts = sp.points;
    for (const p of pts) add(p.x, p.y);
    const segs = pts.slice(1).map((b, i) => [pts[i], b]);
    if (sp.closed && pts.length > 1) segs.push([pts[pts.length - 1], pts[0]]);
    for (const [a, b] of segs) {
      if (!a.out && !b.in) continue;
      const c1 = a.out ? [a.x + a.out[0], a.y + a.out[1]] : [a.x, a.y];
      const c2 = b.in ? [b.x + b.in[0], b.y + b.in[1]] : [b.x, b.y];
      const at = (t) => {
        const u = 1 - t;
        add(u * u * u * a.x + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b.x,
          u * u * u * a.y + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b.y);
      };
      // roots of the derivative, per axis: A t^2 + B t + C = 0
      for (const [p0, p1, p2, p3] of [[a.x, c1[0], c2[0], b.x], [a.y, c1[1], c2[1], b.y]]) {
        const A = -p0 + 3 * p1 - 3 * p2 + p3, B = 2 * (p0 - 2 * p1 + p2), C = p1 - p0;
        if (Math.abs(A) < 1e-12) { if (B && -C / B > 0 && -C / B < 1) at(-C / B); continue; }
        const disc = B * B - 4 * A * C;
        if (disc < 0) continue;
        for (const t of [(-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A)]) if (t > 0 && t < 1) at(t);
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/** Content box of a parsed project (paths, images, and text anchors), with a margin, in mm. */
export function docBox(doc, margin = 1) {
  const b = bounds(doc.shapes) ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const im of doc.images) for (const [x, y] of imageCorners(im)) {
    b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x); b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y);
  }
  for (const t of doc.texts) {
    const [x, y] = toPage(t.m, 0, 0);
    b.minX = Math.min(b.minX, x - t.h); b.maxX = Math.max(b.maxX, x + t.h); b.minY = Math.min(b.minY, y - t.h); b.maxY = Math.max(b.maxY, y + t.h);
  }
  if (!Number.isFinite(b.minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX: b.minX - margin, minY: b.minY - margin, maxX: b.maxX + margin, maxY: b.maxY + margin };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const f3 = (n) => +n.toFixed(4);
const b64 = (u8) => {
  if (typeof btoa !== 'function') return Buffer.from(u8).toString('base64');
  let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};

/**
 * @param {ReturnType<import('./lbrn.js').parseLightBurn>} doc
 * @param {{ strokeWidth?: number, images?: boolean, text?: boolean, layers?: Set<number>|null, color?: string|null }} [opts]
 *   layers: only these layer indexes (null = all); color: one stroke colour instead of the layer colours.
 */
export function toSvg(doc, opts = {}) {
  const { strokeWidth = 0.2, images = true, text = true, layers = null, color = null } = opts;
  const box = docBox(doc);
  const w = f3(box.maxX - box.minX), h = f3(box.maxY - box.minY);
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}mm" height="${h}mm" viewBox="${f3(box.minX)} ${f3(box.minY)} ${w} ${h}">`,
  ];
  for (const L of doc.layers) {
    if (layers && !layers.has(L.index)) continue;
    const c = color ?? L.color;
    const body = [];
    if (images) for (const im of doc.images) if (im.layer === L.index) {
      const m = im.m; // image box is centred; SVG y is flipped: page = [a c; -b -d] * (x, y) + (e, -f)
      const t = [m[0], -m[1], -m[2], m[3], m[4], -m[5]];
      body.push(`<image transform="matrix(${t.map(f3).join(' ')})" x="${f3(-im.w / 2)}" y="${f3(-im.h / 2)}" width="${f3(im.w)}" height="${f3(im.h)}" preserveAspectRatio="none" xlink:href="data:${im.mime};base64,${b64(im.data)}"/>`);
    }
    for (const s of doc.shapes) if (s.layer === L.index) {
      const d = pathData(s.path);
      if (d) body.push(`<path d="${d}"/>`);
    }
    if (text) for (const t of doc.texts) if (t.layer === L.index) {
      const m = t.m;
      const tm = [m[0], -m[1], -m[2], m[3], m[4], -m[5]];
      const anchor = ['start', 'middle', 'end'][t.align] ?? 'start';
      const lines = t.str.split(/\r?\n/);
      const dy0 = t.valign === 1 ? -(lines.length - 1) * 0.6 : t.valign === 2 ? -(lines.length - 1) * 1.2 : 0;
      const base = t.valign === 1 ? 'middle' : t.valign === 2 ? 'auto' : 'hanging';
      body.push(`<text transform="matrix(${tm.map(f3).join(' ')})" font-family="${esc(t.font)}" font-size="${f3(t.h * 1.4)}" text-anchor="${anchor}" dominant-baseline="${base}" fill="${esc(c)}" stroke="none">` +
        lines.map((l, i) => `<tspan x="0" dy="${i === 0 ? dy0 : 1.2}em">${esc(l)}</tspan>`).join('') + '</text>');
    }
    if (!body.length) continue;
    out.push(`<g id="${esc(L.name.replace(/\s+/g, '_'))}" data-layer="${L.index}" fill="none" stroke="${esc(c)}" stroke-width="${strokeWidth}" stroke-linejoin="round">`, ...body, '</g>');
  }
  out.push('</svg>', '');
  return out.join('\n');
}
