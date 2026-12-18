// Draws the app icon (a Torah scroll) as PNG files without any dependencies.
// Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const BG = hex('#1d2b4f'), PARCH = hex('#f3e6c4'), ROD = hex('#7a4a22'), KNOB = hex('#d4a84a'), INK = hex('#8a7550');

// Shapes in a 0..1 coordinate space; later shapes paint over earlier ones.
function rrect(x0, y0, x1, y1, r) {
  return (x, y) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
}
const shapes = [
  [rrect(0.25, 0.24, 0.75, 0.76, 0.01), PARCH],
  // rods (left & right), with knobs above and below
  [rrect(0.17, 0.2, 0.29, 0.8, 0.06), ROD],
  [rrect(0.71, 0.2, 0.83, 0.8, 0.06), ROD],
  [rrect(0.205, 0.12, 0.255, 0.22, 0.02), KNOB],
  [rrect(0.205, 0.78, 0.255, 0.88, 0.02), KNOB],
  [rrect(0.745, 0.12, 0.795, 0.22, 0.02), KNOB],
  [rrect(0.745, 0.78, 0.795, 0.88, 0.02), KNOB],
];
// text lines on the parchment (two columns)
for (let i = 0; i < 7; i++) {
  const y = 0.32 + i * 0.058;
  shapes.push([rrect(0.33, y, 0.485, y + 0.018, 0.009), INK]);
  shapes.push([rrect(0.515, y, 0.67, y + 0.018, 0.009), INK]);
}

function png(size) {
  const SS = 4; // supersampling for smooth edges
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = (px + (sx + 0.5) / SS) / size, y = (py + (sy + 0.5) / SS) / size;
        let col = BG;
        for (const [f, c] of shapes) if (f(x, y)) col = c;
        r += col[0]; g += col[1]; b += col[2];
      }
      const o = py * (size * 4 + 1) + 1 + px * 4, n = SS * SS;
      raw[o] = r / n; raw[o + 1] = g / n; raw[o + 2] = b / n; raw[o + 3] = 255;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;
  });
  const crc = buf => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

writeFileSync(path.join(OUT, 'icon-192.png'), png(192));
writeFileSync(path.join(OUT, 'icon-512.png'), png(512));
writeFileSync(path.join(OUT, 'apple-touch-icon.png'), png(180));
console.log('icons written');
