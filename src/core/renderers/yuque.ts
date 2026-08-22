import type { UnifiedConversation } from '../types';

/**
 * 语雀（yuque.com）渲染器。
 * 官方 REST API v2：https://www.yuque.com/yuque/developer/api
 * - 建文档：POST /repos/{namespace}/docs {title, body(markdown), format}
 * - 更新：  PUT /repos/{namespace}/docs/{slug} {title, body}
 * - namespace = 用户/知识库，即 yuque.com/{user}/{repo} URL 中的 {user}/{repo}
 *
 * 增量策略：首次导出创建文档并记录 slug；再次导出同一对话时 PUT 更新同一篇，
 * 不产生重复文档。
 */

export interface YuqueSettings {
  token: string;
  /** 知识库 namespace：{login}/{repo_slug}，如 sebasidian/notes */
  namespace: string;
}

export class YuqueApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'YuqueApiError';
  }
}

interface YuqueDoc {
  id?: number;
  slug?: string;
  title?: string;
}

export class YuqueClient {
  constructor(
    private readonly token: string,
    private readonly baseUrl = 'https://www.yuque.com/api/v2',
  ) {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(15_000),
      headers: {
        'X-AuthToken': this.token,
        'content-type': 'application/json',
        ...init?.headers,
      },
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new YuqueApiError(
        `语雀 API ${path} 失败（${res.status}）：${body?.message ?? '未知错误'}`,
        res.status,
      );
    }
    return body as T;
  }

  /** 连接测试：返回当前用户 login */
  async ping(): Promise<string> {
    const body = await this.call<any>('/user');
    return body?.data?.login ?? '';
  }

  async createDoc(namespace: string, title: string, markdown: string): Promise<YuqueDoc> {
    const body = await this.call<{ data: YuqueDoc }>(`/repos/${namespace}/docs`, {
      method: 'POST',
      body: JSON.stringify({ title, body: markdown, format: 'markdown', public: 0 }),
    });
    return body.data;
  }

  async updateDoc(namespace: string, slug: string, title: string, markdown: string): Promise<YuqueDoc> {
    const body = await this.call<{ data: YuqueDoc }>(`/repos/${namespace}/docs/${slug}`, {
      method: 'PUT',
      body: JSON.stringify({ title, body: markdown }),
    });
    return body.data;
  }
}

export interface YuqueExportResult {
  url: string;
  slug: string;
  updated: boolean; // true = 更新了已有文档，false = 新建
}

/**
 * 导出对话到语雀：已有 slug 则更新，否则新建。
 * @param existingSlug 上次导出记录的文档 slug（没有则传 undefined）
 */
export async function exportConversationToYuque(
  settings: YuqueSettings,
  conv: UnifiedConversation,
  markdown: string,
  existingSlug?: string,
): Promise<YuqueExportResult> {
  if (!settings.token || !settings.namespace) {
    throw new YuqueApiError('未配置语雀 Token / 知识库 namespace（请到设置页填写）', 400);
  }
  const client = new YuqueClient(settings.token);
  if (existingSlug) {
    const doc = await client.updateDoc(settings.namespace, existingSlug, conv.meta.title, markdown);
    const slug = doc.slug ?? existingSlug;
    return { url: `https://www.yuque.com/${settings.namespace}/${slug}`, slug, updated: true };
  }
  const doc = await client.createDoc(settings.namespace, conv.meta.title, markdown);
  if (!doc.slug) throw new YuqueApiError('语雀未返回文档 slug', 500);
  return {
    url: `https://www.yuque.com/${settings.namespace}/${doc.slug}`,
    slug: doc.slug,
    updated: false,
  };
}
