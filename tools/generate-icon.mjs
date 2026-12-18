import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { ROOT, isEntrypoint } from './shared.mjs';

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(name, bytes) {
  const type = Buffer.from(name);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([type, bytes])));
  return Buffer.concat([size, type, bytes, checksum]);
}

function png(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
function roundedBox(x, y, cx, cy, width, height, radius) {
  const dx = Math.abs(x - cx) - width / 2 + radius;
  const dy = Math.abs(y - cy) - height / 2 + radius;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
}
function segment(x, y, ax, ay, bx, by) {
  const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2));
  return Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
}

function drawIcon(size) {
  // Render at four samples per axis for smooth small taskbar sizes; no native tools.
  const samples = 4;
  const pixels = Buffer.alloc(size * size * 4);
  const pixelWidth = 256 / size / samples;
  for (let py = 0; py < size; py += 1) for (let px = 0; px < size; px += 1) {
    const total = [0, 0, 0, 0];
    for (let sy = 0; sy < samples; sy += 1) for (let sx = 0; sx < samples; sx += 1) {
      const x = (px + (sx + 0.5) / samples) * 256 / size;
      const y = (py + (sy + 0.5) / samples) * 256 / size;
      const outer = roundedBox(x, y, 128, 128, 248, 248, 54);
      if (outer > pixelWidth) continue;
      let color = [15 + 11 * (1 - y / 256), 23 + 13 * (1 - y / 256), 37 + 17 * (1 - y / 256)];
      const paint = (distance, next, opacity = 1) => {
        const alpha = clamp(0.5 - distance / Math.max(pixelWidth, 0.8)) * opacity;
        color = color.map((value, i) => value + (next[i] - value) * alpha);
      };
      paint(Math.abs(roundedBox(x, y, 128, 128, 236, 236, 48)) - 0.8, [72, 101, 123], 0.65);
      const glow = Math.exp(-((x - 120) ** 2 + (y - 139) ** 2) / 7200) * 0.16;
      color = color.map((value, i) => value + ([35, 211, 191][i] - value) * glow);
      const trail = Math.min(segment(x, y, 53, 55, 197, 55), segment(x, y, 197, 55, 197, 113));
      paint(trail - 7.5, [249, 193, 94], 0.09);
      paint(trail - 2.8, [249, 193, 94]);
      paint(Math.hypot(x - 197, y - 113) - 6, [255, 214, 129]);
      // A 38-degree tank silhouette echoes the independent turret angle in-game.
      const angle = -0.60;
      const dx = x - 126;
      const dy = y - 143;
      const u = dx * Math.cos(angle) - dy * Math.sin(angle);
      const v = dx * Math.sin(angle) + dy * Math.cos(angle);
      paint(roundedBox(u, v, 0, 8, 106, 103, 21), [2, 9, 18], 0.65);
      paint(roundedBox(u, v, -43, 0, 27, 108, 10), [84, 116, 135]);
      paint(roundedBox(u, v, 43, 0, 27, 108, 10), [84, 116, 135]);
      paint(roundedBox(u, v, -43, 0, 16, 91, 6), [30, 47, 63]);
      paint(roundedBox(u, v, 43, 0, 16, 91, 6), [30, 47, 63]);
      for (let tread = -35; tread <= 36; tread += 14) {
        paint(roundedBox(u, v, -43, tread, 19, 3.5, 1), [101, 140, 153], 0.7);
        paint(roundedBox(u, v, 43, tread, 19, 3.5, 1), [101, 140, 153], 0.7);
      }
      paint(roundedBox(u, v, 0, 0, 70, 87, 14), [40, 199, 179]);
      paint(roundedBox(u, v, 0, 3, 54, 65, 11), [25, 151, 145]);
      paint(roundedBox(u, v, 0, -42, 14, 72, 5), [147, 244, 221]);
      paint(roundedBox(u, v, 0, -75, 21, 16, 4), [193, 255, 233]);
      paint(roundedBox(u, v, 0, 4, 42, 43, 13), [76, 225, 199]);
      paint(roundedBox(u, v, 0, 7, 28, 26, 8), [21, 111, 115]);
      paint(segment(u, v, -6, 2, 6, 2) - 1.8, [176, 255, 232]);
      const alpha = clamp(0.5 - outer / Math.max(pixelWidth, 0.8));
      for (let channel = 0; channel < 3; channel += 1) total[channel] += color[channel] * alpha;
      total[3] += alpha;
    }
    const offset = (py * size + px) * 4;
    for (let channel = 0; channel < 3; channel += 1) pixels[offset + channel] = total[3] ? Math.round(total[channel] / total[3]) : 0;
    pixels[offset + 3] = Math.round(total[3] / (samples * samples) * 255);
  }
  return png(size, pixels);
}

export async function generateIcon() {
  const sizes = [16, 32, 48, 64, 128, 256];
  const images = sizes.map(drawIcon);
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  for (let index = 0; index < sizes.length; index += 1) {
    const cursor = 6 + index * 16;
    header[cursor] = sizes[index] === 256 ? 0 : sizes[index];
    header[cursor + 1] = header[cursor];
    header.writeUInt16LE(1, cursor + 4);
    header.writeUInt16LE(32, cursor + 6);
    header.writeUInt32LE(images[index].length, cursor + 8);
    header.writeUInt32LE(offset, cursor + 12);
    offset += images[index].length;
  }
  await mkdir(path.join(ROOT, 'build'), { recursive: true });
  await mkdir(path.join(ROOT, 'desktop'), { recursive: true });
  await writeFile(path.join(ROOT, 'build', 'icon.ico'), Buffer.concat([header, ...images]));
  await writeFile(path.join(ROOT, 'desktop', 'icon.png'), images.at(-1));
  console.log('图标已生成：build/icon.ico / desktop/icon.png');
}

if (isEntrypoint(import.meta.url)) {
  generateIcon().catch(error => { console.error(error.message); process.exitCode = 1; });
}
