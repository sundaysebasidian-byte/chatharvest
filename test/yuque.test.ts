import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  exportConversationToYuque,
  YuqueClient,
  YuqueApiError,
} from '@/core/renderers/yuque';
import type { UnifiedConversation } from '@/core/types';

const conv: UnifiedConversation = {
  meta: { id: 'c1', platform: 'claude', title: '部署脚本', url: 'https://claude.ai/chat/c1', messageCount: 1 },
  messages: [{ id: 'm1', role: 'user', text: '写个脚本', attachments: [] }],
};

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
}

function mockYuque(responses: Array<{ status: number; body: any }>) {
  const calls: Call[] = [];
  let i = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(init.body as string) : null,
    });
    const r = responses[Math.min(i++, responses.length - 1)]!;
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe('YuqueClient', () => {
  it('携带 X-AuthToken 与 JSON 体', async () => {
    const { calls } = mockYuque([{ status: 200, body: { data: { login: 'seb' } } }]);
    const client = new YuqueClient('tok-1', 'https://y.test/api/v2');
    expect(await client.ping()).toBe('seb');
    expect(calls[0]!.url).toBe('https://y.test/api/v2/user');
    expect(calls[0]!.headers['X-AuthToken']).toBe('tok-1');
  });

  it('非 2xx 抛出带状态码的错误', async () => {
    mockYuque([{ status: 401, body: { message: '无效 token' } }]);
    const client = new YuqueClient('bad', 'https://y.test/api/v2');
    await expect(client.ping()).rejects.toThrow(YuqueApiError);
  });
});

describe('exportConversationToYuque', () => {
  it('无 slug → POST 新建，返回文档 URL 与 slug', async () => {
    const { calls } = mockYuque([{ status: 200, body: { data: { slug: 'abc123', title: 'x' } } }]);
    const r = await exportConversationToYuque({ token: 't', namespace: 'u/repo' }, conv, '# md');
    expect(r.updated).toBe(false);
    expect(r.slug).toBe('abc123');
    expect(r.url).toBe('https://www.yuque.com/u/repo/abc123');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toContain('/repos/u/repo/docs');
    expect(calls[0]!.body.title).toBe('部署脚本');
    expect(calls[0]!.body.format).toBe('markdown');
  });

  it('有 slug → PUT 更新同一篇文档（增量）', async () => {
    const { calls } = mockYuque([{ status: 200, body: { data: { slug: 'abc123' } } }]);
    const r = await exportConversationToYuque({ token: 't', namespace: 'u/repo' }, conv, '# md v2', 'abc123');
    expect(r.updated).toBe(true);
    expect(calls[0]!.method).toBe('PUT');
    expect(calls[0]!.url).toContain('/repos/u/repo/docs/abc123');
  });

  it('未配置抛错', async () => {
    await expect(exportConversationToYuque({ token: '', namespace: '' }, conv, 'x')).rejects.toThrow(
      /未配置/,
    );
  });
});
