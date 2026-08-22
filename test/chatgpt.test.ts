import { describe, expect, it } from 'vitest';
import { convertChatGPTConversation, ChatGPTAdapter, convertChatGPTList } from '@/core/adapters/chatgpt';
import type { UnifiedConversation } from '@/core/types';

/** 模拟 backend-api/conversation 响应：含分支（regenerate）、隐藏 system、多模态图片 */
const FIXTURE = {
  title: 'React 性能优化',
  create_time: 1755800000,
  update_time: 1755800600,
  current_node: 'n4',
  mapping: {
    root: { id: 'root', children: ['n1'] },
    n1: {
      id: 'n1',
      parent: 'root',
      children: ['n2a', 'n2b'],
      message: {
        id: 'm1',
        author: { role: 'user' },
        create_time: 1755800001,
        content: { content_type: 'text', parts: ['如何优化 React 列表渲染？'] },
      },
    },
    // 被 regenerate 淘汰的分支（不在当前链上）
    n2a: {
      id: 'n2a',
      parent: 'n1',
      children: [],
      message: {
        id: 'm2a',
        author: { role: 'assistant' },
        content: { content_type: 'text', parts: ['旧版本的回答（应被忽略）'] },
        metadata: { model_slug: 'gpt-4o' },
      },
    },
    n2b: {
      id: 'n2b',
      parent: 'n1',
      children: ['n3'],
      message: {
        id: 'm2b',
        author: { role: 'system' },
        content: { content_type: 'text', parts: ['内部系统消息'] },
        metadata: { is_visually_hidden_from_conversation: true },
      },
    },
    n3: {
      id: 'n3',
      parent: 'n2b',
      children: ['n4'],
      message: {
        id: 'm3',
        author: { role: 'assistant' },
        create_time: 1755800030,
        content: {
          content_type: 'multimodal_text',
          parts: [
            '可以用虚拟化：\n\n',
            { content_type: 'image_asset_pointer', asset_pointer: 'file-service://img1' },
            '\n参考上图。',
          ],
        },
        metadata: { model_slug: 'gpt-4o' },
      },
    },
    n4: {
      id: 'n4',
      parent: 'n3',
      children: [],
      message: {
        id: 'm4',
        author: { role: 'user' },
        content: { content_type: 'text', parts: ['明白了，谢谢！'] },
      },
    },
  },
};

function convert(): UnifiedConversation {
  return convertChatGPTConversation(FIXTURE as never, 'conv-123', 'https://chatgpt.com/c/conv-123');
}

describe('ChatGPT 适配器 · convertChatGPTConversation', () => {
  it('只导出当前激活分支（regenerate 分支被忽略）', () => {
    const conv = convert();
    const texts = conv.messages.map((m) => m.text);
    expect(texts).not.toContain('旧版本的回答（应被忽略）');
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('过滤隐藏的 system 消息', () => {
    const conv = convert();
    expect(conv.messages.some((m) => m.role === 'system')).toBe(false);
  });

  it('多模态消息：文本拼接 + 图片进附件', () => {
    const conv = convert();
    const ai = conv.messages[1]!;
    expect(ai.text).toContain('虚拟化');
    expect(ai.text).toContain('参考上图');
    expect(ai.attachments).toHaveLength(1);
    expect(ai.attachments[0]!.kind).toBe('image');
  });

  it('元信息：标题/模型/时间/消息数', () => {
    const conv = convert();
    expect(conv.meta.title).toBe('React 性能优化');
    expect(conv.meta.model).toBe('gpt-4o');
    expect(conv.meta.createdAt).toBe(1755800000);
    expect(conv.meta.messageCount).toBe(3);
  });

  it('空对话抛错', () => {
    expect(() =>
      convertChatGPTConversation({ mapping: {}, current_node: '' }, 'x', 'https://chatgpt.com/c/x'),
    ).toThrow();
  });
});

describe('ChatGPT 适配器 · 历史列表转换', () => {
  it('解析 {items:[...]} 形状并保留更新时间', () => {
    const list = convertChatGPTList({
      items: [
        { id: 'id-1', title: '对话一', update_time: 1755800000 },
        { id: 'id-2', title: '', update_time: 1755900000 },
      ],
      total: 2,
    });
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({ id: 'id-1', title: '对话一', updatedAt: 1755800000 });
    expect(list[1]!.title).toBe('未命名对话');
  });

  it('兼容裸数组形状并过滤无 id 项', () => {
    const list = convertChatGPTList([{ id: 'a', title: 'x' }, { title: '无id应被过滤' }]);
    expect(list).toHaveLength(1);
  });
});

describe('ChatGPT 适配器 · URL 解析', () => {
  const adapter = new ChatGPTAdapter();

  it('识别标准 /c/ 路径', () => {
    const id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
    expect(adapter.getConversationIdFromUrl(`https://chatgpt.com/c/${id}`)).toBe(id);
    expect(adapter.getConversationIdFromUrl(`https://chatgpt.com/g/g-xx/c/${id}?model=b`)).toBe(id);
  });

  it('非对话页返回 null', () => {
    expect(adapter.getConversationIdFromUrl('https://chatgpt.com/')).toBeNull();
  });

  it('hostnames 覆盖新旧域名', () => {
    expect(adapter.hostnames).toContain('chatgpt.com');
    expect(adapter.hostnames).toContain('chat.openai.com');
  });
});
