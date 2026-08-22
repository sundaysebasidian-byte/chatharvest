import type { Enrichment, UnifiedConversation } from '../core/types';

/** popup / content ↔ background 的消息协议（chrome.runtime 消息） */
export type RuntimeMessage =
  | { type: 'chatharvest:enrich'; conversation: UnifiedConversation }
  | { type: 'chatharvest:test-llm' }
  | { type: 'chatharvest:export-markdown'; markdown: string; filename: string }
  | { type: 'chatharvest:export-notion'; conversation: UnifiedConversation; markdown: string }
  | {
      type: 'chatharvest:export-yuque';
      conversation: UnifiedConversation;
      markdown: string;
      existingSlug?: string;
    };

/** popup → content script 的消息（chrome.tabs） */
export type TabMessage =
  | { type: 'chatharvest:scrape' }
  | { type: 'chatharvest:open-batch' };

export interface EnrichResponse {
  ok: boolean;
  enrichment?: Enrichment;
  error?: string;
}

export interface ExportMarkdownResponse {
  ok: boolean;
  error?: string;
}

export interface ExportNotionResponse {
  ok: boolean;
  pageUrl?: string;
  pagesCreated?: number;
  error?: string;
}

export interface ExportYuqueResponse {
  ok: boolean;
  url?: string;
  slug?: string;
  updated?: boolean;
  error?: string;
}

export interface ScrapeResponse {
  ok: boolean;
  conversation?: UnifiedConversation;
  /** api = 内部 API（稳定）；dom = 页面解析（降级，UI 改版后可能不完整） */
  route?: 'api' | 'dom';
  error?: string;
}
