import type { PlatformAdapter } from './base';
import { ChatGPTAdapter } from './chatgpt';
import { ClaudeAdapter } from './claude';
import { DeepSeekAdapter } from './deepseek';
import type { UnifiedConversation } from '../types';

export const adapters: PlatformAdapter[] = [
  new ChatGPTAdapter(),
  new ClaudeAdapter(),
  new DeepSeekAdapter(),
];

export function adapterForUrl(url: string): PlatformAdapter | null {
  try {
    const host = new URL(url).hostname;
    return adapters.find((a) => a.hostnames.includes(host)) ?? null;
  } catch {
    return null;
  }
}

export class ScrapeError extends Error {
  constructor(
    message: string,
    readonly adapter: PlatformAdapter | null,
    readonly fallbackUsed: boolean,
  ) {
    super(message);
  }
}

export interface ScrapeResult {
  conversation: UnifiedConversation;
  /** 实际使用的抓取路线：api = 内部 API（稳定），dom = 页面解析（降级） */
  route: 'api' | 'dom';
}

/**
 * 抓取当前页面对应的对话：优先走平台内部 API（抗 UI 改版），失败则降级解析 DOM。
 * 必须在 content script（页面同源）环境中调用。
 */
export async function scrapeCurrentConversation(location: Location): Promise<ScrapeResult> {
  const adapter = adapterForUrl(location.href);
  if (!adapter) throw new ScrapeError(`不支持的站点：${location.hostname}`, null, false);

  const id = adapter.getConversationIdFromUrl(location.href);
  let conversation: UnifiedConversation | null = null;
  let lastError: unknown = null;

  if (id) {
    try {
      conversation = await adapter.fetchConversation(id);
    } catch (err) {
      lastError = err;
    }
  }
  if (!conversation) {
    try {
      conversation = await adapter.scrapeFromDOM(document, location.href);
    } catch (err) {
      lastError = err;
    }
  }
  if (!conversation) {
    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    throw new ScrapeError(
      `${detail || '无法解析当前对话'}。若页面刚改版，请提 issue 反馈。`,
      adapter,
      !!id,
    );
  }
  conversation.meta.url = location.href.split('#')[0];
  return { conversation, route: id && conversation ? (lastError ? 'dom' : 'api') : 'dom' };
}

export type { PlatformAdapter } from './base';
