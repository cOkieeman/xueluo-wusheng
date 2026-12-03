/**
 * Generates crisp 256x256 PNG and Windows .ico desktop application icons
 * for 《哀鸿 · 雪落无声》 using only Node built-ins (no native dependencies).
 * Design: Ink-Pine (#15231B) rounded seal tile, antique brass (#DFC492) classical
 * 回 geometric frame, and restrained cinnabar (#964A2B) center seal mark.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../electron');

const SIZE = 256;

// Precompute CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function wrapPngInIco(pngBuf) {
  // Standard ICO header (6 bytes) + 1 directory entry (16 bytes) + PNG payload
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(1, 4); // count = 1
  header[6] = 0; // 0 represents 256px width
  header[7] = 0; // 0 represents 256px height
  header[8] = 0; // palette count
  header[9] = 0; // reserved
  header.writeUInt16LE(1, 10); // color planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(pngBuf.length, 14); // image bytes
  header.writeUInt32LE(22, 18); // offset to image data
  return Buffer.concat([header, pngBuf]);
}

function signedRoundedRect(x, y, halfW, halfH, r) {
  const qx = Math.abs(x) - halfW + r;
  const qy = Math.abs(y) - halfH + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
  );
}

function blendPixel(buf, idx, r, g, b, a) {
  if (a <= 0) return;
  const srcA = a / 255;
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function renderIconRgba() {
  const rgba = Buffer.alloc(SIZE * SIZE * 4);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const idx = (y * SIZE + x) * 4;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;

      // 1. Rounded square Ink-Pine base tile (#15231B with subtle center-top lift)
      const tileDist = signedRoundedRect(dx, dy, 114, 114, 34);
      if (tileDist < 1.5) {
        const cov = Math.max(0, Math.min(1, 0.5 - tileDist));
        const radial = Math.max(0, 1 - Math.hypot(dx, dy + 24) / 180);
        const r = Math.round(21 + radial * 14);
        const g = Math.round(35 + radial * 22);
        const b = Math.round(27 + radial * 16);
        blendPixel(rgba, idx, r, g, b, Math.round(cov * 255));
      }

      // 2. Subtle concentric moon-ring watermark (echoing 《翩翩集》)
      const ringDist = Math.abs(Math.hypot(dx, dy) - 82);
      if (tileDist < -2 && ringDist < 1.2) {
        const cov = Math.max(0, 1 - ringDist / 1.2);
        blendPixel(rgba, idx, 223, 196, 146, Math.round(cov * 38));
      }

      // 3. Outer antique-brass 回 frame (#DFC492, 6px stroke)
      const outerStroke = Math.abs(signedRoundedRect(dx, dy, 76, 76, 6)) - 3.2;
      if (outerStroke < 1.2) {
        const cov = Math.max(0, Math.min(1, 0.5 - outerStroke));
        blendPixel(rgba, idx, 223, 196, 146, Math.round(cov * 238));
      }

      // 4. Inner antique-brass 回 frame (#AD8B52, 5px stroke)
      const innerStroke = Math.abs(signedRoundedRect(dx, dy, 40, 40, 3)) - 2.6;
      if (innerStroke < 1.2) {
        const cov = Math.max(0, Math.min(1, 0.5 - innerStroke));
        blendPixel(rgba, idx, 223, 196, 146, Math.round(cov * 218));
      }

      // 5. Restrained cinnabar center seal square (#964A2B with subtle bright core)
      const sealDist = signedRoundedRect(dx, dy, 15, 15, 2.5);
      if (sealDist < 1.2) {
        const cov = Math.max(0, Math.min(1, 0.5 - sealDist));
        blendPixel(rgba, idx, 168, 76, 46, Math.round(cov * 255));
      }

      // 6. Subtle outer brass bevel along rounded tile perimeter
      const edgeRing = Math.abs(tileDist + 2.5) - 1.0;
      if (edgeRing < 1.2 && tileDist < 0) {
        const cov = Math.max(0, Math.min(1, 0.5 - edgeRing));
        blendPixel(rgba, idx, 223, 196, 146, Math.round(cov * 110));
      }
    }
  }
  return rgba;
}

fs.mkdirSync(outDir, { recursive: true });
const rgba = renderIconRgba();
const pngBuf = encodePng(SIZE, SIZE, rgba);
const icoBuf = wrapPngInIco(pngBuf);

const pngPath = path.join(outDir, 'icon.png');
const icoPath = path.join(outDir, 'icon.ico');
fs.writeFileSync(pngPath, pngBuf);
fs.writeFileSync(icoPath, icoBuf);
console.log(`[icon] generated ${pngPath} (${pngBuf.length} B) and ${icoPath} (${icoBuf.length} B)`);
