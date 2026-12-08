// Unit tests: node --test tests/   (CORPUS=/tmp/lbrn-corpus adds the public files to the corruption test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseLightBurn, parseVertString, LbrnError } from '../lib/lbrn.js';
import { parseXml, XmlError } from '../lib/xml.js';
import { toSvg, docBox, bounds } from '../lib/svg.js';
import { toDxf, aci } from '../lib/dxf.js';
import { toPdf } from '../lib/pdf.js';

const fx = (n) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const pts = (s) => s.path.subpaths.flatMap((sp) => sp.points.map((p) => [p.x, p.y]));

test('vertex strings: omitted zero coordinates, (1, 0) = no handle', () => {
  const v = parseVertString('V0 5c0x1c1y59.5V183 5c0x1c1x183c1y51V1 2c0y3c1x1V-4e-1 .5c0x2c0y-3c1x4c1y5S');
  assert.deepEqual(v[0], { x: 0, y: 5, c0: null, c1: [0, 59.5] });
  assert.deepEqual(v[1], { x: 183, y: 5, c0: null, c1: [183, 51] });
  assert.deepEqual(v[2], { x: 1, y: 2, c0: [0, 3], c1: null });
  assert.deepEqual(v[3], { x: -0.4, y: 0.5, c0: [2, -3], c1: [4, 5] });
  assert.throws(() => parseVertString('V1 x'), LbrnError);
  assert.throws(() => parseVertString('junk V1 2'), LbrnError);
});

test('xml reader: entities, CDATA, comments; malformed input throws XmlError', () => {
  const r = parseXml('<?xml version="1.0"?><!-- c --><a x="1 &amp; 2" y=\'&#233;&#xE9;\'><b>t&lt;<![CDATA[<raw>]]></b><c/></a>');
  assert.equal(r.attrs.x, '1 & 2'); assert.equal(r.attrs.y, 'éé');
  assert.equal(r.children[0].text, 't<<raw>'); assert.equal(r.children[1].name, 'c');
  for (const bad of ['<a>', '<a></b>', '<a x="1" x="2"/>', '<a x="1"y="2"/>', '<a>&bogus;</a>', '<a/><b/>', '', 'text', '<a x="<"/>', '<a><!-- </a>'])
    assert.throws(() => parseXml(bad), XmlError, bad);
});

test('features fixture: every shape kind at the right place (mm, y down)', () => {
  const d = parseLightBurn(fx('features.lbrn2'));
  assert.equal(d.formatVersion, 1);
  assert.deepEqual(d.layers.map((l) => [l.index, l.name, l.hidden]), [[0, 'Outline cut', false], [1, 'C01', false], [5, 'C05', true], [30, 'T1', false]]);
  const k = d.shapes.map((s) => s.kind);
  assert.deepEqual(k, ['Rect', 'Rect', 'Ellipse', 'Polygon', 'Path', 'Path', 'Path', 'Text', 'Ellipse', 'Rect']);
  // plain rect 100 x 50 centred on (60, 40) → x 10..110, y -15..-65
  assert.deepEqual(pts(d.shapes[0]), [[10, -15], [110, -15], [110, -65], [10, -65]]);
  // rounded rect: 8 points, bounds exactly the box
  const rb = bounds([d.shapes[1]]);
  near(rb.minX, 20); near(rb.maxX, 40); near(rb.minY, -35); near(rb.maxY, -25);
  assert.equal(pts(d.shapes[1]).length, 8);
  // ellipse rx 5 ry 3 at (80, 50)
  const eb = bounds([d.shapes[2]]);
  near(eb.minX, 75); near(eb.maxX, 85); near(eb.minY, -53); near(eb.maxY, -47);
  // triangle, first corner straight up (LightBurn y-up → smallest page y)
  const tri = pts(d.shapes[3]);
  near(tri[0][0], 50); near(tri[0][1], -54);
  // path with a Bézier whose in-handle has an omitted x (= 0): c1 of V40 30 is (0, 30)
  const p = d.shapes[4].path.subpaths[0];
  assert.ok(p.closed);
  assert.deepEqual(p.points[1].out, [0, -5]);
  assert.deepEqual(p.points[2].in, [-40, 0]);
  // shared VertID/PrimID: same outline moved by XForm
  assert.deepEqual(pts(d.shapes[5]), pts(d.shapes[4]).map(([x, y]) => [x, y + 15]));
  // LineOpen
  assert.equal(d.shapes[6].path.subpaths[0].closed, false);
  // text outlines in a group (group +10 x, text at 50,10)
  assert.deepEqual(pts(d.shapes[7]), [[58, -8], [62, -8], [62, -12], [58, -12]]);
  // text without outlines: kept as text with its font, newline and entities decoded
  assert.equal(d.texts.length, 1);
  assert.equal(d.texts[0].str, 'Line 1\nÇa & été'); assert.equal(d.texts[0].font, 'Gill Sans');
  assert.deepEqual(d.warnings, ['text_font']);
  // two images, the second reuses the data of the first (same SourceHash), rotated 90°
  assert.equal(d.images.length, 2);
  assert.equal(d.images[1].data, d.images[0].data); assert.equal(d.images[0].mime, 'image/png');
  assert.ok(d.thumbnail && d.thumbnail[0] === 0x89);
});

test('legacy .lbrn with MirrorX + MirrorY (top-right origin)', () => {
  const d = parseLightBurn(fx('legacy.lbrn'));
  assert.equal(d.formatVersion, 0);
  const sp = d.shapes[0].path.subpaths[0];
  // x mirrored, y mirrored twice (machine y-down) → page = (-x, y)
  assert.deepEqual(sp.points.map((q) => [q.x, q.y]), [[-10, 10], [-20, 10], [-30, 20]]);
  assert.deepEqual(sp.points[1].out, [0, 5]); assert.deepEqual(sp.points[2].in, [0, -5]);
  assert.equal(d.texts[0].str, 'old');
});

test('writers: SVG parses, layers and colours; DXF layers; PDF size', () => {
  const d = parseLightBurn(fx('features.lbrn2'));
  const visible = new Set(d.layers.filter((l) => !l.hidden).map((l) => l.index));
  const svg = toSvg(d, { layers: visible });
  const root = parseXml(svg);
  assert.equal(root.name, 'svg');
  const groups = root.children.filter((c) => c.name === 'g');
  assert.deepEqual(groups.map((g) => g.attrs.id), ['Outline_cut', 'C01', 'T1']);
  assert.equal(groups[1].children.filter((c) => c.name === 'image').length, 2);
  assert.equal(groups[1].children.filter((c) => c.name === 'text').length, 1);
  assert.match(svg, /width="\d+(\.\d+)?mm"/);
  assert.ok(!svg.includes('data-layer="5"'), 'hidden layer left out');
  const all = toSvg(d);
  assert.ok(all.includes('data-layer="5"'));
  const black = toSvg(d, { color: '#000000' });
  assert.ok(!black.includes('#0000ff'));
  const dxf = toDxf(d, { layers: visible });
  assert.match(dxf, /AC1009/);
  assert.ok(dxf.includes('\r\nOutline_cut\r\n') && dxf.includes('\r\nT1\r\n') && !dxf.includes('\r\nC05\r\n'));
  assert.equal(dxf.split('\r\nPOLYLINE\r\n').length - 1, 9);
  assert.equal(aci('#ff0000'), 1); assert.equal(aci('#0000ff'), 5); assert.equal(aci('#000000'), 7);
  const pdf = toPdf(d, { layers: visible });
  const head = new TextDecoder('latin1').decode(pdf.subarray(0, 8));
  assert.equal(head, '%PDF-1.4');
  const b = docBox(d);
  const mb = new TextDecoder('latin1').decode(pdf).match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  near(+mb[1], (b.maxX - b.minX) * 72 / 25.4, 0.01);
});

test('not LightBurn / damaged input → LbrnError only', () => {
  const bad = [new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), new Uint8Array([0xff, 0xfe, 0, 0x41]), new TextEncoder().encode('<svg/>'),
    new TextEncoder().encode('<LightBurnProject><Shape Type="Rect" W="abc" H="1"/></LightBurnProject>'),
    new TextEncoder().encode('<LightBurnProject><Shape Type="Path"><VertList>V1 1V2 2</VertList><PrimList>L0 5</PrimList></Shape></LightBurnProject>'),
    new TextEncoder().encode('<LightBurnProject><Shape Type="Polygon" Rx="1" Ry="1" N="1e9"/></LightBurnProject>'),
    new TextEncoder().encode('<LightBurnProject><Shape Type="Bitmap" W="1" H="1" Data="!!!"/></LightBurnProject>')];
  for (const b of bad) assert.throws(() => parseLightBurn(b), LbrnError);
});

test('corruption: truncations and random byte changes give a result or LbrnError, nothing else', () => {
  const files = [fx('features.lbrn2'), fx('legacy.lbrn')];
  if (process.env.CORPUS) for (const f of readdirSync(process.env.CORPUS).slice(0, 40)) files.push(new Uint8Array(readFileSync(`${process.env.CORPUS}/${f}`)));
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
  let ok = 0, clean = 0;
  for (const b of files) {
    const cases = [];
    for (let i = 1; i <= 12; i++) cases.push(b.subarray(0, Math.floor((b.length * i) / 13)));
    for (let i = 0; i < 25; i++) { const c = b.slice(); for (let j = 0; j < 4; j++) c[rnd(c.length)] = i % 2 ? rnd(256) : 32 + rnd(95); cases.push(c); }
    for (const c of cases) {
      try {
        const d = parseLightBurn(c); ok++;
        toSvg(d); toDxf(d); toPdf(d);
      } catch (e) {
        if (!(e instanceof LbrnError)) throw new Error(`unexpected ${e?.constructor?.name}: ${e?.message}`);
        clean++;
      }
    }
  }
  assert.ok(clean > 0 && ok > 0, `${ok} ok, ${clean} errors`);
  console.log(`corruption: ${ok + clean} cases, ${ok} converted, ${clean} clean errors`);
});
