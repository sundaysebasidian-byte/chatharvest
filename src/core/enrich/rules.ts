import type { CodeInventoryItem, Enrichment, UnifiedConversation } from '../types';

/**
 * 规则版知识加工（无 API key 时的兜底）：
 * 摘要 = 首个用户问题的截断 + 对话统计；标签 = 领域词表匹配 + 高频词；
 * 行动项 = 从 AI 回复中识别建议/步骤句式；代码清单 = 扫描代码块首条命令。
 */

const DOMAIN_TAGS: Array<{ tag: string; words: string[] }> = [
  { tag: '编程开发', words: ['代码', '函数', 'bug', '报错', '报异常', 'debug', 'api', '编程', '开发', '编译', '部署', 'refactor', '重构', '类型', '接口'] },
  { tag: '前端', words: ['css', 'html', 'react', 'vue', 'dom', '样式', '组件', '页面', '前端'] },
  { tag: '后端', words: ['数据库', 'sql', 'server', '后端', '缓存', 'redis', 'nginx', '微服务', 'kafka'] },
  { tag: 'AI-机器学习', words: ['模型', '训练', 'llm', 'prompt', 'embedding', '微调', 'fine-tune', '神经网络', 'rnn', 'transformer', '机器学习'] },
  { tag: 'DevOps', words: ['docker', 'k8s', 'kubernetes', 'ci/cd', 'jenkins', 'git', 'linux', '运维', 'shell'] },
  { tag: '写作创作', words: ['写一', '文章', '文案', '改写', '润色', '标题', '翻译', 'essay', '写作', 'draft'] },
  { tag: '学习笔记', words: ['解释', '什么是', '为什么', '原理', '区别', '总结', '教程', '入门', '理解'] },
  { tag: '数据分析', words: ['数据', '统计', '分析', 'excel', 'csv', '图表', '可视化', 'pandas'] },
  { tag: '职业发展', words: ['面试', '简历', 'offer', '职业', '晋升', '跳槽'] },
  { tag: '生活咨询', words: ['推荐', '建议我', '计划', '旅游', '菜谱', '健康', '行程'] },
];

const ACTION_PATTERNS = [
  /^(?:next|then)\s+(?:step|you|we)/i,
  /^you\s+(?:should|need to|can|may want to|might want to)/i,
  /^(?:todo|to-do|action item)s?:?\s*/i,
  /^step\s+\d+/i,
  /^建议/,
  /^接下来[你我们需要做]*/,
  /^你需要?/,
  /^下一步/,
  /^下一步是?/,
  /^记得/,
  /^注意事项?[:：]/,
  /^别忘了/,
];

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'for', 'to', 'of', 'in', 'on',
  'at', 'by', 'with', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'this', 'that', 'these',
  'those', 'i', 'you', 'we', 'they', 'he', 'she', 'my', 'your', 'our', 'their', 'can', 'will',
  'would', 'should', 'could', 'do', 'does', 'did', 'have', 'has', 'had', 'not', 'no', 'yes',
  'how', 'what', 'why', 'when', 'where', 'which', 'who', 'as', 'so', 'than', 'too', 'very',
  '的', '了', '和', '是', '就', '都', '而', '及', '与', '着', '或', '一个', '没有', '我们', '你们',
  '他们', '这个', '那个', '这些', '那些', '可以', '什么', '怎么', '因为', '所以', '但是', '如果',
  '还有', '以及', '不是', '就是', '自己', '一下', '一些',
]);

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？!?\.])\s*|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function makeSummary(conv: UnifiedConversation, codeBlocks: number): string {
  const firstUser = conv.messages.find((m) => m.role === 'user');
  const rounds = conv.messages.filter((m) => m.role === 'user').length;
  let topic = '';
  if (firstUser) {
    const sentences = splitSentences(firstUser.text.replace(/[#>*`]/g, ''));
    topic = sentences.slice(0, 2).join(' ');
    if (topic.length > 120) topic = topic.slice(0, 120) + '…';
  }
  const stats = `（${rounds} 轮对话${codeBlocks > 0 ? `，${codeBlocks} 个代码块` : ''}）`;
  return topic ? `${topic}${stats}` : `关于「${conv.meta.title}」的对话${stats}`;
}

function collectTags(conv: UnifiedConversation): string[] {
  const all = conv.messages.map((m) => m.text).join('\n').toLowerCase();
  const tags: string[] = [];
  for (const { tag, words } of DOMAIN_TAGS) {
    if (words.some((w) => all.includes(w))) tags.push(tag);
  }
  // 高频英文词补充为标签（最多 2 个）
  const freq = new Map<string, number>();
  for (const token of all.match(/[a-z][a-z0-9-]{3,}/g) ?? []) {
    if (STOPWORDS.has(token)) continue;
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  const top = [...freq.entries()]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([w]) => w);
  return [...new Set([...tags, ...top])].slice(0, 6);
}

function collectActionItems(conv: UnifiedConversation): string[] {
  const items: string[] = [];
  for (const msg of conv.messages) {
    if (msg.role !== 'assistant') continue;
    for (const rawLine of msg.text.split('\n')) {
      const line = rawLine.replace(/^>\s?/, '').replace(/^[-*\d.\s]+/, '').trim();
      if (!line || line.length < 6 || line.length > 120) continue;
      if (ACTION_PATTERNS.some((p) => p.test(line))) {
        items.push(line.replace(/[*`]/g, ''));
      }
      if (items.length >= 8) return items;
    }
  }
  return items;
}

/** 从代码块提取"代表性命令"：跳过注释/import/赋值，取第一条可执行行 */
function commandOf(code: string): string | null {
  for (const line of code.split('\n')) {
    const l = line.trim();
    if (!l || l.startsWith('#') || l.startsWith('//') || l.startsWith('/*')) continue;
    if (/^(import|from|package|using|var|let|const|type|interface|class)\b/.test(l)) continue;
    return l.length > 60 ? l.slice(0, 60) + '…' : l;
  }
  return null;
}

function collectCodeInventory(conv: UnifiedConversation): CodeInventoryItem[] {
  const items: CodeInventoryItem[] = [];
  for (const msg of conv.messages) {
    if (msg.role !== 'assistant') continue;
    const fenceRe = /```(\w*)\n([\s\S]*?)```/g;
    for (const m of msg.text.matchAll(fenceRe)) {
      const lang = (m[1] || 'text').toLowerCase();
      const cmd = commandOf(m[2] ?? '');
      if (cmd) items.push({ language: lang, command: cmd });
      if (items.length >= 10) return items;
    }
  }
  return items;
}

export function ruleEnrich(conv: UnifiedConversation): Enrichment {
  const codeInventory = collectCodeInventory(conv);
  return {
    summary: makeSummary(conv, codeInventory.length),
    tags: collectTags(conv),
    actionItems: collectActionItems(conv),
    codeInventory,
    generatedBy: 'rules',
    generatedAt: Math.floor(Date.now() / 1000),
  };
}
