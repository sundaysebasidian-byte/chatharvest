import { describe, expect, it } from 'vitest';
import {
  buildFilename,
  fingerprint,
  renderMarkdown,
  defaultRenderOptions,
} from '@/core/renderers/markdown';
import type { Enrichment, UnifiedConversation } from '@/core/types';

const conv: UnifiedConversation = {
  meta: {
    id: 'c1',
    platform: 'chatgpt',
    title: '标题: 带冒号与"引号"',
    url: 'https://chatgpt.com/c/c1',
    model: 'gpt-4o',
    createdAt: 1755800000,
    updatedAt: 1755800600,
    messageCount: 2,
  },
  messages: [
    { id: 'm1', role: 'user', text: '给我一个 **快速排序**', attachments: [] },
    {
      id: 'm2',
      role: 'assistant',
      text: '如下：\n\n```python\ndef qs(a):\n    return a\n```',
      thinking: '先想基准…',
      createdAt: 1755800060,
      model: 'gpt-4o',
      attachments: [],
    },
  ],
};

const enrich: Enrichment = {
  summary: '用户要快速排序实现',
  tags: ['编程开发', 'python'],
  actionItems: ['确认输入规模'],
  codeInventory: [{ language: 'python', command: 'def qs(a):' }],
  generatedBy: 'rules',
  generatedAt: 1755800700,
};

describe('Markdown 渲染器', () => {
  it('frontmatter：YAML 特殊字符正确转义、加工信息写入', () => {
    const md = renderMarkdown(conv, enrich);
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain(`title: '标题: 带冒号与"引号"'`);
    expect(md).toContain('platform: chatgpt');
    expect(md).toContain('tags: [编程开发, python]');
    expect(md).toContain('summary:');
  });

  it('callout 模式：消息体与代码块逐行加 > 前缀', () => {
    const md = renderMarkdown(conv, enrich, defaultRenderOptions());
    expect(md).toContain('> [!chat-user] 🧑 用户');
    expect(md).toContain('> [!chat-ai] 🤖 gpt-4o');
    expect(md).toContain('> ```python');
  });

  it('非 callout 模式：用标题分节', () => {
    const md = renderMarkdown(conv, null, { useCallouts: false });
    expect(md).toContain('### 🧑 用户');
    expect(md).not.toContain('[!chat-ai]');
  });

  it('思考过程折叠块', () => {
    const md = renderMarkdown(conv, null, { includeThinking: true });
    expect(md).toContain('<details><summary>🧠 思考过程</summary>');
    const off = renderMarkdown(conv, null, { includeThinking: false });
    expect(off).not.toContain('思考过程');
  });

  it('部分导出：只保留选中消息', () => {
    const md = renderMarkdown(conv, null, { selectedIds: ['m1'] });
    expect(md).toContain('快速排序');
    expect(md).not.toContain('def qs');
  });

  it('加工头包含摘要/标签/行动项/代码清单', () => {
    const md = renderMarkdown(conv, enrich);
    expect(md).toContain('> [!summary]');
    expect(md).toContain('#编程开发');
    expect(md).toContain('- [ ] 确认输入规模');
    expect(md).toContain('`def qs(a):`');
  });

  it('文件名：平台前缀 + 标题清洗 + 时间戳', () => {
    const name = buildFilename(conv);
    expect(name).toMatch(/^ChatGPT-标题 带冒号与引号-.*\.md$/);
    expect(name).not.toMatch(/[:"]/);
  });

  it('指纹：内容变化则指纹变化', () => {
    const fp1 = fingerprint(conv);
    const longer: UnifiedConversation = {
      ...conv,
      messages: [...conv.messages, { id: 'm3', role: 'user', text: '追加', attachments: [] }],
    };
    expect(fingerprint(longer)).not.toBe(fp1);
    expect(fingerprint(conv)).toBe(fp1);
  });
});
