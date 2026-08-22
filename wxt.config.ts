import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  publicDir: 'src/public',
  manifest: {
    name: 'ChatHarvest · AI 对话笔记导出',
    short_name: 'ChatHarvest',
    description:
      '把 ChatGPT / Claude / DeepSeek 对话一键沉淀为结构化笔记：自动摘要、标签、行动项，支持批量导出，输出 Markdown / Notion / 语雀 / 剪贴板。全部本地处理，零服务器。',
    icons: {
      '16': 'icon/16.png',
      '32': 'icon/32.png',
      '48': 'icon/48.png',
      '128': 'icon/128.png',
    },
    permissions: ['storage', 'downloads', 'clipboardWrite'],
    host_permissions: [
      'https://chatgpt.com/*',
      'https://chat.openai.com/*',
      'https://claude.ai/*',
      'https://chat.deepseek.com/*',
      'https://api.notion.com/*',
      'https://www.yuque.com/*',
      'https://api.openai.com/*',
      'https://api.deepseek.com/*',
      'https://openrouter.ai/*',
    ],
  },
});
