import { describe, expect, it } from 'vitest';
import { ruleEnrich } from '@/core/enrich/rules';
import type { UnifiedConversation } from '@/core/types';

const conv: UnifiedConversation = {
  meta: { id: 'x', platform: 'claude', title: '部署问题', url: 'https://claude.ai/chat/x', messageCount: 3 },
  messages: [
    { id: '1', role: 'user', text: '我的 Docker 容器启动报错，nginx 502。数据库用的 redis。docker compose up 之后不行。', attachments: [] },
    {
      id: '2',
      role: 'assistant',
      text: [
        '先看日志：',
        '',
        '```bash',
        'docker compose logs -f nginx',
        '```',
        '',
        'Next step: 检查 upstream 配置是否指向了错误的端口。',
        '建议先在本地复现问题。',
        '- 检查防火墙规则',
        '记得重启容器使配置生效。',
      ].join('\n'),
      attachments: [],
    },
    { id: '3', role: 'user', text: '好的', attachments: [] },
  ],
};

describe('规则版知识加工', () => {
  const e = ruleEnrich(conv);

  it('摘要来自首个用户问题并含统计', () => {
    expect(e.summary).toContain('Docker 容器');
    expect(e.summary).toContain('轮对话');
    expect(e.generatedBy).toBe('rules');
  });

  it('标签：领域词表命中 + 高频英文词', () => {
    expect(e.tags).toContain('DevOps');
    expect(e.tags.some((t) => /docker|nginx|redis/.test(t))).toBe(true);
  });

  it('行动项：中英文建议句式都被捕获', () => {
    expect(e.actionItems.some((a) => a.includes('upstream'))).toBe(true);
    expect(e.actionItems.some((a) => a.includes('本地复现'))).toBe(true);
    expect(e.actionItems.some((a) => a.includes('重启容器'))).toBe(true);
  });

  it('代码清单：取代码块首条可执行命令', () => {
    expect(e.codeInventory).toHaveLength(1);
    expect(e.codeInventory[0]!.language).toBe('bash');
    expect(e.codeInventory[0]!.command).toBe('docker compose logs -f nginx');
  });

  it('无代码块的对话 codeInventory 为空', () => {
    const plain: UnifiedConversation = {
      ...conv,
      messages: [conv.messages[0]!, { id: '9', role: 'assistant', text: '你好', attachments: [] }],
    };
    expect(ruleEnrich(plain).codeInventory).toHaveLength(0);
  });
});
