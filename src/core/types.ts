/** 支持的 AI 平台 */
export type Platform = 'chatgpt' | 'claude' | 'deepseek';

export const PLATFORM_LABELS: Record<Platform, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  deepseek: 'DeepSeek',
};

export type Role = 'user' | 'assistant' | 'system' | 'tool';

export interface ArtifactVersion {
  version: number | string;
  title?: string;
  text: string;
}

export interface MessageAttachment {
  kind: 'image' | 'file' | 'artifact';
  name: string;
  mimeType?: string;
  /** 远程地址（可能需要登录态才能访问） */
  url?: string;
  /** 文本类附件/工件的内容 */
  text?: string;
  /** artifact 的历史版本（含当前版） */
  versions?: ArtifactVersion[];
}

export interface UnifiedMessage {
  id: string;
  role: Role;
  /** Markdown 正文 */
  text: string;
  /** 思考过程（reasoning） */
  thinking?: string;
  /** epoch 秒 */
  createdAt?: number;
  model?: string;
  attachments: MessageAttachment[];
}

export interface ConversationMeta {
  id: string;
  platform: Platform;
  title: string;
  url: string;
  model?: string;
  createdAt?: number;
  updatedAt?: number;
  messageCount: number;
}

export interface CodeInventoryItem {
  language: string;
  command: string;
}

export interface Enrichment {
  summary?: string;
  tags: string[];
  actionItems: string[];
  codeInventory: CodeInventoryItem[];
  generatedBy: 'llm' | 'rules';
  generatedAt: number;
}

export interface UnifiedConversation {
  meta: ConversationMeta;
  messages: UnifiedMessage[];
}

export type ExportTarget = 'markdown' | 'notion' | 'clipboard';

/** 导出历史记录（仅存元信息，不存正文） */
export interface ExportRecord {
  /** `${platform}:${conversationId}` */
  key: string;
  fingerprint: string;
  title: string;
  platform: Platform;
  url: string;
  exportedAt: number;
  target: ExportTarget;
  notionPageUrl?: string;
}
