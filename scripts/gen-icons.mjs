// Deterministic, dependency-free PNG/ICO generator for src-tauri/icons.
// Brand: official Office accent2 #ED7D31 (same source as src/theme/palette.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "src-tauri/icons");

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function rgba(size) {
  const px = Buffer.alloc(size * size * 4);
  const r = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = x + 0.5 - r;
      const dy = y + 0.5 - r;
      const dist = Math.hypot(dx, dy);
      const corner = Math.max(Math.abs(dx), Math.abs(dy));
      // Rounded square background
      const inBg = corner <= r * 0.92 && dist <= r * 1.06;
      // Simple geometric "S" made of three horizontal bars + two vertical connectors
      const nx = dx / r;
      const ny = dy / r;
      const bar = Math.abs(ny) < 0.16 && Math.abs(nx) < 0.55;
      const top = ny < -0.16 && ny > -0.62 && nx < -0.30 && nx > -0.55;
      const bottom = ny > 0.16 && ny < 0.62 && nx > 0.30 && nx < 0.55;
      const inS = bar || top || bottom;
      if (inBg) {
        if (inS) {
          px[i] = 255; px[i + 1] = 255; px[i + 2] = 255; px[i + 3] = 255;
        } else {
          px[i] = 0xed; px[i + 1] = 0x7d; px[i + 2] = 0x31; px[i + 3] = 255;
        }
      }
    }
  }
  return px;
}

function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = rgba(size);
  const stride = size * 4;
  const scanlines = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    scanlines[y * (stride + 1)] = 0;
    raw.copy(scanlines, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(scanlines, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function ico(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0; // color palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset
  return Buffer.concat([header, entry, pngBuf]);
}

mkdirSync(OUT, { recursive: true });
for (const size of [32, 128, 256]) {
  const buf = png(size);
  const name = size === 32 ? "32x32.png" : size === 128 ? "128x128.png" : "128x128@2x.png";
  writeFileSync(resolve(OUT, name), buf);
}
writeFileSync(resolve(OUT, "icon.ico"), ico(png(256), 256));
console.log("ICONS_OK", ["32x32.png", "128x128.png", "128x128@2x.png", "icon.ico"].join(", "));
