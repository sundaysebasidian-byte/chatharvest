import type { ListedConversation, Platform, UnifiedConversation } from '../types';

export class AdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdapterError';
  }
}

/**
 * 每个平台一个适配器。
 * 首选 fetchConversation（内部 API，拿原始 JSON，抗 UI 改版）；
 * 失败或平台无稳定 API 时降级 scrapeFromDOM（解析已打开的对话页）。
 * 两条路线都必须在 content script（与页面同源）环境中执行。
 */
export interface PlatformAdapter {
  readonly platform: Platform;
  readonly hostnames: string[];
  /** 从 URL 提取对话 ID；不在对话页时返回 null */
  getConversationIdFromUrl(url: string): string | null;
  fetchConversation(conversationId: string): Promise<UnifiedConversation>;
  /** doc 作为参数传入便于单元测试；url 用于回填元信息 */
  scrapeFromDOM(doc: Document, url: string): Promise<UnifiedConversation>;
  /** 历史对话列表（批量导出用）；无稳定列表 API 的平台可不实现 */
  listConversations?(max: number): Promise<ListedConversation[]>;
}

/** 同源 fetch 的公共封装（携带登录态 cookie + 15s 超时） */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    signal: AbortSignal.timeout(15_000),
    ...init,
  });
  if (!res.ok) {
    throw new AdapterError(`API ${path} 请求失败（HTTP ${res.status}）`);
  }
  return (await res.json()) as T;
}
