import { defineContentScript } from '#imports';
import type { EnrichResponse, ScrapeResponse, TabMessage } from '@/ext/messages';
import { scrapeCurrentConversation } from '@/core/adapters';
import { buildFilename, renderMarkdown } from '@/core/renderers/markdown';
import { getSettings } from '@/ext/storage';
import type { Enrichment, UnifiedConversation } from '@/core/types';
import { openBatchOverlay } from './content/batch';

async function buildNote(withLlm: boolean): Promise<{ markdown: string; filename: string }> {
  const { conversation: conv } = await scrapeCurrentConversation(location);
  let enrichment: Enrichment | null = null;
  const settings = await getSettings();
  const wantLlm = withLlm && settings.llm.apiKey && settings.llm.baseURL && settings.llm.model;
  if (settings.export.autoEnrich || wantLlm) {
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
    includeEnrichHead: !!enrichment,
  });
  return { markdown, filename: buildFilename(conv) };
}

function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function injectPanel(): void {
  const host = document.createElement('div');
  host.id = 'chatharvest-host';
  host.style.cssText = 'position:fixed;z-index:2147483646;right:20px;bottom:20px;';
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
    .fab { width: 44px; height: 44px; border-radius: 50%; border: none; cursor: pointer;
      background: linear-gradient(135deg, #6366f1, #a855f7); color: #fff; font-size: 20px;
      box-shadow: 0 4px 14px rgba(99,102,241,.45); transition: transform .15s; }
    .fab:hover { transform: scale(1.08); }
    .panel { position: absolute; right: 0; bottom: 54px; width: 240px; background: #fff; border-radius: 12px;
      padding: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.18); display: none; }
    .panel.open { display: block; }
    .panel button.act { display: flex; align-items: center; gap: 8px; width: 100%; border: none; background: #f5f5f7;
      border-radius: 8px; padding: 9px 10px; font-size: 13px; cursor: pointer; color: #1f2328; margin-top: 6px; text-align: left; }
    .panel button.act:hover { background: #ebebf0; }
    .panel button.act:disabled { opacity: .5; cursor: wait; }
    .panel .sep { height: 1px; background: #e5e7eb; margin: 8px 4px 2px; }
    .status { font-size: 12px; margin-top: 8px; min-height: 16px; color: #6b7280; line-height: 1.4; }
    .status.err { color: #dc2626; }
    .status.ok { color: #059669; }
  `;
  shadow.appendChild(style);

  const fab = document.createElement('button');
  fab.className = 'fab';
  fab.title = 'ChatHarvest · 导出笔记';
  fab.textContent = '📝';

  const panel = document.createElement('div');
  panel.className = 'panel';

  const status = document.createElement('div');
  status.className = 'status';
  panel.appendChild(status);

  let busy = false;
  const buttons: HTMLButtonElement[] = [];

  const mkBtn = (emoji: string, label: string, onClick: () => void | Promise<void>) => {
    const b = document.createElement('button');
    b.className = 'act';
    b.innerHTML = `<span>${emoji}</span><span>${label}</span>`;
    b.addEventListener('click', () => void onClick());
    if (label.includes('批量')) panel.appendChild(document.createElement('div')).className = 'sep';
    panel.appendChild(b);
    buttons.push(b);
    return b;
  };

  const run = async (withLlm: boolean, deliver: (n: { markdown: string; filename: string }) => Promise<void>) => {
    if (busy) return;
    busy = true;
    buttons.forEach((b) => (b.disabled = true));
    status.className = 'status';
    status.textContent = '正在解析对话…';
    try {
      const note = await buildNote(withLlm);
      status.textContent = '正在导出…';
      await deliver(note);
      status.className = 'status ok';
      status.textContent = '✅ 已导出';
    } catch (err) {
      status.className = 'status err';
      status.textContent = `❌ ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      busy = false;
      buttons.forEach((b) => (b.disabled = false));
    }
  };

  mkBtn('⬇️', '下载 Markdown 笔记', () => run(false, async (n) => downloadText(n.filename, n.markdown)));
  mkBtn('📋', '复制到剪贴板', () =>
    run(false, async (n) => {
      await navigator.clipboard.writeText(n.markdown);
    }),
  );
  mkBtn('✨', 'AI 加工后下载', () => run(true, async (n) => downloadText(n.filename, n.markdown)));
  mkBtn('📚', '批量导出历史对话', () => openBatchOverlay());
  mkBtn('🧩', '打开导出面板', () => chrome.runtime.openOptionsPage());

  fab.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.toggle('open');
  });
  document.addEventListener('click', (e) => {
    if (e.composedPath()[0] !== fab) panel.classList.remove('open');
  });

  shadow.appendChild(fab);
  shadow.appendChild(panel);
  document.documentElement.appendChild(host);
}

export default defineContentScript({
  matches: [
    'https://chatgpt.com/*',
    'https://chat.openai.com/*',
    'https://claude.ai/*',
    'https://chat.deepseek.com/*',
  ],
  runAt: 'document_idle',
  main() {
    chrome.runtime.onMessage.addListener((msg: TabMessage, _sender, sendResponse) => {
      if (msg?.type === 'chatharvest:scrape') {
        scrapeCurrentConversation(location)
          .then(({ conversation, route }) => {
            const resp: ScrapeResponse = { ok: true, conversation, route };
            sendResponse(resp);
          })
          .catch((err: unknown) => {
            const resp: ScrapeResponse = {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            };
            sendResponse(resp);
          });
        return true;
      }
      if (msg?.type === 'chatharvest:open-batch') {
        openBatchOverlay();
        sendResponse({ ok: true });
        return false;
      }
      return false;
    });

    injectPanel();
  },
});
