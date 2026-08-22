import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Enrichment,
  ExportRecord,
  UnifiedConversation,
} from '@/core/types';
import { PLATFORM_LABELS } from '@/core/types';
import { buildFilename, renderMarkdown } from '@/core/renderers/markdown';
import type {
  EnrichResponse,
  ExportMarkdownResponse,
  ExportNotionResponse,
  ExportYuqueResponse,
  ScrapeResponse,
} from '@/ext/messages';
import {
  clearExports,
  findExport,
  getSettings,
  listExports,
  recordExport,
  type Settings,
} from '@/ext/storage';

type Phase =
  | { kind: 'loading' }
  | { kind: 'ready'; conv: UnifiedConversation }
  | { kind: 'error'; message: string };

function snippet(text: string, n = 46): string {
  const flat = text.replace(/[#>*`\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > n ? flat.slice(0, n) + '…' : flat;
}

export default function App() {
  const [tab, setTab] = useState<'export' | 'history'>('export');
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selected, setSelected] = useState<Set<string> | null>(null); // null = 全部
  const [includeThinking, setIncludeThinking] = useState(true);
  const [useCallouts, setUseCallouts] = useState(true);
  const [enrichment, setEnrichment] = useState<Enrichment | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewText, setPreviewText] = useState('');
  const [editedMarkdown, setEditedMarkdown] = useState<string | null>(null);
  const [busyTarget, setBusyTarget] = useState<string | null>(null);
  const [history, setHistory] = useState<ExportRecord[]>([]);
  const [prevExport, setPrevExport] = useState<ExportRecord | null>(null);
  const [route, setRoute] = useState<'api' | 'dom' | null>(null);

  // ── 初始化：抓当前标签页对话 + 读设置 + 读历史 ──
  useEffect(() => {
    (async () => {
      const s = await getSettings();
      setSettings(s);
      setIncludeThinking(s.export.includeThinking);
      setUseCallouts(s.export.useCallouts);

      try {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!active?.id) throw new Error('找不到当前标签页');
        const resp: ScrapeResponse = await chrome.tabs.sendMessage(active.id, { type: 'chatharvest:scrape' });
        if (!resp?.ok || !resp.conversation) throw new Error(resp?.error ?? '抓取失败');
        setPhase({ kind: 'ready', conv: resp.conversation });
        setRoute(resp.route ?? null);
        setPrevExport(await findExport(resp.conversation));
        // 默认自动做规则版加工
        if (s.export.autoEnrich) {
          const er: EnrichResponse = await chrome.runtime.sendMessage({
            type: 'chatharvest:enrich',
            conversation: resp.conversation,
          });
          if (er?.ok && er.enrichment) setEnrichment(er.enrichment);
        }
      } catch (err) {
        setPhase({
          kind: 'error',
          message:
            err instanceof Error && err.message.includes('Could not establish connection')
              ? '当前页面不受支持。请打开一个 ChatGPT / Claude / DeepSeek 对话页再试。'
              : err instanceof Error
                ? err.message
                : String(err),
        });
      }
      setHistory(await listExports());
    })();
  }, []);

  const conv = phase.kind === 'ready' ? phase.conv : null;

  const generateMarkdown = useCallback(
    (c: UnifiedConversation): string =>
      renderMarkdown(c, enrichment, {
        useCallouts,
        includeThinking,
        selectedIds: selected ? [...selected] : null,
        includeEnrichHead: !!enrichment,
      }),
    [enrichment, includeThinking, useCallouts, selected],
  );

  const finalMarkdown = useCallback(
    (c: UnifiedConversation) => editedMarkdown ?? generateMarkdown(c),
    [editedMarkdown, generateMarkdown],
  );

  const toggleMsg = (id: string) => {
    if (!conv) return;
    const next = new Set(selected ?? conv.messages.map((m) => m.id));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    setEditedMarkdown(null); // 选择变化后弃用手动编辑
  };

  const selectAll = (on: boolean) => {
    if (!conv) return;
    setSelected(on ? null : new Set());
    setEditedMarkdown(null);
  };

  const runEnrich = async (forceLlm: boolean) => {
    if (!conv || enriching) return;
    if (forceLlm && !(settings?.llm.apiKey && settings.llm.baseURL && settings.llm.model)) {
      setNotice({ kind: 'err', text: '尚未配置 AI 加工的 API Key，请到设置页填写（也可使用规则版加工）' });
      return;
    }
    setEnriching(true);
    setNotice(null);
    try {
      let resp: EnrichResponse;
      if (forceLlm) {
        resp = await chrome.runtime.sendMessage({ type: 'chatharvest:enrich', conversation: conv });
      } else {
        const { ruleEnrich } = await import('@/core/enrich/rules');
        resp = { ok: true, enrichment: ruleEnrich(conv) };
      }
      if (resp?.ok && resp.enrichment) {
        setEnrichment(resp.enrichment);
        setEditedMarkdown(null);
        if (resp.error) setNotice({ kind: 'err', text: resp.error });
      } else {
        setNotice({ kind: 'err', text: resp?.error ?? '加工失败' });
      }
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setEnriching(false);
    }
  };

  const exportMarkdown = async () => {
    if (!conv) return;
    setBusyTarget('md');
    setNotice(null);
    try {
      const markdown = finalMarkdown(conv);
      const resp: ExportMarkdownResponse = await chrome.runtime.sendMessage({
        type: 'chatharvest:export-markdown',
        markdown,
        filename: buildFilename(conv),
      });
      if (!resp?.ok) throw new Error(resp?.error ?? '下载失败');
      const { unchanged } = await recordExport(conv, 'markdown');
      setPrevExport(await findExport(conv));
      setNotice({
        kind: 'ok',
        text: unchanged ? '已下载（与上次导出内容相同）' : '已下载 Markdown 笔记',
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyTarget(null);
    }
  };

  const exportClipboard = async () => {
    if (!conv) return;
    setBusyTarget('clip');
    try {
      await navigator.clipboard.writeText(finalMarkdown(conv));
      await recordExport(conv, 'clipboard');
      setPrevExport(await findExport(conv));
      setNotice({ kind: 'ok', text: '已复制到剪贴板' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyTarget(null);
    }
  };

  const exportNotion = async () => {
    if (!conv) return;
    if (!(settings?.notion.token && settings.notion.databaseId)) {
      setNotice({ kind: 'err', text: '尚未配置 Notion Token / Database ID，请到设置页填写' });
      return;
    }
    setBusyTarget('notion');
    setNotice(null);
    try {
      const resp: ExportNotionResponse = await chrome.runtime.sendMessage({
        type: 'chatharvest:export-notion',
        conversation: conv,
        markdown: finalMarkdown(conv),
      });
      if (!resp?.ok) throw new Error(resp?.error ?? 'Notion 导出失败');
      const { unchanged } = await recordExport(conv, 'notion', { notionPageUrl: resp.pageUrl });
      setPrevExport(await findExport(conv));
      setNotice({
        kind: 'ok',
        text: `已导出到 Notion（${resp.pagesCreated ?? 1} 页）${unchanged ? '（内容与上次相同）' : ''}`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyTarget(null);
    }
  };

  const exportYuque = async () => {
    if (!conv) return;
    if (!(settings?.yuque.token && settings.yuque.namespace)) {
      setNotice({ kind: 'err', text: '尚未配置语雀 Token / 知识库 namespace，请到设置页填写' });
      return;
    }
    setBusyTarget('yuque');
    setNotice(null);
    try {
      const prev = await findExport(conv);
      const resp: ExportYuqueResponse = await chrome.runtime.sendMessage({
        type: 'chatharvest:export-yuque',
        conversation: conv,
        markdown: finalMarkdown(conv),
        existingSlug: prev?.yuqueSlug,
      });
      if (!resp?.ok || !resp.slug) throw new Error(resp?.error ?? '语雀导出失败');
      await recordExport(conv, 'yuque', { yuqueSlug: resp.slug });
      setPrevExport(await findExport(conv));
      setNotice({
        kind: 'ok',
        text: `${resp.updated ? '已更新' : '已发布'}到语雀：${resp.url}`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyTarget(null);
    }
  };

  const openBatch = async () => {
    try {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (active?.id) await chrome.tabs.sendMessage(active.id, { type: 'chatharvest:open-batch' });
    } finally {
      window.close();
    }
  };

  const openPreview = () => {
    if (conv) setPreviewText(finalMarkdown(conv));
    setPreviewOpen(true);
  };

  const selectedCount = useMemo(() => {
    if (!conv) return 0;
    if (!selected) return conv.messages.length;
    return conv.messages.filter((m) => selected.has(m.id)).length;
  }, [conv, selected]);

  return (
    <div className="app">
      <Header conv={conv} tab={tab} setTab={setTab} prevExport={prevExport} route={route} />
      <div className="body">
        {tab === 'history' ? (
          <HistoryTab
            history={history}
            onClear={async () => {
              await clearExports();
              setHistory([]);
            }}
          />
        ) : phase.kind === 'loading' ? (
          <div className="state"><div className="big">⏳</div>正在读取当前对话…</div>
        ) : phase.kind === 'error' ? (
          <div className="state">
            <div className="big">🤔</div>
            {phase.message}
            <div style={{ marginTop: 10 }}>
              <button className="btn-ghost" onClick={() => location.reload()}>↻ 重试</button>
            </div>
          </div>
        ) : conv ? (
          <>
            <div className="section-title">
              <span>选择消息（{selectedCount}/{conv.messages.length}）</span>
              <span className="ops">
                <button onClick={() => selectAll(true)}>全选</button>
                <button onClick={() => selectAll(false)}>清空</button>
              </span>
            </div>
            <div className="msg-list">
              {conv.messages.map((m) => {
                const on = !selected || selected.has(m.id);
                return (
                  <div
                    key={m.id}
                    className={`msg-row ${on ? '' : 'off'}`}
                    onClick={() => toggleMsg(m.id)}
                  >
                    <input type="checkbox" checked={on} onChange={() => toggleMsg(m.id)} onClick={(e) => e.stopPropagation()} />
                    <span className={`role ${m.role === 'user' ? 'u' : 'a'}`}>
                      {m.role === 'user' ? '🧑' : '🤖'}
                    </span>
                    <span className="snippet">{snippet(m.text)}</span>
                  </div>
                );
              })}
            </div>

            <div className="opts">
              <label><input type="checkbox" checked={includeThinking} onChange={(e) => { setIncludeThinking(e.target.checked); setEditedMarkdown(null); }} />思考过程</label>
              <label><input type="checkbox" checked={useCallouts} onChange={(e) => { setUseCallouts(e.target.checked); setEditedMarkdown(null); }} />Obsidian 高亮块</label>
            </div>

            <EnrichCard
              enrichment={enrichment}
              enriching={enriching}
              hasLlmKey={!!(settings?.llm.apiKey && settings.llm.baseURL && settings.llm.model)}
              onRules={() => runEnrich(false)}
              onLlm={() => runEnrich(true)}
            />

            {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}

            <div className="actions">
              <button className="btn-primary" disabled={busyTarget !== null || selectedCount === 0} onClick={exportMarkdown}>
                {busyTarget === 'md' ? '⏳ 导出中…' : '⬇️ Markdown'}
              </button>
              <button className="btn-secondary" disabled={busyTarget !== null || selectedCount === 0} onClick={exportClipboard}>
                📋 复制
              </button>
              <button className="btn-primary" disabled={busyTarget !== null || selectedCount === 0} onClick={exportNotion}>
                {busyTarget === 'notion' ? '⏳ Notion…' : '🚀 Notion'}
              </button>
              <button className="btn-primary" disabled={busyTarget !== null || selectedCount === 0} onClick={exportYuque}>
                {busyTarget === 'yuque' ? '⏳ 语雀…' : '🐦 语雀'}
              </button>
              <button className="btn-secondary" disabled={selectedCount === 0} onClick={openPreview}>
                👁 预览 / 编辑
              </button>
              <button className="btn-secondary wide" onClick={openBatch}>
                📚 批量导出历史对话
              </button>
            </div>
          </>
        ) : null}
      </div>

      {previewOpen && (
        <div className="preview-mask" onClick={() => setPreviewOpen(false)}>
          <div className="preview" onClick={(e) => e.stopPropagation()}>
            <h3>📝 笔记预览（可直接编辑，编辑后以此为准导出）</h3>
            <textarea value={previewText} onChange={(e) => setPreviewText(e.target.value)} />
            <div className="foot">
              <button className="btn-ghost" onClick={() => setPreviewOpen(false)}>取消</button>
              <button
                className="btn-primary"
                style={{ border: 'none', padding: '6px 16px', borderRadius: 7, cursor: 'pointer' }}
                onClick={() => {
                  setEditedMarkdown(previewText);
                  setPreviewOpen(false);
                  setNotice({ kind: 'ok', text: '已保存编辑，导出将使用编辑后的版本' });
                }}
              >
                保存编辑
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Header({
  conv,
  tab,
  setTab,
  prevExport,
  route,
}: {
  conv: UnifiedConversation | null;
  tab: 'export' | 'history';
  setTab: (t: 'export' | 'history') => void;
  prevExport: ExportRecord | null;
  route: 'api' | 'dom' | null;
}) {
  return (
    <>
      <div className="header">
        <div className="row">
          <h1>📝 ChatHarvest</h1>
          <button className="icon-btn" onClick={() => chrome.runtime.openOptionsPage()}>⚙️ 设置</button>
        </div>
        {conv && (
          <>
            <div className="sub" title={conv.meta.title}>
              <span className="badge">{PLATFORM_LABELS[conv.meta.platform]}</span>{' '}
              {conv.meta.title}
              {route === 'dom' && (
                <span className="badge" style={{ background: '#fef3c7', color: '#92400e', marginLeft: 4 }} title="内部 API 不可用，已降级为页面解析；若内容缺失请刷新页面后重试">
                  DOM 降级
                </span>
              )}
            </div>
            <div className="sub">
              {conv.meta.model ? `${conv.meta.model} · ` : ''}
              {conv.meta.messageCount} 条消息
              {prevExport ? ` · 上次导出 ${new Date(prevExport.exportedAt * 1000).toLocaleString('zh-CN')}` : ''}
            </div>
          </>
        )}
      </div>
      <div className="tabs">
        <button className={tab === 'export' ? 'active' : ''} onClick={() => setTab('export')}>导出</button>
        <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>历史</button>
      </div>
    </>
  );
}

function EnrichCard({
  enrichment,
  enriching,
  hasLlmKey,
  onRules,
  onLlm,
}: {
  enrichment: Enrichment | null;
  enriching: boolean;
  hasLlmKey: boolean;
  onRules: () => void;
  onLlm: () => void;
}) {
  return (
    <div className="enrich">
      <div className="head">
        <b>✨ 知识加工</b>
        <span>
          <button className="btn-ghost" disabled={enriching} onClick={onRules}>规则版</button>{' '}
          <button className="btn-ghost" disabled={enriching || !hasLlmKey} title={hasLlmKey ? '用自己的 API Key 生成摘要' : '未配置 API Key'} onClick={onLlm}>
            {enriching ? '生成中…' : 'AI 加工'}
          </button>
        </span>
      </div>
      {enrichment ? (
        <>
          <div className="head"><span className="gen">{enrichment.generatedBy === 'llm' ? 'AI 生成' : '规则生成'} · {new Date(enrichment.generatedAt * 1000).toLocaleTimeString('zh-CN')}</span></div>
          {enrichment.summary && <div className="summary">{enrichment.summary}</div>}
          {enrichment.tags.length > 0 && (
            <div className="tags">{enrichment.tags.map((t) => <span className="tag" key={t}>#{t}</span>)}</div>
          )}
          {enrichment.actionItems.length > 0 && (
            <ul>{enrichment.actionItems.map((a, i) => <li key={i}>{a}</li>)}</ul>
          )}
          {enrichment.codeInventory.length > 0 && (
            <ul>
              {enrichment.codeInventory.map((c, i) => (
                <li key={i}><code>{c.language}</code> — <code>{c.command}</code></li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <div className="empty">点击「规则版」或「AI 加工」，自动生成摘要 / 标签 / 行动项，写进笔记头部。</div>
      )}
    </div>
  );
}

function HistoryTab({ history, onClear }: { history: ExportRecord[]; onClear: () => void }) {
  if (history.length === 0) {
    return <div className="hist-empty">还没有导出记录。<br />在对话页点「⬇️ Markdown」或「🚀 Notion」后，这里会记录去重指纹。</div>;
  }
  return (
    <>
      {history.map((r) => (
        <div className="hist-row" key={r.key}>
          <span>{r.platform === 'chatgpt' ? '🟢' : r.platform === 'claude' ? '🟠' : '🔵'}</span>
          <span className="t" title={r.title}>{r.title}</span>
          <span className="meta">{new Date(r.exportedAt * 1000).toLocaleDateString('zh-CN')} · {r.target}</span>
          {r.notionPageUrl && <a href={r.notionPageUrl} target="_blank" rel="noreferrer">打开</a>}
        </div>
      ))}
      <button className="danger" onClick={onClear}>清空历史</button>
    </>
  );
}
