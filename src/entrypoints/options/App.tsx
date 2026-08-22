import { useEffect, useState } from 'react';
import { LLM_PRESETS } from '@/core/enrich/llm';
import { NotionClient } from '@/core/renderers/notion';
import { YuqueClient } from '@/core/renderers/yuque';
import { getSettings, saveSettings, type Settings } from '@/ext/storage';

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [preset, setPreset] = useState('openai');
  const [llmMsg, setLlmMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [notionMsg, setNotionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [yuqueMsg, setYuqueMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState<'llm' | 'notion' | 'yuque' | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const s = await getSettings();
      setSettings(s);
      const match = LLM_PRESETS.find(
        (p) => p.baseURL !== '' && p.baseURL === s.llm.baseURL,
      );
      setPreset(match?.id ?? (s.llm.baseURL ? 'custom' : 'openai'));
    })();
  }, []);

  if (!settings) return <div className="page"><p>加载中…</p></div>;

  const patchLlm = (part: Partial<Settings['llm']>) =>
    setSettings({ ...settings, llm: { ...settings.llm, ...part } });
  const patchNotion = (part: Partial<Settings['notion']>) =>
    setSettings({ ...settings, notion: { ...settings.notion, ...part } });
  const patchExport = (part: Partial<Settings['export']>) =>
    setSettings({ ...settings, export: { ...settings.export, ...part } });

  const applyPreset = (id: string) => {
    setPreset(id);
    const p = LLM_PRESETS.find((x) => x.id === id);
    if (p && p.baseURL) patchLlm({ baseURL: p.baseURL, model: p.defaultModel });
  };

  const patchYuque = (part: Partial<Settings['yuque']>) =>
    setSettings({ ...settings, yuque: { ...settings.yuque, ...part } });

  const testYuque = async () => {
    setTesting('yuque');
    setYuqueMsg(null);
    try {
      const client = new YuqueClient(settings.yuque.token);
      const login = await client.ping();
      setYuqueMsg({
        ok: true,
        text: `连接成功！当前用户：${login}。请确认知识库 namespace「${settings.yuque.namespace || '未填写'}」格式为 用户名/知识库slug。`,
      });
    } catch (err) {
      setYuqueMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(null);
    }
  };

  const save = async () => {
    await saveSettings(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  const testLlm = async () => {
    setTesting('llm');
    setLlmMsg(null);
    await saveSettings(settings); // 测试前先保存，后台读取最新配置
    try {
      const resp: { ok: boolean; summary?: string; error?: string } =
        await chrome.runtime.sendMessage({ type: 'chatharvest:test-llm' });
      setLlmMsg(
        resp?.ok
          ? { ok: true, text: `连接成功！模型返回：「${resp.summary ?? ''}」` }
          : { ok: false, text: resp?.error ?? '测试失败' },
      );
    } catch (err) {
      setLlmMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(null);
    }
  };

  const testNotion = async () => {
    setTesting('notion');
    setNotionMsg(null);
    try {
      const client = new NotionClient(settings.notion.token);
      const db = await client.getDatabase(settings.notion.databaseId);
      const title = (db?.title ?? []).map((t: any) => t.plain_text).join('');
      setNotionMsg({ ok: true, text: `连接成功！数据库「${title || '(无标题)'}」，共 ${Object.keys(db?.properties ?? {}).length} 个属性` });
    } catch (err) {
      setNotionMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(null);
    }
  };

  return (
    <div className="page">
      <h1>📝 ChatHarvest 设置</h1>
      <p className="lead">
        所有数据（API Key、导出历史）只保存在浏览器本地 <code className="k">chrome.storage</code>，
        不经过任何服务器。
      </p>

      <div className="card">
        <h2>✨ AI 知识加工（BYOK：自带 API Key）</h2>
        <p className="hint">
          配置后导出时可自动生成高质量摘要 / 标签 / 行动项。不配置则使用内置规则版加工。
          Key 仅存在本地，由浏览器直接调用所选服务。
        </p>
        <div className="field">
          <label>服务商</label>
          <select value={preset} onChange={(e) => applyPreset(e.target.value)}>
            {LLM_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </div>
        <div className="grid2">
          <div className="field">
            <label>Base URL（OpenAI 兼容）</label>
            <input
              value={settings.llm.baseURL}
              placeholder="https://api.openai.com/v1"
              onChange={(e) => patchLlm({ baseURL: e.target.value })}
            />
          </div>
          <div className="field">
            <label>模型名</label>
            <input
              value={settings.llm.model}
              placeholder="gpt-4o-mini"
              onChange={(e) => patchLlm({ model: e.target.value })}
            />
          </div>
        </div>
        <div className="field">
          <label>API Key</label>
          <input
            type="password"
            value={settings.llm.apiKey}
            placeholder="sk-…"
            onChange={(e) => patchLlm({ apiKey: e.target.value })}
          />
        </div>
        <button className="btn" onClick={testLlm} disabled={testing === 'llm'}>
          {testing === 'llm' ? '测试中…' : '测试连接'}
        </button>
        {llmMsg && <div className={`msg ${llmMsg.ok ? 'ok' : 'err'}`}>{llmMsg.text}</div>}
      </div>

      <div className="card">
        <h2>🚀 Notion 导出</h2>
        <p className="hint">
          在 <a href="https://www.notion.so/my-integrations" target="_blank" rel="noreferrer">notion.so/my-integrations</a>{' '}
          创建 Internal Integration 拿到 Token；在目标数据库的 <code className="k">…→ Connections</code> 里接入该 Integration，
          再把数据库 URL 中 <code className="k">?v= 之前</code>的那串字符填到 Database ID。
        </p>
        <div className="field">
          <label>Integration Token（secret_…）</label>
          <input
            type="password"
            value={settings.notion.token}
            placeholder="secret_…"
            onChange={(e) => patchNotion({ token: e.target.value.trim() })}
          />
        </div>
        <div className="field">
          <label>Database ID</label>
          <input
            value={settings.notion.databaseId}
            placeholder="32 位字符串"
            onChange={(e) => patchNotion({ databaseId: e.target.value.trim() })}
          />
        </div>
        <button className="btn" onClick={testNotion} disabled={testing === 'notion'}>
          {testing === 'notion' ? '测试中…' : '测试连接'}
        </button>
        {notionMsg && <div className={`msg ${notionMsg.ok ? 'ok' : 'err'}`}>{notionMsg.text}</div>}
      </div>

      <div className="card">
        <h2>🐦 语雀导出（增量更新）</h2>
        <p className="hint">
          在语雀 <a href="https://www.yuque.com/settings/tokens" target="_blank" rel="noreferrer">设置 → 开发者</a>{' '}
          创建 Token（需要「文档」读写权限）。知识库 namespace 是知识库地址{' '}
          <code className="k">yuque.com/用户名/知识库slug</code> 里的最后两段，如{' '}
          <code className="k">sebasidian/notes</code>。
          同一对话再次导出时会<b>更新同一篇文档</b>，不会重复建文。
        </p>
        <div className="grid2">
          <div className="field">
            <label>Token</label>
            <input
              type="password"
              value={settings.yuque.token}
              placeholder="在语雀设置中生成"
              onChange={(e) => patchYuque({ token: e.target.value.trim() })}
            />
          </div>
          <div className="field">
            <label>知识库 namespace</label>
            <input
              value={settings.yuque.namespace}
              placeholder="sebasidian/notes"
              onChange={(e) => patchYuque({ namespace: e.target.value.trim() })}
            />
          </div>
        </div>
        <button className="btn" onClick={testYuque} disabled={testing === 'yuque'}>
          {testing === 'yuque' ? '测试中…' : '测试连接'}
        </button>
        {yuqueMsg && <div className={`msg ${yuqueMsg.ok ? 'ok' : 'err'}`}>{yuqueMsg.text}</div>}
      </div>

      <div className="card">
        <h2>⚙️ 导出偏好</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.export.autoEnrich}
            onChange={(e) => patchExport({ autoEnrich: e.target.checked })}
          />
          打开面板时自动生成知识加工（规则版；配置 Key 后走 AI）
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.export.useCallouts}
            onChange={(e) => patchExport({ useCallouts: e.target.checked })}
          />
          Markdown 使用 Obsidian 高亮块（callout）样式（关闭则用普通标题分节）
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.export.includeThinking}
            onChange={(e) => patchExport({ includeThinking: e.target.checked })}
          />
            包含 AI 思考过程（reasoning，折叠显示）
        </label>
      </div>

      <div className="save-bar">
        <button className="btn" onClick={save}>保存设置</button>
        {saved && <span style={{ marginLeft: 10, color: '#059669', fontSize: 13 }}>✅ 已保存</span>}
      </div>
    </div>
  );
}
