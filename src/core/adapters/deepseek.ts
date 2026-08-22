import type { UnifiedConversation, UnifiedMessage } from '../types';
import { AdapterError, type PlatformAdapter } from './base';
import { domToMarkdown } from './dom-to-md';

/**
 * DeepSeek 适配器 —— 实验性（DOM 模式）。
 *
 * DeepSeek 网页端的对话接口需要动态的 PoW/风控头，没有稳定的内部 API 可走，
 * 因此只提供 DOM 解析，且选择器是候选列表 + 角色启发式推断：
 * 页面改版后可能失效，失败时给出明确指引。
 */

/** 历史上出现过的消息容器选择器（按优先级尝试） */
const CONTAINER_CANDIDATES = [
  '[data-testid="chat-message"]',
  'div[class*="message-container"]',
  'div[class*="messageContainer"]',
  'div[class*="chat-message"]',
  'div[class*="msg-content"]',
  'div[class*="MessageContainer"]',
  'div[class*="ds-message"]',
  'div[class*="message-item"]',
];

const USER_HINTS = ['user-message', 'userMessage', 'UserMessage', 'human', 'query-content'];
const AI_HINTS = ['ai-message', 'aiMessage', 'answer', 'markdown-body', 'response'];

function classifyRole(el: HTMLElement): 'user' | 'assistant' | null {
  const sig = `${el.className} ${el.getAttribute('data-testid') ?? ''} ${
    el.parentElement?.className ?? ''
  }`;
  if (USER_HINTS.some((h) => sig.includes(h))) return 'user';
  if (AI_HINTS.some((h) => sig.includes(h))) return 'assistant';
  // DeepSeek 的 AI 回复一般带复制/重试按钮组，作为 assistant 的辅助判据
  if (el.querySelector('[class*="copy"], [class*="retry"], [class*="regenerate"]')) {
    return 'assistant';
  }
  // Markdown 渲染容器（代码块/表格）通常只出现在 AI 回复里
  if (el.querySelector('pre code, table')) return 'assistant';
  return null;
}

export class DeepSeekAdapter implements PlatformAdapter {
  readonly platform = 'deepseek' as const;
  readonly hostnames = ['chat.deepseek.com'];

  getConversationIdFromUrl(url: string): string | null {
    const m = url.match(/\/a\/chat\/s\/([0-9a-f-]{10,})/i);
    return m ? m[1] : null;
  }

  /**
   * DeepSeek 没有可稳定调用的内部 API（PoW 校验），永远走 DOM。
   * 抛出特定错误让上层直接进入 scrapeFromDOM。
   */
  async fetchConversation(): Promise<UnifiedConversation> {
    throw new AdapterError('deepseek-api-unavailable');
  }

  async scrapeFromDOM(doc: Document, url: string): Promise<UnifiedConversation> {
    let containers: HTMLElement[] = [];
    for (const selector of CONTAINER_CANDIDATES) {
      containers = Array.from(doc.querySelectorAll<HTMLElement>(selector));
      if (containers.length > 0) break;
    }
    if (containers.length === 0) {
      throw new AdapterError(
        'DeepSeek：未识别到消息容器（页面结构可能已更新），请通过工具栏图标尝试或反馈 issue',
      );
    }

    const messages: UnifiedMessage[] = [];
    for (const el of containers) {
      const role = classifyRole(el);
      if (!role) continue;
      const text = domToMarkdown(el).trim();
      if (!text) continue;
      messages.push({ id: `dom-${messages.length}`, role, text, attachments: [] });
    }
    if (messages.length === 0) {
      throw new AdapterError('DeepSeek：找到了容器但无法区分用户/AI 消息');
    }

    const id = this.getConversationIdFromUrl(url) ?? `dom-${Date.now()}`;
    const title =
      doc.querySelector('[class*="chat-title"], [aria-label*="对话"]')?.textContent?.trim() ||
      messages[0]!.text.slice(0, 40);

    return {
      meta: { id, platform: 'deepseek', title, url, messageCount: messages.length },
      messages,
    };
  }
}
