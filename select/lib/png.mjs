// Minimal truecolour PNG writer (no dependencies) for the site icon and the synthetic TEST product images.
import { deflateSync } from 'node:zlib';

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
// pixel(x, y) → [r, g, b]
export function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) { const [r, g, b] = pixel(x, y); const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// Brand icon: coral field with a white rounded "shopping bag" outline and handle (drawn, no font needed).
export function iconPng(size = 180) {
  const coral = hex('#d63e22'), white = [255, 255, 255];
  const t = Math.max(3, Math.round(size * 0.06));
  const L = size * 0.27, R = size * 0.73, T = size * 0.38, B = size * 0.8, cx = size / 2, hy = T, hr = size * 0.13;
  return png(size, size, (x, y) => {
    const inBox = x >= L && x < R && y >= T && y < B;
    const inner = x >= L + t && x < R - t && y >= T + t && y < B - t;
    const d = Math.hypot(x - cx, y - hy);
    const handle = y < hy && d <= hr && d > hr - t;
    return (inBox && !inner) || handle ? white : coral;
  });
}
