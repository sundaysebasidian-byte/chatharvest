import type { Enrichment, UnifiedConversation, UnifiedMessage } from '../types';
import { PLATFORM_LABELS } from '../types';

export interface RenderOptions {
  /** Obsidian 风格 callout（默认开；关闭则用标题分节） */
  useCallouts: boolean;
  includeThinking: boolean;
  includeArtifacts: boolean;
  /** 选中的消息 id；null = 全部 */
  selectedIds: string[] | null;
  /** 是否在正文前插入知识加工区（摘要/标签/行动项/代码清单） */
  includeEnrichHead: boolean;
}

export function defaultRenderOptions(): RenderOptions {
  return {
    useCallouts: true,
    includeThinking: true,
    includeArtifacts: true,
    selectedIds: null,
    includeEnrichHead: true,
  };
}

/** 每行加 "> " 前缀（callout 正文） */
function calloutify(text: string): string {
  return text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
    .replace(/^> $/gm, '>');
}

function yamlValue(v: string): string {
  const needsQuote = /[:#\[\]{}&*!|>'"%@`]/.test(v) || /^\s|\s$|^$/.test(v) || /^\d+$/.test(v);
  return needsQuote ? `'${v.replace(/'/g, "''")}'` : v;
}

function fmtTime(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function renderFrontmatter(
  conv: UnifiedConversation,
  enrichment?: Enrichment | null,
): string {
  const m = conv.meta;
  const lines = [
    `title: ${yamlValue(m.title)}`,
    `platform: ${m.platform}`,
    `source: ${yamlValue(m.url)}`,
  ];
  if (m.model) lines.push(`model: ${yamlValue(m.model)}`);
  if (m.createdAt) lines.push(`created: ${new Date(m.createdAt * 1000).toISOString()}`);
  if (m.updatedAt) lines.push(`updated: ${new Date(m.updatedAt * 1000).toISOString()}`);
  lines.push(`exported: ${new Date().toISOString()}`);
  lines.push(`messages: ${m.messageCount}`);
  if (enrichment?.tags?.length) {
    lines.push(`tags: [${enrichment.tags.map((t) => yamlValue(t)).join(', ')}]`);
  }
  if (enrichment?.summary) {
    lines.push(`summary: ${yamlValue(enrichment.summary)}`);
  }
  return `---\n${lines.join('\n')}\n---`;
}

function renderEnrichHead(enrichment: Enrichment, useCallouts: boolean): string {
  const sections: string[] = [];

  if (enrichment.summary) {
    sections.push(
      useCallouts
        ? `> [!summary] 📝 摘要（${enrichment.generatedBy === 'llm' ? 'AI' : '规则'}）\n${calloutify(enrichment.summary)}`
        : `## 📝 摘要\n\n${enrichment.summary}`,
    );
  }
  if (enrichment.tags.length > 0) {
    const tags = enrichment.tags.map((t) => `#${t.replace(/\s+/g, '-')}`).join(' ');
    sections.push(useCallouts ? `> [!tip] 🏷 标签\n${calloutify(tags)}` : `## 🏷 标签\n\n${tags}`);
  }
  if (enrichment.actionItems.length > 0) {
    const items = enrichment.actionItems.map((a) => `- [ ] ${a}`).join('\n');
    sections.push(
      useCallouts
        ? `> [!check] ✅ 行动项\n${calloutify(items)}`
        : `## ✅ 行动项\n\n${items}`,
    );
  }
  if (enrichment.codeInventory.length > 0) {
    const items = enrichment.codeInventory
      .map((c) => `- \`${c.language}\` — \`${c.command}\``)
      .join('\n');
    sections.push(
      useCallouts
        ? `> [!info] 💻 代码清单\n${calloutify(items)}`
        : `## 💻 代码清单\n\n${items}`,
    );
  }
  return sections.join('\n\n');
}

function renderAttachment(msg: UnifiedMessage): string {
  const parts: string[] = [];
  for (const att of msg.attachments) {
    if (att.kind === 'image') {
      parts.push(att.url ? `![${att.name}](${att.url})` : `🖼 *图片附件：${att.name}*（需在原对话查看）`);
    } else if (att.kind === 'file') {
      const text = att.text?.trim();
      parts.push(
        text
          ? `<details><summary>📎 ${att.name}</summary>\n\n${text.slice(0, 20000)}\n\n</details>`
          : `📎 *文件附件：${att.name}*`,
      );
    } else if (att.kind === 'artifact' && att.text) {
      const header =
        att.versions && att.versions.length > 1
          ? `🧩 Artifact：${att.name}（${att.versions.length} 个版本，以下为最新）`
          : `🧩 Artifact：${att.name}`;
      parts.push(`${header}\n\n\`\`\`\n${att.text}\n\`\`\``);
      if (att.versions && att.versions.length > 1) {
        const history = att.versions
          .slice(0, -1)
          .map((v) => `<details><summary>历史版本 v${v.version}</summary>\n\n\`\`\`\n${v.text}\n\`\`\`\n\n</details>`)
          .join('\n\n');
        parts.push(history);
      }
    }
  }
  return parts.join('\n\n');
}

function renderMessage(msg: UnifiedMessage, useCallouts: boolean, includeThinking: boolean): string {
  const time = msg.createdAt ? ` · ${fmtTime(msg.createdAt)}` : '';
  const who =
    msg.role === 'user'
      ? `🧑 用户${time}`
      : `🤖 ${msg.model || 'Assistant'}${time}`;

  let body = msg.text;
  if (includeThinking && msg.thinking) {
    body += `\n\n<details><summary>🧠 思考过程</summary>\n\n${msg.thinking}\n\n</details>`;
  }
  const attachments = renderAttachment(msg);
  if (attachments) body += `\n\n${attachments}`;

  if (useCallouts) {
    const type = msg.role === 'user' ? 'chat-user' : 'chat-ai';
    return `> [!${type}] ${who}\n${calloutify(body)}`;
  }
  return `### ${who}\n\n${body}`;
}

export function renderMarkdown(
  conv: UnifiedConversation,
  enrichment?: Enrichment | null,
  options?: Partial<RenderOptions>,
): string {
  const opts = { ...defaultRenderOptions(), ...options };
  const selected = opts.selectedIds ? new Set(opts.selectedIds) : null;
  const messages = conv.messages.filter((m) => !selected || selected.has(m.id));

  const head = opts.includeEnrichHead && enrichment
    ? renderEnrichHead(enrichment, opts.useCallouts)
    : '';
  const body = messages.map((m) => renderMessage(m, opts.useCallouts, opts.includeThinking)).join('\n\n');
  const sourceLink = `*来源：[${PLATFORM_LABELS[conv.meta.platform]}](${conv.meta.url}) · 导出于 ${new Date().toLocaleString('zh-CN')}*`;

  return [
    renderFrontmatter(conv, enrichment),
    '',
    `# ${conv.meta.title}`,
    '',
    head,
    head ? '---' : '',
    body,
    '',
    '---',
    sourceLink,
    '',
  ]
    .filter((s) => s !== '')
    .join('\n\n');
}

/** 导出文件名：`平台-标题-YYYYMMDD-HHmm.md` */
export function buildFilename(conv: UnifiedConversation): string {
  const safe = conv.meta.title
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '未命名对话';
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  return `${PLATFORM_LABELS[conv.meta.platform]}-${safe}-${stamp}.md`;
}

/** 对话指纹：用于增量导出去重 */
export function fingerprint(conv: UnifiedConversation): string {
  const last = conv.messages.at(-1);
  const basis = `${conv.meta.platform}:${conv.meta.id}:${conv.messages.length}:${last?.id ?? ''}:${last?.text.length ?? 0}`;
  let h = 5381;
  for (let i = 0; i < basis.length; i++) {
    h = ((h << 5) + h + basis.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}
