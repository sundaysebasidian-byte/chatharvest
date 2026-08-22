/**
 * 批量导出覆盖层（注入页面的 Shadow DOM 全屏面板）。
 * 为什么跑在 content script：列表/对话接口需要平台同源 cookie，
 * 扩展页直接跨域 fetch 会被 SameSite 策略拦截。
 */
import { adapterForUrl } from '@/core/adapters';
import type { PlatformAdapter } from '@/core/adapters/base';
import { PLATFORM_LABELS, type ExportRecord, type UnifiedConversation } from '@/core/types';
import { planBatch, sleep, BATCH_INTERVAL_MS } from '@/core/batch';
import { buildFilename, renderMarkdown } from '@/core/renderers/markdown';
import { ruleEnrich } from '@/core/enrich/rules';
import { exportConversationToNotion } from '@/core/renderers/notion';
import { exportConversationToYuque } from '@/core/renderers/yuque';
import { createZip, type ZipEntry } from '@/core/util/zip';
import type { EnrichResponse } from '@/ext/messages';
import { findExport, getSettings, listExports, recordExport } from '@/ext/storage';

type Target = 'zip' | 'notion' | 'yuque';

interface ItemState {
  id: string;
  title: string;
  updatedAt?: number;
  checked: boolean;
  exportedBefore: boolean;
  status: 'pending' | 'running' | 'done' | 'skipped' | 'failed';
  error?: string;
}

const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
  .mask { position: fixed; inset: 0; background: rgba(15,17,21,.5); z-index: 2147483647; display: flex; align-items: center; justify-content: center; }
  .panel { width: 620px; max-height: 80vh; background: #fff; border-radius: 14px; display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0,0,0,.3); overflow: hidden; }
  .head { background: linear-gradient(135deg, #6366f1, #a855f7); color: #fff; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; }
  .head h2 { font-size: 15px; }
  .head .x { background: rgba(255,255,255,.2); border: none; color: #fff; border-radius: 6px; width: 26px; height: 26px; cursor: pointer; font-size: 14px; }
  .body { padding: 14px 18px; overflow-y: auto; flex: 1; }
  .toolbar { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; font-size: 12px; color: #6b7280; flex-wrap: wrap; }
  .toolbar select, .toolbar label { font-size: 12px; }
  .list { border: 1px solid #e5e7eb; border-radius: 10px; overflow-y: auto; max-height: 300px; }
  .row { display: flex; gap: 8px; padding: 7px 10px; border-bottom: 1px solid #f3f4f6; cursor: pointer; align-items: center; font-size: 13px; }
  .row:hover { background: #f6f7fb; }
  .row .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row .d { color: #9ca3af; font-size: 11px; flex-shrink: 0; }
  .row .badge { font-size: 10px; background: #ecfdf5; color: #059669; border-radius: 99px; padding: 1px 7px; flex-shrink: 0; }
  .progress { height: 8px; background: #e5e7eb; border-radius: 99px; overflow: hidden; margin: 6px 0 12px; }
  .progress > div { height: 100%; background: linear-gradient(90deg, #6366f1, #a855f7); transition: width .3s; }
  .log { font-size: 12px; line-height: 1.9; max-height: 260px; overflow-y: auto; }
  .log .ok { color: #059669; } .log .err { color: #dc2626; } .log .skip { color: #9ca3af; }
  .foot { padding: 12px 18px; border-top: 1px solid #e5e7eb; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .btn { border: none; border-radius: 8px; padding: 9px 20px; font-size: 13px; cursor: pointer; color: #fff; background: linear-gradient(135deg, #6366f1, #a855f7); }
  .btn:disabled { opacity: .5; cursor: wait; }
  .btn-outline { border: 1px solid #d1d5db; background: #fff; color: #374151; border-radius: 8px; padding: 8px 16px; font-size: 13px; cursor: pointer; }
  .hint { font-size: 12px; color: #6b7280; line-height: 1.6; margin-bottom: 10px; }
  .state { text-align: center; color: #6b7280; padding: 40px 0; }
  .radio { display: flex; gap: 14px; margin: 8px 0; font-size: 13px; }
  .radio label { display: flex; gap: 4px; align-items: center; cursor: pointer; }
`;

function h(tag: string, attrs: Record<string, any> = {}, ...children: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'checked') (el as HTMLInputElement).checked = !!v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) el.append(c instanceof Node ? c : document.createTextNode(c));
  return el;
}

export function openBatchOverlay(): void {
  document.getElementById('chatharvest-batch')?.remove();

  const host = document.createElement('div');
  host.id = 'chatharvest-batch';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS;
  shadow.append(style);

  const adapter = adapterForUrl(location.href);
  const mask = h('div', { class: 'mask' });
  const panel = h('div', { class: 'panel' });
  mask.append(panel);
  const close = () => host.remove();
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });

  const header = h('div', { class: 'head' },
    h('h2', {}, '📚 批量导出'),
    h('button', { class: 'x', onclick: close }, '✕'));

  const body = h('div', { class: 'body' });
  const foot = h('div', { class: 'foot' });
  const setFoot = (left: Node, right?: Node) => {
    foot.replaceChildren(h('div', {}, left), right ?? h('div'));
  };
  panel.append(header, body, foot);
  shadow.append(mask);
  document.documentElement.appendChild(host);

  if (!adapter) {
    body.replaceChildren(h('div', { class: 'state' }, '当前页面不受支持'));
    setFoot(h('span', { style: { color: '#6b7280', fontSize: '12px' } }, '请在 ChatGPT / Claude 对话页使用'));
    return;
  }
  void run(adapter, body, setFoot, close);
}

async function run(
  adapter: PlatformAdapter,
  body: HTMLElement,
  setFoot: (left: Node, right?: Node) => void,
  close: () => void,
): Promise<void> {
  if (!adapter.listConversations) {
    body.replaceChildren(h('div', { class: 'state' },
      h('div', {}, `${PLATFORM_LABELS[adapter.platform]} 暂不支持批量导出`),
      h('div', { style: { fontSize: '12px', marginTop: '8px' } }, '该平台无稳定的历史列表接口，请逐篇导出')));
    setFoot(h('button', { class: 'btn-outline', onclick: close }, '关闭'));
    return;
  }

  const settings = await getSettings();
  body.replaceChildren(h('div', { class: 'state' }, '⏳ 正在拉取历史对话列表…'));

  let listed;
  try {
    listed = await adapter.listConversations(50);
  } catch (err) {
    body.replaceChildren(h('div', { class: 'state' },
      `❌ 拉取列表失败：${err instanceof Error ? err.message : String(err)}`));
    setFoot(h('button', { class: 'btn-outline', onclick: close }, '关闭'));
    return;
  }
  const recordsList = await listExports();
  const records = new Map<string, ExportRecord>(
    recordsList.map((r) => [r.key.split(':').slice(1).join(':'), r] as const),
  );

  const plan = planBatch(listed, new Map([...records].map(([id, r]) => [id, { exportedAt: r.exportedAt }])));
  const skippedIds = new Set(plan.skipped.map((s) => s.conv.id));
  const items: ItemState[] = listed.map((c) => ({
    id: c.id,
    title: c.title,
    updatedAt: c.updatedAt,
    checked: !skippedIds.has(c.id),
    exportedBefore: records.has(c.id),
    status: skippedIds.has(c.id) ? 'skipped' : 'pending',
  }));

  // ── 列表视图 ──
  const listEl = h('div', { class: 'list' });
  const countLabel = h('span');
  const refreshCount = () => {
    const selectable = items.filter((i) => i.status !== 'skipped');
    const n = selectable.filter((i) => i.checked).length;
    countLabel.textContent = `已选 ${n} / ${selectable.length} 篇（自动跳过未更新 ${plan.skipped.length} 篇）`;
  };

  const renderRows = () => {
    listEl.replaceChildren(
      ...items.map((item) =>
        h('div', {
          class: 'row',
          onclick: () => {
            if (item.status === 'skipped') return;
            item.checked = !item.checked;
            renderRows();
          },
        },
          h('input', {
            type: 'checkbox',
            checked: item.checked,
            ...(item.status === 'skipped' ? { disabled: true } : {}),
            onclick: (e: Event) => e.stopPropagation(),
          }),
          h('span', { class: 't' }, item.title),
          item.exportedBefore ? h('span', { class: 'badge' }, '已导出过') : '',
          h('span', { class: 'd' },
            item.updatedAt ? new Date(item.updatedAt * 1000).toLocaleDateString('zh-CN') : ''),
        )),
    );
    refreshCount();
  };
  renderRows();

  const hasLlm = !!(settings.llm.apiKey && settings.llm.baseURL && settings.llm.model);
  const llmCheck = h('input', { type: 'checkbox' }) as HTMLInputElement;
  if (!hasLlm) llmCheck.disabled = true;

  const targetSel = h('select', {},
    h('option', { value: 'zip' }, 'Markdown（打包 ZIP 下载）'),
    ...(settings.notion.token && settings.notion.databaseId
      ? [h('option', { value: 'notion' }, 'Notion 数据库')]
      : []),
    ...(settings.yuque.token && settings.yuque.namespace
      ? [h('option', { value: 'yuque' }, '语雀知识库（增量更新）')]
      : []),
  );

  body.replaceChildren(
    h('div', { class: 'hint' },
      '批量导出会逐篇拉取对话原文并渲染；已导出且无新消息的对话自动跳过。',
      '未配置的目标（Notion / 语雀）请先到设置页填写。最近篇数默认 50，如需更多可在重复打开面板多次分批导出。'),
    h('div', { class: 'toolbar' },
      h('button', {
        class: 'btn-outline',
        onclick: () => { items.forEach((i) => { if (i.status !== 'skipped') i.checked = true; }); renderRows(); },
      }, '全选'),
      h('button', {
        class: 'btn-outline',
        onclick: () => { items.forEach((i) => { if (i.status !== 'skipped') i.checked = false; }); renderRows(); },
      }, '全不选'),
      countLabel),
    listEl,
    h('div', { class: 'radio' },
      h('label', {}, targetSel),
      h('label', { title: hasLlm ? '' : '未配置 API Key' }, llmCheck, 'AI 加工（较慢，消耗 token）')),
  );

  const startBtn = h('button', { class: 'btn' }, '🚀 开始导出');
  setFoot(countLabel, startBtn);
  startBtn.addEventListener('click', () => {
    const target = (targetSel as HTMLSelectElement).value as Target;
    void executeBatch(adapter, items, target, llmCheck.checked, body, setFoot, close);
  });
}

async function executeBatch(
  adapter: PlatformAdapter,
  items: ItemState[],
  target: Target,
  withLlm: boolean,
  body: HTMLElement,
  setFoot: (left: Node, right?: Node) => void,
  close: () => void,
): Promise<void> {
  const settings = await getSettings();
  const todo = items.filter((i) => i.checked && i.status !== 'skipped');
  const zipEntries: ZipEntry[] = [];
  let aborted = false;
  let done = 0;
  let failed = 0;

  const barFill = h('div', { style: { width: '0%' } });
  const progress = h('div', { class: 'progress' }, barFill);
  const log = h('div', { class: 'log' });
  const counter = h('span');

  const stopBtn = h('button', { class: 'btn-outline', onclick: () => { aborted = true; } }, '⏹ 停止');
  body.replaceChildren(h('div', { class: 'hint' }, '导出中…请保持本页面打开'), progress, log);
  setFoot(counter, stopBtn);

  const logLine = (text: string, cls?: string) => {
    log.append(h('div', { class: cls }, text));
    log.scrollTop = log.scrollHeight;
  };

  for (const item of todo) {
    if (aborted) break;
    counter.textContent = `${done}/${todo.length}${failed ? ` · 失败 ${failed}` : ''}`;
    try {
      const conv: UnifiedConversation = await adapter.fetchConversation!(item.id);
      let enrichment = ruleEnrich(conv);
      if (withLlm) {
        const resp: EnrichResponse = await chrome.runtime.sendMessage({
          type: 'chatharvest:enrich',
          conversation: conv,
        });
        if (resp?.ok && resp.enrichment) enrichment = resp.enrichment;
      }
      const markdown = renderMarkdown(conv, enrichment, {
        useCallouts: settings.export.useCallouts,
        includeThinking: settings.export.includeThinking,
        selectedIds: null,
        includeEnrichHead: true,
      });

      if (target === 'zip') {
        zipEntries.push({ name: buildFilename(conv), content: markdown });
        await recordExport(conv, 'markdown');
        logLine(`✅ ${conv.meta.title}`, 'ok');
      } else if (target === 'notion') {
        const r = await exportConversationToNotion(settings.notion, conv, markdown);
        await recordExport(conv, 'notion', { notionPageUrl: r.pageUrl });
        logLine(`✅ ${conv.meta.title} → ${r.pageUrl}`, 'ok');
      } else {
        const prev = await findExport(conv);
        const r = await exportConversationToYuque(settings.yuque, conv, markdown, prev?.yuqueSlug);
        await recordExport(conv, 'yuque', { yuqueSlug: r.slug });
        logLine(`${r.updated ? '♻️' : '✅'} ${conv.meta.title} → ${r.url}`, 'ok');
      }
      item.status = 'done';
      done++;
    } catch (err) {
      item.status = 'failed';
      failed++;
      logLine(`❌ ${item.title}：${err instanceof Error ? err.message : String(err)}`, 'err');
    }
    barFill.style.width = `${Math.round(((done + failed) / todo.length) * 100)}%`;
    await sleep(BATCH_INTERVAL_MS);
  }

  if (target === 'zip' && zipEntries.length > 0) {
    const bytes = createZip(zipEntries);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `ChatHarvest-${adapter.platform}-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    logLine(`📦 已打包 ${zipEntries.length} 篇为 ZIP 并开始下载`, 'ok');
  }

  const summary = aborted
    ? `已中止：完成 ${done}，失败 ${failed}`
    : `完成：成功 ${done}，失败 ${failed}`;
  logLine(summary, failed ? 'err' : 'ok');
  setFoot(h('span', {}, summary), h('button', { class: 'btn', onclick: close }, '关闭'));
}
