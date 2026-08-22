import { describe, expect, it } from 'vitest';
import { convertClaudeConversation, ClaudeAdapter, convertClaudeList } from '@/core/adapters/claude';

const FIXTURE = {
  uuid: 'c-1',
  name: '写一个脚本',
  created_at: '2026-08-20T10:00:00Z',
  updated_at: '2026-08-20T10:05:00Z',
  chat_messages: [
    {
      uuid: 'u1',
      sender: 'human',
      created_at: '2026-08-20T10:00:10Z',
      content: [{ type: 'text', text: '帮我写个批量重命名脚本' }],
      files: [{ file_name: '需求.txt', extracted_content: '把所有 jpg 改成 png' }],
    },
    {
      uuid: 'a1',
      sender: 'assistant',
      created_at: '2026-08-20T10:01:00Z',
      model: 'claude-sonnet-4-5',
      content: [
        { type: 'thinking', thinking: '用户要 shell 脚本…' },
        { type: 'text', text: '好的，用 bash：\n\n```bash\nfor f in *.jpg; do mv "$f" "${f%.jpg}.png"; done\n```' },
        { type: 'artifact', title: 'rename.sh', content: [{ type: 'text', text: '#!/bin/bash\necho v1' }] },
      ],
      artifacts: [
        {
          title: 'rename.sh',
          versions: [
            { version: 1, content: [{ type: 'text', text: '#!/bin/bash\necho v1' }] },
            { version: 2, content: [{ type: 'text', text: '#!/bin/bash\necho v2' }] },
          ],
        },
      ],
    },
    {
      uuid: 'a2',
      sender: 'assistant',
      created_at: '2026-08-20T10:02:00Z',
      content: [
        { type: 'tool_use', name: 'web_search', input: { query: 'bash rename' } },
        { type: 'text', text: '搜索完成，结论如上。' },
      ],
    },
  ],
};

function convert() {
  return convertClaudeConversation(FIXTURE as never, 'c-1', 'https://claude.ai/chat/c-1');
}

describe('Claude 适配器 · convertClaudeConversation', () => {
  it('角色映射：human→user，assistant→assistant', () => {
    const conv = convert();
    expect(conv.messages[0]!.role).toBe('user');
    expect(conv.messages[1]!.role).toBe('assistant');
  });

  it('thinking 块单独存放，不混入正文', () => {
    const conv = convert();
    const ai = conv.messages[1]!;
    expect(ai.thinking).toContain('shell 脚本');
    expect(ai.text).not.toContain('用户要');
  });

  it('artifact：取最新版本为正文文本，保留全部版本历史', () => {
    const conv = convert();
    const ai = conv.messages[1]!;
    const arts = ai.attachments.filter((a) => a.kind === 'artifact');
    expect(arts.length).toBeGreaterThanOrEqual(2); // content 内联 + artifacts 字段
    const versioned = arts.find((a) => a.versions && a.versions.length === 2);
    expect(versioned?.text).toContain('echo v2');
    expect(versioned?.versions?.[0]!.text).toContain('echo v1');
  });

  it('tool_use 折叠为 details，正文保留', () => {
    const conv = convert();
    const m = conv.messages[2]!;
    expect(m.text).toContain('🛠 工具调用：web_search');
    expect(m.text).toContain('搜索完成');
  });

  it('文件附件提取文本内容', () => {
    const conv = convert();
    expect(conv.messages[0]!.attachments[0]!.name).toBe('需求.txt');
    expect(conv.messages[0]!.attachments[0]!.text).toContain('png');
  });

  it('元信息与模型', () => {
    const conv = convert();
    expect(conv.meta.title).toBe('写一个脚本');
    expect(conv.meta.model).toBe('claude-sonnet-4-5');
    expect(conv.meta.createdAt).toBe(Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000));
  });
});

describe('Claude 适配器 · 历史列表转换', () => {
  it('解析裸数组形状（uuid/name/updated_at）', () => {
    const list = convertClaudeList([
      { uuid: 'u-1', name: '会话一', updated_at: '2026-08-20T10:00:00Z' },
      { uuid: 'u-2', name: '' },
    ]);
    expect(list[0]).toEqual({ id: 'u-1', title: '会话一', updatedAt: Math.floor(Date.parse('2026-08-20T10:00:00Z') / 1000) });
    expect(list[1]!.title).toBe('未命名对话');
  });

  it('兼容 {chat_conversations:[...]} 包装形状', () => {
    const list = convertClaudeList({ chat_conversations: [{ uuid: 'u-3', name: 'x' }] });
    expect(list).toHaveLength(1);
    expect(list[0]!.id).toBe('u-3');
  });
});

describe('Claude 适配器 · URL 解析', () => {
  const adapter = new ClaudeAdapter();
  it('识别 /chat/{uuid}', () => {
    const id = '12345678-90ab-cdef-1234-567890abcdef';
    expect(adapter.getConversationIdFromUrl(`https://claude.ai/chat/${id}`)).toBe(id);
  });
  it('首页返回 null', () => {
    expect(adapter.getConversationIdFromUrl('https://claude.ai/new')).toBeNull();
  });
});
