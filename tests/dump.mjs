// Convert every .lbrn/.lbrn2 file given (or in a folder) to SVG, DXF and PDF in OUT, as the page does by default
// (hidden layers left out), plus the thumbnail saved in the file. Usage: node tests/dump.mjs OUT file-or-dir...
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseLightBurn } from '../lib/lbrn.js';
import { toSvg } from '../lib/svg.js';
import { toDxf } from '../lib/dxf.js';
import { toPdf } from '../lib/pdf.js';
const [out, ...inputs] = process.argv.slice(2);
const files = inputs.flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => /\.lbrn2?$/i.test(f)).map((f) => join(p, f)) : [p]));
let n = 0;
for (const f of files) {
  const d = parseLightBurn(new Uint8Array(readFileSync(f)));
  const layers = new Set(d.layers.filter((l) => !l.hidden).map((l) => l.index));
  const o = join(out, basename(f));
  writeFileSync(`${o}.svg`, toSvg(d, { layers })); writeFileSync(`${o}.dxf`, toDxf(d, { layers })); writeFileSync(`${o}.pdf`, toPdf(d, { layers }));
  if (d.thumbnail) writeFileSync(`${o}.thumb.png`, d.thumbnail);
  n++;
}
console.log('converted', n);
