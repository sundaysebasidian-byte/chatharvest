import type { UnifiedConversation } from '../types';

/** Notion API 块的宽松类型（本地最小定义，不引官方 SDK） */
export interface NotionBlock {
  object: 'block';
  type: string;
  [key: string]: unknown;
}

interface RichText {
  type: 'text';
  text: { content: string; link?: { url: string } | null };
  annotations?: {
    bold?: boolean;
    italic?: boolean;
    code?: boolean;
  };
}

const INLINE_RE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;

/** 行内 Markdown → Notion rich_text（不处理嵌套标记，足够覆盖对话正文） */
export function parseInline(text: string): RichText[] {
  const out: RichText[] = [];
  let plain = '';
  let last = 0;
  const flushPlain = () => {
    if (plain) {
      out.push(rt(plain));
      plain = '';
    }
  };
  for (const m of text.matchAll(INLINE_RE)) {
    const idx = m.index ?? 0;
    plain += text.slice(last, idx);
    last = idx + m[0].length;
    const token = m[0];
    if (token.startsWith('`')) {
      flushPlain();
      out.push(rt(token.slice(1, -1), { code: true }));
    } else if (token.startsWith('**')) {
      flushPlain();
      out.push(rt(token.slice(2, -2), { bold: true }));
    } else if (token.startsWith('*') && !token.startsWith('**')) {
      flushPlain();
      out.push(rt(token.slice(1, -1), { italic: true }));
    } else {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (mm) {
        flushPlain();
        out.push({ type: 'text', text: { content: mm[1]!, link: { url: mm[2]! } } });
      } else {
        plain += token;
      }
    }
  }
  plain += text.slice(last);
  flushPlain();
  return out.slice(0, 100); // Notion 单块 rich_text 上限 100 段
}

function rt(content: string, annotations?: RichText['annotations']): RichText {
  return {
    type: 'text',
    text: { content: content.slice(0, 2000) }, // 单段 2000 字符上限
    ...(annotations ? { annotations } : {}),
  };
}

function block(type: string, body: Record<string, unknown>): NotionBlock {
  return { object: 'block', type, [type]: body };
}

const HEADING_LEVELS = ['heading_1', 'heading_2', 'heading_3'];

/**
 * 块级 Markdown → Notion blocks。
 * 支持：标题、代码块、列表（含任务、多级缩进）、引用、分割线、表格（行挂在 __tableRows，由导出器单独追加）。
 */
export function markdownToBlocks(md: string): NotionBlock[] {
  const blocks: NotionBlock[] = [];
  const lines = md.split('\n');
  let inFence = false;
  let fenceLang = '';
  let fenceBuf: string[] = [];
  let tableBuf: string[] = [];
  let inFrontmatter = false;

  const flushFence = () => {
    if (fenceBuf.length > 0 || fenceLang) {
      blocks.push(
        block('code', {
          rich_text: [rt(fenceBuf.join('\n'))],
          language: normalizeLang(fenceLang),
        }),
      );
    }
    fenceBuf = [];
  };

  const flushTable = () => {
    if (tableBuf.length >= 2) {
      const rows = tableBuf
        .filter((l) => !/^\|[\s:|-]+\|$/.test(l.trim()))
        .map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
      const width = Math.max(...rows.map((r) => r.length));
      const table = block('table', {
        table_width: width,
        has_column_header: true,
        has_row_header: false,
      });
      (table as any).__tableRows = rows.map((r) =>
        block('table_row', {
          cells: Array.from({ length: width }, (_, i) => parseInline(r[i] ?? '')),
        }),
      );
      blocks.push(table);
    }
    tableBuf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/\s+$/, '');

    if (inFrontmatter) {
      if (line.trim() === '---') inFrontmatter = false;
      continue;
    }
    if (i === 0 && line.trim() === '---') {
      inFrontmatter = true;
      continue;
    }

    if (inFence) {
      if (/^```/.test(line.trim())) {
        flushFence();
        inFence = false;
        fenceLang = '';
      } else {
        fenceBuf.push(line);
      }
      continue;
    }
    const fenceOpen = /^```(\w*)/.exec(line.trim());
    if (fenceOpen) {
      flushTable();
      inFence = true;
      fenceLang = fenceOpen[1] ?? '';
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line)) {
      tableBuf.push(line);
      continue;
    }
    flushTable();

    if (!line.trim()) continue;

    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push(block('divider', {}));
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(block(HEADING_LEVELS[heading[1]!.length - 1]!, { rich_text: parseInline(heading[2]!) }));
      continue;
    }

    if (line.trim().startsWith('>')) {
      const text = line.trim().replace(/^>\s?/, '').replace(/^\[![\w-]+\]\s*/, '');
      if (text) blocks.push(block('quote', { rich_text: parseInline(text) }));
      continue;
    }

    const todo = /^(\s*)- \[([ xX])\] (.*)$/.exec(line);
    if (todo) {
      blocks.push(
        block('to_do', {
          rich_text: parseInline(todo[3]!),
          checked: todo[2]!.toLowerCase() === 'x',
          indent: Math.floor(todo[1]!.length / 2),
        }),
      );
      continue;
    }

    const bullet = /^(\s*)[-*] (.*)$/.exec(line);
    if (bullet) {
      blocks.push(
        block('bulleted_list_item', {
          rich_text: parseInline(bullet[2]!),
          indent: Math.floor(bullet[1]!.length / 2),
        }),
      );
      continue;
    }

    const ordered = /^(\s*)\d+\. (.*)$/.exec(line);
    if (ordered) {
      blocks.push(
        block('numbered_list_item', {
          rich_text: parseInline(ordered[2]!),
          indent: Math.floor(ordered[1]!.length / 2),
        }),
      );
      continue;
    }

    // callout 行已被 quote 处理；HTML details 标签降级剔除
    const cleaned = line.replace(/<\/?details[^>]*>|<\/?summary>/g, '').trim();
    if (cleaned) blocks.push(block('paragraph', { rich_text: parseInline(cleaned) }));
  }
  flushFence();
  flushTable();
  return blocks;
}

function normalizeLang(lang: string): string {
  const l = lang.toLowerCase();
  const map: Record<string, string> = {
    js: 'javascript', ts: 'typescript', py: 'python', sh: 'shell', bash: 'shell',
    zsh: 'shell', yml: 'yaml', md: 'markdown', '': 'plain text',
  };
  return map[l] ?? l;
}

const LIST_TYPES = new Set(['bulleted_list_item', 'numbered_list_item', 'to_do']);

/** 把扁平列表块的缩进转成嵌套 children（Notion 用 children 表达层级） */
export function nestListBlocks(blocks: NotionBlock[]): NotionBlock[] {
  const root: NotionBlock[] = [];
  const stack: Array<{ depth: number; body: any }> = [];

  for (const raw of blocks) {
    const isList = LIST_TYPES.has(raw.type);
    const body = (raw as any)[raw.type];
    const indent: number = isList ? (body?.indent ?? 0) : 0;
    if (isList) delete body.indent;

    if (!isList) {
      stack.length = 0;
      root.push(raw);
      continue;
    }
    while (stack.length > 0 && stack[stack.length - 1]!.depth >= indent) stack.pop();
    if (stack.length === 0) {
      stack.push({ depth: indent, body });
      root.push(raw);
    } else {
      const parent = stack[stack.length - 1]!.body;
      parent.children = parent.children ?? [];
      parent.children.push(raw);
      stack.push({ depth: indent, body });
    }
  }
  return root;
}

function stripHelpers(b: NotionBlock): NotionBlock {
  const { indent: _i, __tableRows: _r, ...clean } = b as any;
  return clean as NotionBlock;
}

export class NotionApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs = 60_000,
  ) {
    super(message);
    this.name = 'NotionApiError';
  }
}

/** 限速器：≥350ms 串行 + 429 按 Retry-After 重试（Notion 平均 3 请求/秒） */
export class RateLimiter {
  private queue: Array<() => void> = [];
  private busy = false;
  private lastCall = 0;

  constructor(private readonly minIntervalMs = 350) {}

  async run<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } catch (err) {
      if (retries > 0 && err instanceof NotionApiError && err.status === 429) {
        await new Promise((r) => setTimeout(r, err.retryAfterMs));
        return this.run(fn, retries - 1);
      }
      throw err;
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    return new Promise((resolve) => {
      this.queue.push(resolve);
      this.drain();
    });
  }

  private drain(): void {
    if (this.busy) return;
    const next = this.queue.shift();
    if (!next) return;
    this.busy = true;
    const wait = Math.max(0, this.lastCall + this.minIntervalMs - Date.now());
    setTimeout(() => {
      this.lastCall = Date.now();
      next();
    }, wait);
  }

  private release(): void {
    this.busy = false;
    this.drain();
  }
}

export interface NotionSettings {
  token: string;
  databaseId: string;
}

export class NotionClient {
  private limiter = new RateLimiter();

  constructor(private readonly token: string) {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    return this.limiter.run(async () => {
      const res = await fetch(`https://api.notion.com/v1${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${this.token}`,
          'Notion-Version': '2022-06-28',
          'content-type': 'application/json',
          ...init?.headers,
        },
      });
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('retry-after') ?? '1');
        throw new NotionApiError('Notion 限速，等待重试', 429, retryAfter * 1000 + 500);
      }
      const body = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        throw new NotionApiError(
          `Notion API ${path} 失败（${res.status}）：${body?.message ?? '未知错误'}`,
          res.status,
        );
      }
      return body as T;
    });
  }

  getDatabase(id: string): Promise<any> {
    return this.call(`/databases/${id}`);
  }

  /** 在数据库下建页（children ≤100 块） */
  createPage(databaseId: string, properties: Record<string, unknown>, children: NotionBlock[]): Promise<any> {
    return this.call('/pages', {
      method: 'POST',
      body: JSON.stringify({
        parent: { database_id: databaseId },
        properties,
        children: children.map(stripHelpers),
      }),
    });
  }

  /** 在已有页面下建"续篇"子页 */
  createChildPage(parentPageId: string, title: string): Promise<any> {
    return this.call('/pages', {
      method: 'POST',
      body: JSON.stringify({
        parent: { page_id: parentPageId },
        properties: { title: { title: [{ text: { content: title } }] } },
      }),
    });
  }

  /** 返回创建的块列表（用于拿 table 块 id） */
  appendBlocks(blockId: string, blocks: NotionBlock[]): Promise<any> {
    return this.call(`/blocks/${blockId}/children`, {
      method: 'PATCH',
      body: JSON.stringify({ children: blocks.map(stripHelpers) }),
    });
  }
}

/** 根据数据库 schema 尽力映射属性；只写库里真实存在的列 */
function buildProperties(db: any, conv: UnifiedConversation): Record<string, unknown> {
  const props = db?.properties ?? {};
  const titleKey = Object.keys(props).find((k) => props[k]?.type === 'title') ?? 'title';
  const out: Record<string, unknown> = {
    [titleKey]: { title: [{ text: { content: conv.meta.title } }] },
  };
  const put = (name: string, value: unknown, types: string[]) => {
    const prop = props[name];
    if (prop && types.includes(prop.type)) out[name] = value;
  };
  put('Platform', { rich_text: [{ text: { content: conv.meta.platform } }] }, ['rich_text']);
  put('URL', { url: conv.meta.url }, ['url']);
  if (conv.meta.updatedAt) {
    put('ChatTime', { date: { start: new Date(conv.meta.updatedAt * 1000).toISOString() } }, ['date']);
  }
  return out;
}

/** 依序追加一批块；table 块单独建、行挂到其 children 端点。返回实际消耗的块数。 */
async function appendAll(client: NotionClient, pageId: string, slice: NotionBlock[]): Promise<number> {
  let consumed = 0;
  let run: NotionBlock[] = [];

  const flushRun = async () => {
    for (let i = 0; i < run.length; i += 100) {
      const chunk = run.slice(i, i + 100);
      await client.appendBlocks(pageId, chunk);
      consumed += chunk.length;
    }
    run = [];
  };

  for (const b of slice) {
    const rows: NotionBlock[] | undefined = (b as any).__tableRows;
    if (b.type === 'table' && rows) {
      await flushRun();
      const created = await client.appendBlocks(pageId, [b]);
      consumed += 1;
      const tableId = created?.results?.[0]?.id;
      if (tableId) {
        for (let i = 0; i < rows.length; i += 100) {
          const chunk = rows.slice(i, i + 100);
          await client.appendBlocks(tableId, chunk);
          consumed += chunk.length;
        }
      }
    } else {
      run.push(b);
    }
  }
  await flushRun();
  return consumed;
}

export interface NotionExportResult {
  pageUrl: string;
  pagesCreated: number;
}

/**
 * 导出完整对话到 Notion：
 * - 首块随页面创建，之后按 100 块/批追加（受 3 req/s 限速保护）；
 * - 单页累计超过 900 块时创建「（续 n）」子页，规避 1000 块上限；
 * - 返回首页 URL。
 */
export async function exportConversationToNotion(
  settings: NotionSettings,
  conv: UnifiedConversation,
  markdown: string,
): Promise<NotionExportResult> {
  if (!settings.token || !settings.databaseId) {
    throw new NotionApiError('未配置 Notion Token / Database ID（请到设置页填写）', 400);
  }
  const client = new NotionClient(settings.token);
  const db = await client.getDatabase(settings.databaseId);
  if (db?.archived) throw new NotionApiError('目标数据库已被归档/删除', 410);

  const blocks = nestListBlocks(markdownToBlocks(markdown));
  if (blocks.length === 0) throw new NotionApiError('没有可导出的内容', 400);

  const CHUNK = 100;
  const MAX_PER_PAGE = 900;

  let page = await client.createPage(settings.databaseId, buildProperties(db, conv), blocks.slice(0, CHUNK));
  const firstUrl: string = page.url;
  let progressed = Math.min(blocks.length, CHUNK);
  let thisPage = progressed;
  let part = 0;

  while (progressed < blocks.length) {
    if (thisPage + CHUNK > MAX_PER_PAGE) {
      part += 1;
      page = await client.createChildPage(page.id, `${conv.meta.title}（续 ${part}）`);
      thisPage = 0;
      continue;
    }
    const slice = blocks.slice(progressed, progressed + CHUNK);
    thisPage += await appendAll(client, page.id, slice);
    progressed += slice.length;
  }

  return { pageUrl: firstUrl, pagesCreated: part + 1 };
}
