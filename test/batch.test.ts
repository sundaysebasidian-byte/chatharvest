import { describe, expect, it } from 'vitest';
import { planBatch, recordKey } from '@/core/batch';
import type { ListedConversation } from '@/core/types';

const now = 1_755_800_000;

const listed: ListedConversation[] = [
  { id: 'a', title: '新对话', updatedAt: now + 500 },
  { id: 'b', title: '未变的对话', updatedAt: now - 100 },
  { id: 'c', title: '无时间戳的对话' },
];

describe('批量导出规划', () => {
  it('updatedAt 晚于上次导出 → 导出；早于 → 跳过', () => {
    const records = new Map([
      ['b', { exportedAt: now }], // b 在导出后没更新 → 跳过
      ['c', { exportedAt: now }], // c 没有 updatedAt → 无法判断 → 导出
    ]);
    const plan = planBatch(listed, records);
    expect(plan.toExport.map((c) => c.id)).toEqual(['a', 'c']);
    expect(plan.skipped.map((s) => s.conv.id)).toEqual(['b']);
  });

  it('无记录时全部导出', () => {
    const plan = planBatch(listed, new Map());
    expect(plan.toExport).toHaveLength(3);
    expect(plan.skipped).toHaveLength(0);
  });

  it('updatedAt 恰好等于导出时间 → 视为未变（跳过）', () => {
    const plan = planBatch(
      [{ id: 'x', title: 't', updatedAt: 1000 }],
      new Map([['x', { exportedAt: 1000 }]]),
    );
    expect(plan.skipped.map((s) => s.conv.id)).toEqual(['x']);
  });

  it('recordKey 与存储键格式一致', () => {
    expect(recordKey({ meta: { platform: 'chatgpt', id: 'abc' } })).toBe('chatgpt:abc');
    expect(recordKey({ meta: { platform: 'claude', id: 'x:y' } })).toBe('claude:x:y');
  });
});
