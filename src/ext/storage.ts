import type { ExportRecord, ExportTarget, UnifiedConversation } from '../core/types';
import { fingerprint } from '../core/renderers/markdown';

export interface Settings {
  llm: { baseURL: string; apiKey: string; model: string };
  notion: { token: string; databaseId: string };
  yuque: { token: string; namespace: string };
  export: { useCallouts: boolean; includeThinking: boolean; autoEnrich: boolean };
}

export const DEFAULT_SETTINGS: Settings = {
  llm: { baseURL: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
  notion: { token: '', databaseId: '' },
  yuque: { token: '', namespace: '' },
  export: { useCallouts: true, includeThinking: true, autoEnrich: true },
};

const SETTINGS_KEY = 'chatharvest:settings';
const EXPORTS_KEY = 'chatharvest:exports';

type StorageArea = {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

/** 测试环境可注入 mock；运行时用 chrome.storage.local */
let area: StorageArea | null = null;
export function setStorageAreaForTests(mock: StorageArea | null): void {
  area = mock;
}

function storage(): StorageArea {
  if (area) return area;
  const api = (globalThis as any).chrome?.storage?.local ?? (globalThis as any).browser?.storage?.local;
  if (!api) throw new Error('chrome.storage 不可用');
  return api as StorageArea;
}

export async function getSettings(): Promise<Settings> {
  const raw = (await storage().get([SETTINGS_KEY]))[SETTINGS_KEY] as Partial<Settings> | undefined;
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  // 逐层合并，容忍新增字段
  return {
    llm: { ...DEFAULT_SETTINGS.llm, ...raw.llm },
    notion: { ...DEFAULT_SETTINGS.notion, ...raw.notion },
    yuque: { ...DEFAULT_SETTINGS.yuque, ...raw.yuque },
    export: { ...DEFAULT_SETTINGS.export, ...raw.export },
  };
}

export async function saveSettings(next: Settings): Promise<void> {
  await storage().set({ [SETTINGS_KEY]: next });
}

export async function listExports(): Promise<ExportRecord[]> {
  const map = (await storage().get([EXPORTS_KEY]))[EXPORTS_KEY] as Record<string, ExportRecord> | undefined;
  return Object.values(map ?? {}).sort((a, b) => b.exportedAt - a.exportedAt);
}

export async function findExport(conv: UnifiedConversation): Promise<ExportRecord | null> {
  const key = `${conv.meta.platform}:${conv.meta.id}`;
  const map = (await storage().get([EXPORTS_KEY]))[EXPORTS_KEY] as Record<string, ExportRecord> | undefined;
  return map?.[key] ?? null;
}

/** 记录导出历史并返回指纹是否与上次相同（相同 = 无新增内容） */
export async function recordExport(
  conv: UnifiedConversation,
  target: ExportTarget,
  extras?: { notionPageUrl?: string; yuqueSlug?: string },
): Promise<{ unchanged: boolean }> {
  const fp = fingerprint(conv);
  const key = `${conv.meta.platform}:${conv.meta.id}`;
  const map =
    ((await storage().get([EXPORTS_KEY]))[EXPORTS_KEY] as Record<string, ExportRecord> | undefined) ?? {};
  const unchanged = map[key]?.fingerprint === fp;
  map[key] = {
    key,
    fingerprint: fp,
    title: conv.meta.title,
    platform: conv.meta.platform,
    url: conv.meta.url,
    exportedAt: Math.floor(Date.now() / 1000),
    target,
    ...(extras?.notionPageUrl ? { notionPageUrl: extras.notionPageUrl } : {}),
    ...(extras?.yuqueSlug ? { yuqueSlug: extras.yuqueSlug } : {}),
  };
  await storage().set({ [EXPORTS_KEY]: map });
  return { unchanged };
}

export async function clearExports(): Promise<void> {
  await storage().set({ [EXPORTS_KEY]: {} });
}
