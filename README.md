# 📝 ChatHarvest · AI 对话笔记导出

> 把 ChatGPT / Claude / DeepSeek 的对话一键沉淀为**结构化知识笔记**——不是搬运对话，而是自动加工出摘要、标签、行动项和代码清单，支持批量导出全部历史，输出到 Markdown（Obsidian / 本地）、Notion、语雀或剪贴板。全部本地处理，零服务器，不设付费墙。MIT 开源。

## 安装

### 方式一：GitHub Release（免开发者模式构建）

1. 到 [**Releases**](https://github.com/sundaysebasidian-byte/chatharvest/releases) 下载最新 `chatharvest-*.zip` 并解压
2. Chrome 打开 `chrome://extensions` → 右上角开启「**开发者模式**」
3. 「加载已解压的扩展程序」→ 选择解压出的文件夹
4. 工具栏出现 📝 即可使用（首次使用见[用户手册](docs/用户手册.md)）

### 方式二：从源码构建

```bash
git clone https://github.com/sundaysebasidian-byte/chatharvest.git
cd chatharvest
npm install && npm run build
# 加载 .output/chrome-mv3（同上第 2、3 步）
```

更新版本：下载新 Release 解压覆盖，或在 `chrome://extensions` 删除后重新加载新文件夹。设置与导出历史保留在浏览器本地，不会丢失。

## 为什么做这个

对市面同类产品的调研结论（2026-08）：

| 现状 | ChatHarvest 的回答 |
|---|---|
| 几乎所有工具都是「原文搬运工」 | 导出时自动生成**摘要 / 标签 / 行动项 / 代码清单**，写入笔记头部 |
| 一个插件只支持一个平台 × 一个目标 | 一个扩展覆盖 **ChatGPT + Claude + DeepSeek × Markdown + Notion + 语雀 + 剪贴板** |
| 平台一改版插件就失效 | 优先走平台**内部 API 拿原始 JSON**（抗 UI 改版），DOM 解析仅作降级 |
| 批量导出被锁在付费墙 | **批量导出免费**：拉取全部历史 → 勾选 → 打包 ZIP / 逐篇进 Notion 或语雀 |
| 中文笔记生态几乎空白 | **语雀官方 API 深度集成**：同一对话再次导出自动更新同一篇文档（真增量，不重复建文） |
| 隐私顾虑（数据过服务器、token 托管） | **纯本地处理**；AI 加工 BYOK（自带 Key，浏览器直连），所有 token 只存本地 |

## 功能

- **采集**
  - 单条对话完整导出（保留分支语义：只取当前激活分支，不混入 regenerate 旧版本）
  - 勾选部分消息导出（弹窗里逐条勾选）
  - **📚 批量导出全部历史**：分页拉取最近 50 篇对话列表 → 勾选 → 一键导出；已导出且无新消息的对话自动跳过；带进度条、逐条日志与中止按钮
  - 保真支持：代码块（语言标注）、LaTeX、表格、图片附件、Claude Artifacts（含多版本历史）、thinking 思考过程（折叠显示）
- **✨ 知识加工**（核心差异）
  - 规则版（零配置）：话题摘要、领域标签（中英文词表）、行动项抽取（中英文句式）、代码清单（每块取首条可执行命令）
  - AI 版（BYOK）：填入任意 OpenAI 兼容 API Key（OpenAI / DeepSeek / OpenRouter / 自定义），LLM 生成更高质量加工；批量导出也可启用
- **输出**
  - Markdown：YAML frontmatter（标题/平台/模型/时间/标签/摘要）+ Obsidian callout 高亮块（可关）+ 可编辑预览
  - Notion：自动映射数据库属性，块级转换（代码块/表格/嵌套列表/任务），限速队列（3 req/s）+ 429 退避，超 900 块自动开「续篇」子页
  - **语雀：官方 API v2 集成，同一对话再次导出自动 PUT 更新同一篇文档**（增量同步，不重复建文）
  - 剪贴板一键复制
- **增量去重**：对话指纹（消息数 + 末条消息哈希），单篇重复导出自动识别「内容与上次相同」；批量导出按更新时间跳过未变对话
- **页面内快捷按钮**：三个平台右下角悬浮「📝」按钮——下载 / 复制 / AI 加工下载 / 批量导出 / 打开设置
- **健壮性**：所有平台请求 15s 超时；API 路线失败自动降级 DOM 解析，并在弹窗顶部显示「DOM 降级」标记

## 使用

1. 打开一个 ChatGPT / Claude / DeepSeek 对话页
2. 点击工具栏 📝 图标（或页面右下角悬浮按钮）
3. 勾选要导出的消息 → 生成知识加工 → 选目标：⬇️ Markdown / 📋 复制 / 🚀 Notion
4. 👁 预览里可直接编辑 Markdown，编辑后以此为准导出

**Notion 配置**：[notion.so/my-integrations](https://www.notion.so/my-integrations) 创建 Internal Integration → Token 填入设置页 → 目标数据库 `…→ Connections` 接入该 Integration → 数据库 ID（URL 中 `?v=` 之前那段）填入设置页 → 「测试连接」。

**语雀配置**：[yuque.com/settings/tokens](https://www.yuque.com/settings/tokens) 创建 Token（需文档读写权限）→ 填入设置页 → 知识库 namespace 填 `用户名/知识库slug`（知识库地址的最后两段）→「测试连接」。

**AI 加工配置**：设置页选服务商（或自定义 OpenAI 兼容端点）→ 填 Key → 测试连接。

**批量导出**：在 ChatGPT / Claude 站点 → 悬浮按钮「📚 批量导出历史对话」（或弹窗里的批量按钮）→ 选择目标（ZIP / Notion / 语雀）→ 开始。循环间隔 700ms 保护平台限流；请保持页面打开直至完成。

## 架构

```
src/
├── core/                    # 纯逻辑层（100% 可单测，不碰浏览器 API）
│   ├── types.ts             # UnifiedConversation 统一对话模型
│   ├── adapters/            # 平台适配器：API 优先 + DOM 降级
│   │   ├── chatgpt.ts       #   backend-api 原始 JSON：对话树沿 current_node 走激活分支 + 分页历史列表
│   │   ├── claude.ts        #   /api/organizations：thinking/artifact 块解析 + 历史列表
│   │   ├── deepseek.ts      #   DOM 模式（实验性，见下）
│   │   └── dom-to-md.ts     #   DOM → Markdown 通用转换
│   ├── renderers/
│   │   ├── markdown.ts      # frontmatter + callout + 加工头 + 指纹
│   │   ├── notion.ts        # MD → blocks、嵌套列表、表格行挂载、限速、分页续篇
│   │   └── yuque.ts         # 语雀 API v2：创建/PUT 更新同一篇（增量）
│   ├── enrich/
│   │   ├── rules.ts         # 规则版加工（零依赖兜底）
│   │   └── llm.ts           # BYOK OpenAI 兼容调用
│   ├── batch.ts             # 批量规划：updatedAt 对比跳过未更新对话
│   └── util/zip.ts          # 零依赖 ZIP 写入器（批量打包，STORE + CRC32）
├── ext/                     # 浏览器 API 封装（storage / 消息协议）
└── entrypoints/
    ├── background.ts        # 消息中枢：加工/下载/Notion/语雀
    ├── content.ts           # 抓取入口 + 悬浮按钮
    └── content/batch.ts     # 批量导出覆盖层（同源 cookie 场景必须跑在 content script）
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
npm test          # 66 个单元测试（fixture 驱动：分支/多模态/thinking/artifact/表格/嵌套列表/去重/ZIP/语雀/批量规划）
npm run typecheck # tsc --noEmit
npm run dev       # WXT 开发模式（热重载）
npm run icons     # 重新生成图标（零依赖 PNG 编码器）
```

## Roadmap

- [x] 批量导出全部历史对话（ZIP / Notion / 语雀，自动跳过未更新）
- [x] 语雀渲染器（增量更新同一篇文档）
- [ ] 后台自动增量同步（对话更新 → 自动更新同一笔记）
- [ ] 飞书文档渲染器（官方导入流程需文件上传 + 轮询，待实测后实现）
- [ ] Gemini / Kimi 适配器
- [ ] 对话历史本地全文搜索

## License

MIT

## 文档

- [实测指南](docs/测试指南.md) — 真实环境全功能测试路径 + 问题反馈模板
- [用户手册](docs/用户手册.md) — 安装、配置、日常使用、FAQ
- [上架指南](docs/上架指南.md) — Chrome Web Store 发布流程与审核答辩材料
- [隐私政策](docs/隐私政策.md) — 零服务器、零遥测，数据只在你的浏览器与你自己的服务之间流动
