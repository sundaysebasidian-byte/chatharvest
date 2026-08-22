import type { Enrichment, UnifiedConversation } from '../core/types';

/** popup / content ↔ background 的消息协议（chrome.runtime 消息） */
export type RuntimeMessage =
  | { type: 'chatharvest:enrich'; conversation: UnifiedConversation }
  | { type: 'chatharvest:test-llm' }
  | { type: 'chatharvest:export-markdown'; markdown: string; filename: string }
  | {
      type: 'chatharvest:export-notion';
      conversation: UnifiedConversation;
      markdown: string;
    };

/** popup → content script 的消息（chrome.tabs） */
export type TabMessage = { type: 'chatharvest:scrape' };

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
  unchanged?: boolean;
  error?: string;
}

export interface ScrapeResponse {
  ok: boolean;
  conversation?: UnifiedConversation;
  error?: string;
}
