import type { ListedConversation, UnifiedConversation } from './types';
import { fingerprint } from './renderers/markdown';

/** 批量规划：跳过自上次导出以来没有新消息的对话 */
export interface BatchPlan {
  toExport: ListedConversation[];
  skipped: Array<{ conv: ListedConversation; reason: 'unchanged' }>;
}

export function planBatch(
  listed: ListedConversation[],
  records: ReadonlyMap<string, { exportedAt: number }>,
): BatchPlan {
  const toExport: ListedConversation[] = [];
  const skipped: BatchPlan['skipped'] = [];
  for (const conv of listed) {
    // 列表接口拿不到指纹，用 updatedAt <= exportedAt 近似判断"无更新"
    const rec = records.get(conv.id);
    const unchanged = !!rec && !!conv.updatedAt && conv.updatedAt <= rec.exportedAt;
    if (unchanged) skipped.push({ conv, reason: 'unchanged' });
    else toExport.push(conv);
  }
  return { toExport, skipped };
}

export type BatchItemStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export interface BatchItemResult {
  id: string;
  title: string;
  status: BatchItemStatus;
  error?: string;
  /** 导出产物定位（zip 内文件 / Notion 或语雀 URL） */
  targetUrl?: string;
}

export interface BatchRunSummary {
  total: number;
  done: number;
  skipped: number;
  failed: number;
}

/** 批量导出单条产出：markdown 内容 + 建议文件名（供 ZIP 打包） */
export interface BatchNote {
  conv: UnifiedConversation;
  markdown: string;
  filename: string;
}

/** 记录键：与 storage 的 `${platform}:${id}` 一致 */
export function recordKey(conv: { meta: { platform: string; id: string } }): string {
  return `${conv.meta.platform}:${conv.meta.id}`;
}

/** 对话指纹（与渲染器共用实现） */
export { fingerprint };

/** 批量循环的礼貌间隔（毫秒）：平台 API 限流保护 */
export const BATCH_INTERVAL_MS = 700;

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
