import type { ListedConversation, MessageAttachment, UnifiedConversation, UnifiedMessage } from '../types';
import { AdapterError, apiFetch, type PlatformAdapter } from './base';
import { domToMarkdown } from './dom-to-md';

/** ChatGPT backend-api /conversation/{id} 的原始结构（关键字段） */
interface GptNode {
  id: string;
  message?: {
    id?: string;
    author?: { role?: string };
    create_time?: number;
    metadata?: Record<string, any>;
    content?: { content_type?: string; parts?: any[] };
  } | null;
  parent?: string;
  children?: string[];
}

interface GptConversation {
  title?: string;
  create_time?: number;
  update_time?: number;
  current_node?: string;
  mapping?: Record<string, GptNode>;
}

interface GptConversationListItem {
  id?: string;
  title?: string;
  update_time?: number;
}

/** 纯转换：历史列表接口响应 → 统一列表项（可单测，兼容数组或 {items:[]} 两种形状） */
export function convertChatGPTList(raw: unknown): ListedConversation[] {
  const items: GptConversationListItem[] = Array.isArray(raw)
    ? (raw as GptConversationListItem[])
    : ((raw as any)?.items ?? []);
  return items
    .filter((it) => it?.id)
    .map((it) => ({
      id: String(it.id),
      title: (it.title ?? '').trim() || '未命名对话',
      updatedAt: typeof it.update_time === 'number' ? it.update_time : undefined,
    }));
}

/** 纯转换：原始 JSON → 统一模型（可单测） */
export function convertChatGPTConversation(
  raw: GptConversation,
  conversationId: string,
  url: string,
): UnifiedConversation {
  const mapping = raw.mapping ?? {};
  // 从 current_node 沿 parent 链回溯到根，得到当前激活分支
  const chain: GptNode[] = [];
  let cursor: string | undefined = raw.current_node;
  const seen = new Set<string>();
  while (cursor && mapping[cursor] && !seen.has(cursor)) {
    seen.add(cursor);
    chain.push(mapping[cursor]);
    cursor = mapping[cursor].parent;
  }
  chain.reverse();

  const messages: UnifiedMessage[] = [];
  let model: string | undefined;
  let imgIndex = 0;

  for (const node of chain) {
    const msg = node.message;
    if (!msg?.content || !msg.author?.role) continue;
    const role = msg.author.role;
    if (role !== 'user' && role !== 'assistant') continue;
    if (msg.metadata?.is_visually_hidden_from_conversation) continue;

    const contentType = msg.content.content_type ?? 'text';
    if (contentType === 'user_editable_context' || contentType === 'real_time_user_audio_video_asset_map') {
      continue;
    }

    const parts = msg.content.parts ?? [];
    const textParts: string[] = [];
    const attachments: MessageAttachment[] = [];

    for (const part of parts) {
      if (typeof part === 'string') {
        textParts.push(part);
      } else if (part && typeof part === 'object') {
        const p = part as Record<string, any>;
        if (p.content_type === 'image_asset_pointer') {
          imgIndex += 1;
          attachments.push({ kind: 'image', name: `image-${imgIndex}` });
        } else if (p.content_type === 'audio_transcription') {
          if (p.text) textParts.push(String(p.text));
        } else if (contentType === 'code' && typeof p.text === 'string') {
          // 旧版 Canvas/Code 里的 parts[0] 是 {text, language}
          attachments.push({
            kind: 'artifact',
            name: `canvas.${p.language ?? 'txt'}`,
            text: p.text,
          });
        }
      }
    }
    // 旧版 code 消息的 parts[0] 可能是对象且未带 content_type
    if (contentType === 'code' && textParts.length === 0 && attachments.length === 0) {
      const first = parts[0] as any;
      if (first && typeof first === 'object' && typeof first.text === 'string') {
        attachments.push({
          kind: 'artifact',
          name: `canvas.${first.language ?? 'txt'}`,
          text: first.text,
        });
      }
    }

    const text = textParts.join('\n').trim();
    if (!text && attachments.length === 0) continue;

    if (!model && role === 'assistant' && msg.metadata?.model_slug) {
      model = String(msg.metadata.model_slug);
    }

    messages.push({
      id: msg.id ?? node.id,
      role,
      text,
      createdAt: msg.create_time,
      model: role === 'assistant' ? (msg.metadata?.model_slug as string | undefined) : undefined,
      attachments,
    });
  }

  if (messages.length === 0) throw new AdapterError('ChatGPT：对话为空或结构无法识别');

  return {
    meta: {
      id: conversationId,
      platform: 'chatgpt',
      title: raw.title?.trim() || '未命名对话',
      url,
      model,
      createdAt: raw.create_time,
      updatedAt: raw.update_time,
      messageCount: messages.length,
    },
    messages,
  };
}

export class ChatGPTAdapter implements PlatformAdapter {
  readonly platform = 'chatgpt' as const;
  readonly hostnames = ['chatgpt.com', 'chat.openai.com'];

  getConversationIdFromUrl(url: string): string | null {
    const m = url.match(/\/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return m ? m[1] : null;
  }

  private async authHeaders(): Promise<Record<string, string>> {
    const session = await apiFetch<{ accessToken?: string }>('/api/auth/session');
    const headers: Record<string, string> = { accept: 'application/json' };
    if (session?.accessToken) headers.authorization = `Bearer ${session.accessToken}`;
    return headers;
  }

  async fetchConversation(conversationId: string): Promise<UnifiedConversation> {
    const headers = await this.authHeaders();
    const raw = await apiFetch<GptConversation>(
      `/backend-api/conversation/${conversationId}`,
      { headers },
    );
    return convertChatGPTConversation(raw, conversationId, `https://chatgpt.com/c/${conversationId}`);
  }

  /** 历史列表：/backend-api/conversations 分页拉取（每页 28，按更新时间倒序） */
  async listConversations(max: number): Promise<ListedConversation[]> {
    const headers = await this.authHeaders();
    const out: ListedConversation[] = [];
    const PAGE = 28;
    for (let offset = 0; offset < max; offset += PAGE) {
      const raw = await apiFetch<unknown>(
        `/backend-api/conversations?offset=${offset}&limit=${PAGE}&order=updated&is_archived=false`,
        { headers },
      );
      const page = convertChatGPTList(raw);
      out.push(...page);
      if (page.length < PAGE) break;
    }
    return out.slice(0, max);
  }

  async scrapeFromDOM(doc: Document, url: string): Promise<UnifiedConversation> {
    const els = Array.from(doc.querySelectorAll<HTMLElement>('[data-message-author-role]'));
    if (els.length === 0) throw new AdapterError('ChatGPT：页面上没有找到对话消息');

    const messages: UnifiedMessage[] = [];
    for (const el of els) {
      const role = el.getAttribute('data-message-author-role');
      if (role !== 'user' && role !== 'assistant') continue;
      const text = domToMarkdown(el).trim();
      if (!text) continue;
      const id = el.closest('[data-message-id]')?.getAttribute('data-message-id') ??
        `dom-${messages.length}`;
      messages.push({ id, role, text, attachments: [] });
    }
    if (messages.length === 0) throw new AdapterError('ChatGPT：DOM 中没有可导出的消息');

    const id = this.getConversationIdFromUrl(url) ?? `dom-${Date.now()}`;
    const title =
      doc.querySelector('nav [aria-current="page"]')?.textContent?.trim() ||
      messages[0]!.text.slice(0, 40) ||
      '未命名对话';

    return {
      meta: {
        id,
        platform: 'chatgpt',
        title,
        url,
        messageCount: messages.length,
      },
      messages,
    };
  }
}
