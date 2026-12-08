import { parseLightBurn, LbrnError } from './lib/lbrn.js';
import { toSvg } from './lib/svg.js';
import { toPdf } from './lib/pdf.js';
import { toDxf } from './lib/dxf.js';
import { writeZip } from './lib/zip.js';
import { rasterSize, setJpegDpi, setPngDpi } from './lib/raster.js';

const T = window.T;
const $ = (id) => document.getElementById(id);
const done = []; // converted results, for "download all"
const files = []; // {name, bytes}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const url = (data, type) => URL.createObjectURL(new Blob([data], { type }));

// PNG (transparent) or JPG (white background) at 300 dpi, max 8000 px, drawn from the SVG; the resolution is written
// into the file so it prints at the real size of the design.
async function toImage(svg, type) {
  const w = +svg.match(/width="([\d.]+)mm"/)[1], h = +svg.match(/height="([\d.]+)mm"/)[1];
  const { width, height, dpi } = rasterSize(w, h);
  const img = new Image();
  img.src = url(svg, 'image/svg+xml');
  await img.decode();
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const g = c.getContext('2d');
  if (type === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); }
  g.drawImage(img, 0, 0, width, height);
  const mime = type === 'jpg' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise((res) => c.toBlob(res, mime, 0.92));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Blob([type === 'jpg' ? setJpegDpi(bytes, dpi) : setPngDpi(bytes, dpi)], { type: mime });
}

export function convert(name, bytes, opts) {
  const base = name.replace(/\.lbrn2?$/i, '') || 'design';
  let doc;
  try { doc = parseLightBurn(bytes); }
  catch (e) {
    if (!(e instanceof LbrnError)) console.error(e);
    return { base, error: T.err_bad, detail: e instanceof LbrnError ? e.message : String(e) };
  }
  if (!doc.shapes.length && !doc.images.length && !doc.texts.length) return { base, error: T.none };
  const sel = new Set(doc.layers.filter((l) => opts.hidden || !l.hidden).map((l) => l.index));
  if (!sel.size) for (const l of doc.layers) sel.add(l.index);
  const color = opts.black ? '#000000' : null;
  const svgOpts = { layers: sel, color };
  const outDoc = color ? { ...doc, layers: doc.layers.map((l) => ({ ...l, color })) } : doc;
  return {
    base, doc, sel,
    svg: toSvg(doc, svgOpts),
    dxf: toDxf(outDoc, { layers: sel }),
    pdf: toPdf(outDoc, { layers: sel }),
  };
}

function notes(r) {
  const n = [];
  const w = new Set(r.doc.warnings);
  if (r.doc.texts.length) n.push(T.warn_text.replace('{fonts}', [...new Set(r.doc.texts.map((t) => t.font))].join(', ')));
  if (r.doc.images.length) n.push(T.warn_images);
  if (w.has('image_missing')) n.push(T.warn_image_missing);
  if (w.has('unknown_shape') || w.has('path_missing')) n.push(T.warn_unknown);
  if (r.doc.damaged) n.push(T.warn_damaged.replace('{n}', r.doc.damaged));
  const hidden = r.doc.layers.filter((l) => !r.sel.has(l.index));
  if (hidden.length) n.push(T.warn_hidden.replace('{layers}', hidden.map((l) => l.name).join(', ')));
  return n;
}

function render() {
  const opts = { black: $('black').checked, hidden: $('hidden').checked };
  done.length = 0;
  const box = $('files');
  box.innerHTML = '';
  for (const { name, bytes } of files) {
    const r = convert(name, bytes, opts);
    const div = document.createElement('div');
    div.className = 'file';
    if (r.error) {
      div.innerHTML = `<h3>${esc(name)}</h3><p class="err">${esc(r.error)}</p><p class="small">${esc(r.detail ?? '')}</p>`;
    } else {
      done.push(r);
      const m = r.svg.match(/width="([\d.]+)mm" height="([\d.]+)mm"/);
      const layers = r.doc.layers.map((l) => `<span class="chip${r.sel.has(l.index) ? '' : ' off'}"><i style="background:${esc(l.color)}"></i>${esc(l.name)}</span>`).join(' ');
      div.innerHTML = `<h3>${esc(name)}</h3>
        <p class="small">${(+m[1]).toFixed(1)} × ${(+m[2]).toFixed(1)} mm · ${r.doc.shapes.length} ${esc(T.shapes)} · ${esc(T.layers)}: ${layers}</p>
        <div class="pv">
          <figure>${r.svg.replace(/^<\?xml[^>]*>\s*/, '')}<figcaption>${esc(T.preview_ours)}</figcaption></figure>
          ${r.doc.thumbnail ? `<figure><img alt="" src="${url(r.doc.thumbnail, 'image/png')}"><figcaption>${esc(T.preview_saved)}</figcaption></figure>` : ''}
        </div>
        ${notes(r).map((t) => `<p class="small warn">${esc(t)}</p>`).join('')}
        <a class="btn" download="${esc(r.base)}.svg" href="${url(r.svg, 'image/svg+xml')}">SVG</a>
        <a class="btn alt" download="${esc(r.base)}.dxf" href="${url(r.dxf, 'application/dxf')}">DXF</a>
        <a class="btn alt" download="${esc(r.base)}.pdf" href="${url(r.pdf, 'application/pdf')}">PDF</a>
        <button class="btn alt png">PNG</button>
        <button class="btn alt jpg">JPG</button>`;
      for (const type of ['png', 'jpg']) div.querySelector(`.${type}`).addEventListener('click', async () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(await toImage(r.svg, type)); a.download = `${r.base}.${type}`; a.click();
      });
    }
    box.appendChild(div);
  }
  $('bar').style.display = done.length > 1 ? 'flex' : 'none';
}

async function add(list) {
  for (const f of list) files.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  render();
}

$('pick').addEventListener('change', (e) => add(e.target.files));
$('black').addEventListener('change', render);
$('hidden').addEventListener('change', render);
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); });
$('all').addEventListener('click', async () => {
  const out = [];
  const used = new Set();
  for (const r of done) {
    let b = r.base, i = 2;
    while (used.has(b)) b = `${r.base} (${i++})`;
    used.add(b);
    out.push({ name: `${b}.svg`, blob: new Blob([r.svg]) }, { name: `${b}.dxf`, blob: new Blob([r.dxf]) }, { name: `${b}.pdf`, blob: new Blob([r.pdf]) });
  }
  const zip = await writeZip(out);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(zip); a.download = 'lightburn-converted.zip'; a.click();
});
