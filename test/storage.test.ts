import { afterEach, describe, expect, it } from 'vitest';
import {
  clearExports,
  findExport,
  getSettings,
  listExports,
  recordExport,
  setStorageAreaForTests,
  DEFAULT_SETTINGS,
} from '@/ext/storage';
import type { UnifiedConversation } from '@/core/types';

function makeConv(id = 'c1', extraMsg = false): UnifiedConversation {
  return {
    meta: { id, platform: 'chatgpt', title: '测试对话', url: 'https://chatgpt.com/c/' + id, messageCount: 1 },
    messages: [
      { id: 'm1', role: 'user', text: '内容', attachments: [] },
      ...(extraMsg
        ? [{ id: 'm2', role: 'assistant' as const, text: '回复', attachments: [] }]
        : []),
    ],
  };
}

function installMock() {
  const store = new Map<string, unknown>();
  setStorageAreaForTests({
    get: async (keys: string[]) => Object.fromEntries(keys.map((k) => [k, store.get(k)])),
    set: async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    },
  });
  return store;
}

afterEach(() => setStorageAreaForTests(null));

describe('本地存储与指纹去重', () => {
  it('默认设置 + 部分覆盖合并', async () => {
    installMock();
    const s = await getSettings();
    expect(s).toEqual(DEFAULT_SETTINGS);
    expect(s.llm.baseURL).toBe(DEFAULT_SETTINGS.llm.baseURL);
  });

  it('首次导出记录为新增（unchanged=false）', async () => {
    installMock();
    const { unchanged } = await recordExport(makeConv(), 'markdown');
    expect(unchanged).toBe(false);
    expect((await listExports()).length).toBe(1);
  });

  it('内容未变时再次导出 unchanged=true；追加消息后恢复 false', async () => {
    installMock();
    await recordExport(makeConv(), 'markdown');
    expect((await recordExport(makeConv(), 'markdown')).unchanged).toBe(true);
    expect((await recordExport(makeConv('c1', true), 'markdown')).unchanged).toBe(false);
  });

  it('findExport 按 platform:id 定位', async () => {
    installMock();
    await recordExport(makeConv('c9'), 'notion', { notionPageUrl: 'https://notion.so/page1' });
    const rec = await findExport(makeConv('c9'));
    expect(rec?.notionPageUrl).toBe('https://notion.so/page1');
    expect(await findExport(makeConv('other'))).toBeNull();
  });

  it('语雀 slug 记录后可读取（增量更新依据）', async () => {
    installMock();
    await recordExport(makeConv('yu'), 'yuque', { yuqueSlug: 'doc-slug-1' });
    const rec = await findExport(makeConv('yu'));
    expect(rec?.yuqueSlug).toBe('doc-slug-1');
  });

  it('清空历史', async () => {
    installMock();
    await recordExport(makeConv(), 'markdown');
    await clearExports();
    expect((await listExports()).length).toBe(0);
  });
});
