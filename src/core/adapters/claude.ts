import type {
  ListedConversation,
  MessageAttachment,
  UnifiedConversation,
  UnifiedMessage,
} from '../types';
import { AdapterError, apiFetch, type PlatformAdapter } from './base';
import { domToMarkdown } from './dom-to-md';

/** claude.ai 内部 API 的原始结构（关键字段） */
interface ClaudeContentBlock {
  type?: string;
  text?: string;
  thinking?: string;
  name?: string;
  input?: unknown;
  content?: unknown; // artifact
  source?: Record<string, any>;
  file_name?: string;
  extracted_content?: string;
}

interface ClaudeMessage {
  uuid: string;
  sender?: string;
  created_at?: string;
  model?: string;
  content?: ClaudeContentBlock[] | ClaudeContentBlock | string;
  files?: Array<{ file_name?: string; extracted_content?: string }>;
  attachments?: Array<{ file_name?: string; extracted_content?: string }>;
  artifacts?: ClaudeArtifactRaw[];
}

interface ClaudeArtifactRaw {
  title?: string;
  version?: number;
  versions?: Array<{ version?: number; index?: number; content?: unknown }>;
  content?: unknown;
}

interface ClaudeConversation {
  uuid?: string;
  name?: string;
  created_at?: string;
  updated_at?: string;
  chat_messages?: ClaudeMessage[];
}

/** artifact 的 content 可能是字符串、[{type:'text',text}] 或嵌套对象 */
function artifactText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(artifactText).join('\n');
  if (content && typeof content === 'object') {
    const obj = content as Record<string, any>;
    if (typeof obj.text === 'string') return obj.text;
    if (obj.content) return artifactText(obj.content);
  }
  return '';
}

function artifactVersions(raw: ClaudeArtifactRaw): MessageAttachment {
  const title = raw.title || 'artifact';
  const versions = (raw.versions ?? [])
    .map((v, i) => ({
      version: v.version ?? v.index ?? i + 1,
      title,
      text: artifactText(v.content),
    }))
    .filter((v) => v.text);
  if (versions.length > 0) {
    return { kind: 'artifact', name: title, text: versions.at(-1)?.text, versions };
  }
  const single = artifactText(raw.content);
  return { kind: 'artifact', name: title, text: single, versions: single ? [{ version: 1, title, text: single }] : [] };
}

function contentToMessage(msg: ClaudeMessage, index: number): UnifiedMessage | null {
  const role = msg.sender === 'human' ? 'user' : msg.sender === 'assistant' ? 'assistant' : null;
  if (!role) return null;

  const blocks: ClaudeContentBlock[] = Array.isArray(msg.content)
    ? msg.content
    : msg.content && typeof msg.content === 'object'
      ? [msg.content as ClaudeContentBlock]
      : msg.content
        ? [{ type: 'text', text: String(msg.content) }]
        : [];

  const textParts: string[] = [];
  const attachments: MessageAttachment[] = [];
  let thinking = '';
  let imageIndex = 0;

  for (const block of blocks) {
    switch (block.type) {
      case 'text':
        if (block.text) textParts.push(block.text);
        break;
      case 'thinking':
        if (block.thinking) thinking += (thinking ? '\n\n' : '') + block.thinking;
        break;
      case 'image':
        imageIndex += 1;
        attachments.push({ kind: 'image', name: block.file_name || `image-${imageIndex}` });
        break;
      case 'document':
        attachments.push({
          kind: 'file',
          name: block.file_name || 'document',
          text: block.extracted_content,
        });
        break;
      case 'artifact':
        attachments.push(artifactVersions(block as unknown as ClaudeArtifactRaw));
        break;
      case 'tool_use':
        textParts.push(
          `\n<details><summary>🛠 工具调用：${block.name ?? 'tool'}</summary>\n\n\`\`\`json\n${JSON.stringify(block.input ?? {}, null, 2)}\n\`\`\`\n\n</details>`,
        );
        break;
      case 'tool_result':
        // 工具结果通常冗长，折叠保留
        textParts.push(
          `\n<details><summary>📤 工具结果</summary>\n\n${artifactText((block as any).content).slice(0, 4000)}\n\n</details>`,
        );
        break;
      default:
        break;
    }
  }

  for (const f of [...(msg.files ?? []), ...(msg.attachments ?? [])]) {
    attachments.push({
      kind: 'file',
      name: f.file_name || 'file',
      text: f.extracted_content,
    });
  }
  for (const art of msg.artifacts ?? []) {
    attachments.push(artifactVersions(art));
  }

  const text = textParts.join('\n\n').trim();
  if (!text && !thinking && attachments.length === 0) return null;

  return {
    id: msg.uuid || `claude-${index}`,
    role,
    text,
    thinking: thinking || undefined,
    createdAt: msg.created_at ? Math.floor(Date.parse(msg.created_at) / 1000) || undefined : undefined,
    model: role === 'assistant' ? msg.model : undefined,
    attachments,
  };
}

/** 纯转换：原始 JSON → 统一模型（可单测） */
export function convertClaudeConversation(
  raw: ClaudeConversation,
  conversationId: string,
  url: string,
): UnifiedConversation {
  const messages = (raw.chat_messages ?? [])
    .map(contentToMessage)
    .filter((m): m is UnifiedMessage => m !== null);

  if (messages.length === 0) throw new AdapterError('Claude：对话为空或结构无法识别');

  const model = messages.find((m) => m.model)?.model;
  return {
    meta: {
      id: conversationId,
      platform: 'claude',
      title: raw.name?.trim() || messages[0]!.text.slice(0, 40) || '未命名对话',
      url,
      model,
      createdAt: raw.created_at ? Math.floor(Date.parse(raw.created_at) / 1000) || undefined : undefined,
      updatedAt: raw.updated_at ? Math.floor(Date.parse(raw.updated_at) / 1000) || undefined : undefined,
      messageCount: messages.length,
    },
    messages,
  };
}

export class ClaudeAdapter implements PlatformAdapter {
  readonly platform = 'claude' as const;
  readonly hostnames = ['claude.ai'];

  getConversationIdFromUrl(url: string): string | null {
    const m = url.match(/\/chat\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return m ? m[1] : null;
  }

  private async resolveOrgId(): Promise<string> {
    try {
      const cached = localStorage.getItem('lastActiveOrg');
      if (cached) return cached;
    } catch {
      /* content script isolated world 可能没有 localStorage 权限 */
    }
    const orgs = await apiFetch<unknown>('/api/organizations');
    const list: Array<Record<string, any>> = Array.isArray(orgs)
      ? (orgs as Array<Record<string, any>>)
      : ((orgs as any)?.data ?? (orgs as any)?.results ?? []);
    const id = list[0]?.id ?? list[0]?.uuid;
    if (!id) throw new AdapterError('Claude：无法获取组织 ID');
    return String(id);
  }

  async fetchConversation(conversationId: string): Promise<UnifiedConversation> {
    const orgId = await this.resolveOrgId();
    const raw = await apiFetch<ClaudeConversation>(
      `/api/organizations/${orgId}/chat_conversations/${conversationId}`,
    );
    return convertClaudeConversation(raw, conversationId, `https://claude.ai/chat/${conversationId}`);
  }

  async scrapeFromDOM(doc: Document, url: string): Promise<UnifiedConversation> {
    const userEls = Array.from(doc.querySelectorAll<HTMLElement>('[data-testid="user-message"]'));
    const aiEls = Array.from(doc.querySelectorAll<HTMLElement>('div.font-claude-message'));
    if (userEls.length === 0 && aiEls.length === 0) {
      throw new AdapterError('Claude：页面上没有找到对话消息');
    }

    // 按文档顺序合并两类元素
    const all = [...userEls, ...aiEls].sort(
      (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    const messages: UnifiedMessage[] = all.map((el, i) => ({
      id: el.getAttribute('data-id') ?? `dom-${i}`,
      role: el.getAttribute('data-testid') === 'user-message' ? 'user' : 'assistant',
      text: domToMarkdown(el).trim(),
      attachments: [],
    }));
    const valid = messages.filter((m) => m.text);
    if (valid.length === 0) throw new AdapterError('Claude：DOM 中没有可导出的消息');

    const id = this.getConversationIdFromUrl(url) ?? `dom-${Date.now()}`;
    const title =
      doc.title.replace(/ \|\s*Claude.*$/, '').trim() || valid[0]!.text.slice(0, 40);

    return {
      meta: { id, platform: 'claude', title, url, messageCount: valid.length },
      messages: valid,
    };
  }

  /** 历史列表：兼容数组与 {chat_conversations:[]} 两种响应形状 */
  async listConversations(max: number): Promise<ListedConversation[]> {
    const orgId = await this.resolveOrgId();
    const out: ListedConversation[] = [];
    const PAGE = 100;
    for (let offset = 0; offset < max; offset += PAGE) {
      const raw = await apiFetch<unknown>(
        `/api/organizations/${orgId}/chat_conversations?limit=${PAGE}&offset=${offset}`,
      );
      out.push(...convertClaudeList(raw));
      if (out.length - offset < PAGE) break;
    }
    return out.slice(0, max);
  }
}

/** 纯转换：历史列表响应 → 统一列表项（可单测） */
export function convertClaudeList(raw: unknown): ListedConversation[] {
  const items: any[] = Array.isArray(raw)
    ? raw
    : ((raw as any)?.chat_conversations ?? (raw as any)?.items ?? []);
  return items
    .filter((it) => it?.uuid ?? it?.id)
    .map((it) => ({
      id: String(it.uuid ?? it.id),
      title: String(it.name ?? it.title ?? '').trim() || '未命名对话',
      updatedAt: it.updated_at ? Math.floor(Date.parse(it.updated_at) / 1000) || undefined : undefined,
    }));
}
