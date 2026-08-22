import { describe, expect, it } from 'vitest';
import { createZip, crc32 } from '@/core/util/zip';

/** 手写最小 ZIP 读取器验证产物结构（不信实现，信格式） */
function readZip(bytes: Uint8Array): Array<{ name: string; content: string }> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();

  // 从尾部找 EOCD
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd).toBeGreaterThan(-1);
  const count = dv.getUint16(eocd + 10, true);
  let ptr = dv.getUint32(eocd + 16, true);

  const out: Array<{ name: string; content: string }> = [];
  for (let n = 0; n < count; n++) {
    expect(dv.getUint32(ptr, true)).toBe(0x02014b50); // 中央目录签名
    const nameLen = dv.getUint16(ptr + 28, true);
    const size = dv.getUint32(ptr + 24, true);
    const localOffset = dv.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));

    // 解析对应本地头
    expect(dv.getUint32(localOffset, true)).toBe(0x04034b50);
    const lNameLen = dv.getUint16(localOffset + 26, true);
    const dataStart = localOffset + 30 + lNameLen;
    const content = decoder.decode(bytes.subarray(dataStart, dataStart + size));
    out.push({ name, content });
    ptr += 46 + nameLen;
  }
  return out;
}

describe('ZIP 写入器', () => {
  it('多文件 + 中文文件名往返一致', () => {
    const entries = [
      { name: 'ChatGPT-快速排序-20260822.md', content: '# 标题\n\n中文内容 🎉' },
      { name: 'Claude-部署笔记.md', content: '```bash\nnpm test\n```' },
    ];
    const zip = createZip(entries);
    const parsed = readZip(zip);
    expect(parsed).toEqual(entries);
  });

  it('空内容与空列表不炸', () => {
    expect(readZip(createZip([]))).toEqual([]);
    const [one] = readZip(createZip([{ name: 'empty.md', content: '' }]));
    expect(one).toEqual({ name: 'empty.md', content: '' });
  });

  it('crc32 与标准值一致（"123456789" → 0xCBF43926）', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('产物以 PK 签名开头', () => {
    const zip = createZip([{ name: 'a.md', content: 'x' }]);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
  });
});
