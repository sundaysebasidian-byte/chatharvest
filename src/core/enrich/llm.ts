import type { Enrichment, UnifiedConversation } from '../types';
import { ruleEnrich } from './rules';

export interface LLMConfig {
  baseURL: string;
  apiKey: string;
  model: string;
}

export const LLM_PRESETS: Array<{ id: string; label: string; baseURL: string; defaultModel: string }> = [
  { id: 'openai', label: 'OpenAI', baseURL: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  { id: 'deepseek', label: 'DeepSeek', baseURL: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  { id: 'openrouter', label: 'OpenRouter', baseURL: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini' },
  { id: 'custom', label: '自定义（OpenAI 兼容）', baseURL: '', defaultModel: '' },
];

const SYSTEM_PROMPT = `你是一个对话知识整理助手。用户给你一段与 AI 的对话记录，请输出严格的 JSON（不要 markdown 代码块包裹），字段：
{
  "summary": "80 字以内的对话核心内容摘要，说明用户想解决什么、结论是什么",
  "tags": ["3-6 个主题标签，中文优先，可用英文专有名词"],
  "action_items": ["对话中给出的、用户接下来该做的事；没有则为空数组，最多 8 条，每条一句话"]
}
只输出 JSON 本身。`;

function buildTranscript(conv: UnifiedConversation, maxChars = 14_000): string {
  const parts: string[] = [];
  let used = 0;
  for (const msg of conv.messages) {
    const tag = msg.role === 'user' ? '用户' : `AI${msg.model ? `(${msg.model})` : ''}`;
    let text = msg.text;
    if (text.length > 3000) text = text.slice(0, 3000) + '…（截断）';
    const piece = `【${tag}】\n${text}`;
    if (used + piece.length > maxChars) {
      parts.push('（后续对话因长度限制省略）');
      break;
    }
    parts.push(piece);
    used += piece.length;
  }
  return `对话标题：${conv.meta.title}\n\n${parts.join('\n\n')}`;
}

function extractJson(text: string): any {
  const cleaned = text.replace(/^```(?:json)?\s*/m, '').replace(/\s*```$/m, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('LLM 未返回 JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** BYOK 调用 OpenAI 兼容接口做知识加工；失败时抛错，由调用方降级到规则版 */
export async function llmEnrich(conv: UnifiedConversation, cfg: LLMConfig): Promise<Enrichment> {
  const res = await fetch(`${cfg.baseURL.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildTranscript(conv) },
      ],
    }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(`LLM 请求失败（HTTP ${res.status}）：${detail}`);
  }
  const body = (await res.json()) as any;
  const content: string = body?.choices?.[0]?.message?.content ?? '';
  const parsed = extractJson(content);

  const tags = Array.isArray(parsed.tags)
    ? parsed.tags.filter((t: unknown) => typeof t === 'string').slice(0, 6)
    : [];
  const actionItems = Array.isArray(parsed.action_items)
    ? parsed.action_items.filter((t: unknown) => typeof t === 'string').slice(0, 8)
    : [];

  const base = ruleEnrich(conv); // 代码清单规则生成即可，LLM 无需看代码
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 200) : base.summary,
    tags,
    actionItems,
    codeInventory: base.codeInventory,
    generatedBy: 'llm',
    generatedAt: Math.floor(Date.now() / 1000),
  };
}
