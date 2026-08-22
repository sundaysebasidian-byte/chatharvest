// 零依赖生成扩展图标：渐变圆角底 + 白色文档 + 三条内容线
// 用法：node scripts/gen-icons.mjs  → src/public/icon/{16,32,48,128}.png
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── PNG 编码 ──
const CRC_TABLE = (() => {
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
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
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

function encodePng(size, pixels /* RGBA Uint8Array */) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    Buffer.from(pixels.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── 绘制 ──
function inRoundedRect(x, y, size, r) {
  const cx = size / 2, cy = size / 2, half = size / 2;
  const dx = Math.max(Math.abs(x + 0.5 - cx) - (half - r), 0);
  const dy = Math.max(Math.abs(y + 0.5 - cy) - (half - r), 0);
  return dx * dx + dy * dy <= r * r;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function drawIcon(size) {
  const px = new Uint8Array(size * size * 4);
  const r = size * 0.22;
  // 文档区域（白色圆角矩形，带折角）
  const docL = size * 0.3, docR = size * 0.7, docT = size * 0.18, docB = size * 0.82;
  const docR2 = size * 0.12;
  const fold = size * 0.12; // 右上折角
  // 三条内容线（文档内，用品牌色）
  const lines = [
    [size * 0.38, size * 0.4, size * 0.62],
    [size * 0.38, size * 0.52, size * 0.62],
    [size * 0.38, size * 0.64, size * 0.54],
  ];
  const lineH = Math.max(1, size * 0.05);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const fx = x + 0.5, fy = y + 0.5;
      if (!inRoundedRect(x, y, size, r)) {
        px[i + 3] = 0; // 透明
        continue;
      }
      // 渐变底：靛蓝 → 紫
      const t = (fx + fy) / (2 * size);
      let R = Math.round(mix(99, 168, t));
      let G = Math.round(mix(102, 85, t));
      let B = Math.round(mix(241, 247, t));

      // 文档主体
      const inDoc =
        fx >= docL && fx <= docR && fy >= docT && fy <= docB &&
        !(fx > docR - fold && fy < docT + fold && fx - (docR - fold) + (docT + fold - fy) > 0);
      if (inDoc) {
        // 内容线用底色（近似渐变位置色）
        const onLine = lines.some(([lx0, ly, lx1]) => fx >= lx0 && fx <= lx1 && Math.abs(fy - ly) <= lineH / 2);
        if (onLine) {
          R = Math.round(mix(99, 168, t) * 0.55 + 60);
          G = Math.round(mix(102, 85, t) * 0.55 + 40);
          B = Math.round(mix(241, 247, t) * 0.55 + 110);
        } else {
          R = G = B = 255;
        }
      }
      px[i] = R;
      px[i + 1] = G;
      px[i + 2] = B;
      px[i + 3] = 255;
    }
  }
  return encodePng(size, px);
}

const outDir = join(root, 'src', 'public', 'icon');
mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(outDir, `${size}.png`), drawIcon(size));
  console.log(`✓ icon/${size}.png`);
}
