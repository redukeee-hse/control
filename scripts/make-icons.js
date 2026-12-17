'use strict';

// Генерирует иконки приложения в assets/ без внешних зависимостей:
//   node scripts/make-icons.js
// Знак — кольцо с отделённым от него сектором-четвертью: доля времени.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ACCENT = [240, 179, 90];
const TILE = [22, 24, 27];
const TILE_EDGE = [255, 255, 255, 0.07];
const OUT_DIR = path.join(__dirname, '..', 'assets');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// Растеризует функцию draw(u, v) → [r, g, b, a] | null с 4×4 сглаживанием.
function render(size, draw) {
  const rgba = Buffer.alloc(size * size * 4);
  const SS = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < SS; j++) {
        for (let i = 0; i < SS; i++) {
          const px = draw((x + (i + 0.5) / SS) / size, (y + (j + 0.5) / SS) / size);
          if (!px) continue;
          r += px[0] * px[3];
          g += px[1] * px[3];
          b += px[2] * px[3];
          a += px[3];
        }
      }
      const o = (y * size + x) * 4;
      if (a > 0) {
        rgba[o] = Math.round(r / a);
        rgba[o + 1] = Math.round(g / a);
        rgba[o + 2] = Math.round(b / a);
        rgba[o + 3] = Math.round((a / (SS * SS)) * 255);
      }
    }
  }
  return rgba;
}

function markDraw({ cx, cy, r, t, gap }) {
  const rMid = r - t / 2;
  return (u, v) => {
    const dx = u - cx;
    const dy = v - cy;
    const d = Math.hypot(dx, dy);
    if (Math.abs(d - rMid) <= t / 2) return [...ACCENT, 1];
    if (d <= rMid - t / 2 - gap && dx >= 0 && dy <= 0) return [...ACCENT, 1];
    return null;
  };
}

function roundedRectDraw(radius) {
  return (u, v) => {
    const x = Math.min(u, 1 - u);
    const y = Math.min(v, 1 - v);
    const inside = x >= 0 && y >= 0 && (x >= radius || y >= radius || Math.hypot(radius - x, radius - y) <= radius);
    return inside ? [...TILE, 1] : null;
  };
}

function combine(...layers) {
  return (u, v) => {
    let out = [0, 0, 0, 0];
    for (const layer of layers) {
      const px = layer(u, v);
      if (!px) continue;
      const a = px[3];
      out = [
        out[0] * (1 - a) + px[0] * a,
        out[1] * (1 - a) + px[1] * a,
        out[2] * (1 - a) + px[2] * a,
        out[3] + a * (1 - out[3])
      ];
    }
    return out[3] > 0 ? out : null;
  };
}

const trayMark = { cx: 0.5, cy: 0.5, r: 0.44, t: 0.13, gap: 0.05 };
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

// Толщина кольца по размеру: чем меньше пикселей, тем толще оно должно быть относительно знака.
const RING = { 16: 0.19, 24: 0.16, 32: 0.14, 48: 0.1, 64: 0.085 };

// Иконка приложения: до 48 px включительно — знак без плашки (иначе кольцо не читается),
// крупнее — знак на тёмной плашке со скруглёнными углами.
function iconDraw(size) {
  const t = RING[size] ?? 0.065;
  if (size >= 48) {
    const gap = size >= 128 ? 0.035 : 0.035 + t * 0.2;
    return combine(roundedRectDraw(0.22), markDraw({ cx: 0.5, cy: 0.5, r: 0.29, t, gap }));
  }
  return markDraw({ cx: 0.5, cy: 0.5, r: 0.43, t, gap: 0.05 });
}

// Контейнер ICO: заголовок, каталог из 16-байтных записей и PNG-данные каждой картинки.
function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(16 * entries.length);
  let offset = header.length + dir.length;
  entries.forEach((entry, i) => {
    const at = i * 16;
    dir[at] = entry.size >= 256 ? 0 : entry.size;
    dir[at + 1] = entry.size >= 256 ? 0 : entry.size;
    dir.writeUInt16LE(1, at + 4);
    dir.writeUInt16LE(32, at + 6);
    dir.writeUInt32LE(entry.png.length, at + 8);
    dir.writeUInt32LE(offset, at + 12);
    offset += entry.png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((entry) => entry.png)]);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'tray.png'), encodePng(32, 32, render(32, markDraw(trayMark))));
  fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), encodePng(256, 256, render(256, iconDraw(256))));
  fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), encodeIco(
    ICO_SIZES.map((size) => ({ size, png: encodePng(size, size, render(size, iconDraw(size))) }))
  ));
  console.log('Иконки записаны в', OUT_DIR);
}

module.exports = { render, encodePng, iconDraw, ICO_SIZES };
if (require.main === module) main();
