# 📝 ChatHarvest · AI 对话笔记导出

> 把 ChatGPT / Claude / DeepSeek 的对话一键沉淀为**结构化知识笔记**——不是搬运对话，而是自动加工出摘要、标签、行动项和代码清单，导出到 Markdown（Obsidian / 本地）、Notion 或剪贴板。全部本地处理，零服务器，不设付费墙。

## 为什么做这个

对市面同类产品的调研结论（2026-08）：

| 现状 | ChatHarvest 的回答 |
|---|---|
| 几乎所有工具都是「原文搬运工」 | 导出时自动生成**摘要 / 标签 / 行动项 / 代码清单**，写入笔记头部 |
| 一个插件只支持一个平台 × 一个目标 | 一个扩展覆盖 **ChatGPT + Claude + DeepSeek × Markdown + Notion + 剪贴板** |
| 平台一改版插件就失效 | 优先走平台**内部 API 拿原始 JSON**（抗 UI 改版），DOM 解析仅作降级 |
| 隐私顾虑（数据过服务器、token 托管） | **纯本地处理**；AI 加工 BYOK（自带 Key，浏览器直连），Notion token 只存本地 |
| 批量导出被锁在付费墙 | MIT 开源，无任何功能墙 |

## 功能

- **采集**
  - 单条对话完整导出（保留分支语义：只取当前激活分支，不混入 regenerate 旧版本）
  - 勾选部分消息导出（弹窗里逐条勾选）
  - 保真支持：代码块（语言标注）、LaTeX、表格、图片附件、Claude Artifacts（含多版本历史）、thinking 思考过程（折叠显示）
- **✨ 知识加工**（核心差异）
  - 规则版（零配置）：话题摘要、领域标签（中英文词表）、行动项抽取（中英文句式）、代码清单（每块取首条可执行命令）
  - AI 版（BYOK）：填入任意 OpenAI 兼容 API Key（OpenAI / DeepSeek / OpenRouter / 自定义），LLM 生成更高质量加工
- **输出**
  - Markdown：YAML frontmatter（标题/平台/模型/时间/标签/摘要）+ Obsidian callout 高亮块（可关）+ 可编辑预览
  - Notion：自动映射数据库属性，块级转换（代码块/表格/嵌套列表/任务），限速队列（3 req/s）+ 429 退避，超 900 块自动开「续篇」子页
  - 剪贴板一键复制
- **增量去重**：对话指纹（消息数 + 末条消息哈希），重复导出自动识别「内容与上次相同」
- **页面内快捷按钮**：三个平台右下角悬浮「📝」按钮，不打开弹窗直接下载 / 复制 / AI 加工下载

## 安装（开发者模式）

```bash
npm install
npm run build          # 产出 .output/chrome-mv3
# Chrome → 扩展程序 → 开发者模式 → 加载已解压的扩展程序 → 选择 .output/chrome-mv3
```

打包分发：`npm run zip` → `.output/chatharvest-0.1.0-chrome.zip`

## 使用

1. 打开一个 ChatGPT / Claude / DeepSeek 对话页
2. 点击工具栏 📝 图标（或页面右下角悬浮按钮）
3. 勾选要导出的消息 → 生成知识加工 → 选目标：⬇️ Markdown / 📋 复制 / 🚀 Notion
4. 👁 预览里可直接编辑 Markdown，编辑后以此为准导出

**Notion 配置**：[notion.so/my-integrations](https://www.notion.so/my-integrations) 创建 Internal Integration → Token 填入设置页 → 目标数据库 `…→ Connections` 接入该 Integration → 数据库 ID（URL 中 `?v=` 之前那段）填入设置页 → 「测试连接」。

**AI 加工配置**：设置页选服务商（或自定义 OpenAI 兼容端点）→ 填 Key → 测试连接。

## 架构

```
src/
├── core/                    # 纯逻辑层（100% 可单测，不碰浏览器 API）
│   ├── types.ts             # UnifiedConversation 统一对话模型
│   ├── adapters/            # 平台适配器：API 优先 + DOM 降级
│   │   ├── chatgpt.ts       #   backend-api/conversation 原始 JSON，沿 current_node 走激活分支
│   │   ├── claude.ts        #   /api/organizations/{org}/chat_conversations，thinking/artifact 块解析
│   │   ├── deepseek.ts      #   DOM 模式（实验性，见下）
│   │   └── dom-to-md.ts     #   DOM → Markdown 通用转换
│   ├── renderers/
│   │   ├── markdown.ts      # frontmatter + callout + 加工头 + 指纹
│   │   └── notion.ts        # MD → blocks、嵌套列表、表格行挂载、限速、分页续篇
│   └── enrich/
│       ├── rules.ts         # 规则版加工（零依赖兜底）
│       └── llm.ts           # BYOK OpenAI 兼容调用
├── ext/                     # 浏览器 API 封装（storage / 消息协议）
└── entrypoints/             # WXT 入口：background / content / popup / options
```

设计要点：

- **适配器双路线**：`fetchConversation`（内部 API，原始 JSON，抗改版）失败自动降级 `scrapeFromDOM`。新增平台只需实现 `PlatformAdapter` 接口。
- **统一数据模型**：三个平台的异构结构（ChatGPT 的 mapping 树、Claude 的 content blocks、DeepSeek 的 DOM）都先归一为 `UnifiedConversation`，渲染与加工层完全平台无关。
- **隐私**：host 权限只覆盖三个 AI 站 + Notion + 常见 LLM API 端点；没有后端，没有任何遥测。

## 平台支持状态

| 平台 | 路线 | 状态 |
|---|---|---|
| ChatGPT | 内部 API + DOM 降级 | ✅ 稳定（API 路线不依赖页面 DOM） |
| Claude | 内部 API + DOM 降级 | ✅ 稳定 |
| DeepSeek | 仅 DOM | ⚡ 实验性（网页端有 PoW 风控，无稳定 API 可走；选择器候选列表 + 角色启发式，改版后可能失效） |

## 开发

```bash
npm test          # 48 个单元测试（fixture 驱动：分支/多模态/thinking/artifact/表格/嵌套列表/去重）
npm run typecheck # tsc --noEmit
npm run dev       # WXT 开发模式（热重载）
npm run icons     # 重新生成图标（零依赖 PNG 编码器）
```

## Roadmap

- [ ] 批量导出全部历史对话（适配器已预留 `listConversations` 接口位）
- [ ] 后台自动增量同步（对话更新 → 自动更新同一笔记）
- [ ] 飞书 / 语雀 / 思源笔记渲染器（渲染器接口已解耦，欢迎 PR）
- [ ] Gemini / Kimi 适配器
- [ ] 对话历史本地全文搜索

## License

MIT
