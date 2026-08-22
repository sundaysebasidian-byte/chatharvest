import { defineBackground } from '#imports';
import type { RuntimeMessage } from '@/ext/messages';
import { llmEnrich } from '@/core/enrich/llm';
import { ruleEnrich } from '@/core/enrich/rules';
import { exportConversationToNotion } from '@/core/renderers/notion';
import { exportConversationToYuque } from '@/core/renderers/yuque';
import { getSettings } from '@/ext/storage';
import type { UnifiedConversation } from '@/core/types';

const SAMPLE_CONVERSATION: UnifiedConversation = {
  meta: {
    id: 'test',
    platform: 'chatgpt',
    title: '连接测试',
    url: 'https://example.com',
    messageCount: 1,
  },
  messages: [
    { id: '1', role: 'user', text: '你好，这是连接测试。', attachments: [] },
  ],
};

async function handle(msg: RuntimeMessage): Promise<unknown> {
  switch (msg.type) {
    case 'chatharvest:enrich': {
      const s = await getSettings();
      if (s.llm.apiKey && s.llm.baseURL && s.llm.model) {
        try {
          return { ok: true, enrichment: await llmEnrich(msg.conversation, s.llm) };
        } catch (err) {
          return {
            ok: true,
            enrichment: ruleEnrich(msg.conversation),
            error: `AI 加工失败，已用规则版代替：${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }
      return { ok: true, enrichment: ruleEnrich(msg.conversation) };
    }

    case 'chatharvest:test-llm': {
      const s = await getSettings();
      if (!s.llm.apiKey || !s.llm.baseURL || !s.llm.model) {
        return { ok: false, error: '请先填写 API Key / Base URL / 模型名' };
      }
      try {
        const e = await llmEnrich(SAMPLE_CONVERSATION, s.llm);
        return { ok: true, summary: e.summary ?? '' };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    case 'chatharvest:export-markdown': {
      // service worker 中用 data: URL 触发下载（blob URL 在 MV3 SW 中不可靠）
      const url = `data:text/markdown;charset=utf-8,${encodeURIComponent(msg.markdown)}`;
      await chrome.downloads.download({ url, filename: msg.filename, saveAs: true });
      return { ok: true };
    }

    case 'chatharvest:export-notion': {
      const s = await getSettings();
      const result = await exportConversationToNotion(s.notion, msg.conversation, msg.markdown);
      return { ok: true, ...result };
    }

    case 'chatharvest:export-yuque': {
      const s = await getSettings();
      const result = await exportConversationToYuque(
        s.yuque,
        msg.conversation,
        msg.markdown,
        msg.existingSlug,
      );
      return { ok: true, ...result };
    }
  }
}

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
    handle(msg)
      .then((result) => sendResponse(result as never))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) } as never),
      );
    return true; // 异步响应
  });
});
