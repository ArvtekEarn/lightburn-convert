// Image export (PNG, JPG) helpers: pixel size for a design in millimetres, and the resolution written into the file
// so that the image prints at the real size of the design (browsers write no resolution, which apps read as 72/96 dpi).
import { crc32Update } from './zip.js';

export const DPI = 300, MAX_PX = 8000;

/** Pixel size of a w × h mm design at 300 dpi, capped at 8000 px on the long side; dpi is the effective resolution. */
export function rasterSize(wMm, hMm) {
  const s = Math.min(DPI / 25.4, MAX_PX / Math.max(wMm, hMm));
  return { width: Math.max(1, Math.round(wMm * s)), height: Math.max(1, Math.round(hMm * s)), dpi: s * 25.4 };
}

/** JPEG with a JFIF header: set its density to dpi (pixels per inch). Other JPEGs are returned unchanged. */
export function setJpegDpi(bytes, dpi) {
  const b = new Uint8Array(bytes);
  const jfif = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b[3] === 0xe0 &&
    String.fromCharCode(...b.subarray(6, 11)) === 'JFIF\0';
  if (!jfif) return b;
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  b[13] = 1; b[14] = d >> 8; b[15] = d & 255; b[16] = d >> 8; b[17] = d & 255;
  return b;
}

/** PNG: insert (or replace) a pHYs chunk after IHDR with dpi in pixels per metre. */
export function setPngDpi(bytes, dpi) {
  const b = new Uint8Array(bytes);
  if (b[0] !== 0x89 || String.fromCharCode(...b.subarray(12, 16)) !== 'IHDR') return b;
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21); const v = new DataView(chunk.buffer);
  v.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); chunk[16] = 1;
  v.setUint32(17, crc32Update(0, chunk.subarray(4, 17)) >>> 0);
  const parts = [b.subarray(0, 33)]; // signature + IHDR
  for (let p = 33; p + 8 <= b.length;) {
    const len = new DataView(b.buffer, b.byteOffset + p).getUint32(0);
    const type = String.fromCharCode(...b.subarray(p + 4, p + 8));
    if (type !== 'pHYs') parts.push(b.subarray(p, p + 12 + len));
    p += 12 + len;
  }
  parts.splice(1, 0, chunk);
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
}
