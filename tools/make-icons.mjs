// Generates the PNG app icons (a tea glass on teal) with no dependencies.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');

const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

const TEAL = [31, 122, 109];
const CREAM = [250, 247, 242];

// Shape test in unit space (0..1). `scale` shrinks the art for maskable safe zone.
function inside(x, y, scale) {
  x = (x - 0.5) / scale + 0.5;
  y = (y - 0.5) / scale + 0.5;
  // glass body: lower half disc
  const dx = x - 0.5, dy = y - 0.46;
  if (dy >= 0 && dx * dx + dy * dy <= 0.22 * 0.22) return true;
  // saucer
  if (y >= 0.72 && y <= 0.77 && Math.abs(x - 0.5) <= 0.27) return true;
  // handle: right half ring
  const hx = x - 0.72, hy = y - 0.56;
  const r2 = hx * hx + hy * hy;
  if (hx >= -0.02 && r2 <= 0.085 * 0.085 && r2 >= 0.05 * 0.05) return true;
  // steam: two short bars
  for (const sx of [0.42, 0.58]) if (Math.abs(x - sx) <= 0.012 && y >= 0.2 && y <= 0.34) return true;
  return false;
}

function png(size, scale) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const ss = 3;
  for (let py = 0; py < size; py++) {
    raw[py * (size * 3 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let hit = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) if (inside((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size, scale)) hit++;
      const t = hit / (ss * ss);
      const o = py * (size * 3 + 1) + 1 + px * 3;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(TEAL[c] * (1 - t) + CREAM[c] * t);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(path.join(out, 'icon-192.png'), png(192, 1));
fs.writeFileSync(path.join(out, 'icon-512.png'), png(512, 1));
fs.writeFileSync(path.join(out, 'icon-maskable-512.png'), png(512, 0.7));
console.log('Wrote icon-192.png, icon-512.png, icon-maskable-512.png');
