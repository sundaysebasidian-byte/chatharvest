import { describe, expect, it } from 'vitest';
import {
  markdownToBlocks,
  nestListBlocks,
  parseInline,
} from '@/core/renderers/notion';

describe('Markdown → Notion blocks', () => {
  it('frontmatter 被跳过，不产生块', () => {
    const blocks = markdownToBlocks('---\ntitle: x\ntags: [a]\n---\n\n正文');
    expect(blocks.some((b) => b.type === 'paragraph' && JSON.stringify(b).includes('title'))).toBe(false);
    expect(blocks.at(-1)!.type).toBe('paragraph');
  });

  it('标题/分割线/引用正确映射', () => {
    const blocks = markdownToBlocks('# 一级\n## 二级\n---\n> 引用一句');
    expect(blocks.map((b) => b.type)).toEqual(['heading_1', 'heading_2', 'divider', 'quote']);
  });

  it('代码块：语言归一化 + 全文进一个块', () => {
    const blocks = markdownToBlocks('```js\nconst a = 1;\nconst b = 2;\n```');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.type).toBe('code');
    expect((blocks[0] as any).code.language).toBe('javascript');
    expect((blocks[0] as any).code.rich_text[0].text.content).toContain('b = 2');
  });

  it('列表：任务/无序/有序识别，缩进转嵌套', () => {
    const blocks = nestListBlocks(
      markdownToBlocks('- a\n- b\n  - b1\n  - b2\n- c\n1. 第一\n2. 第二\n- [ ] 待办\n- [x] 完成'),
    );
    const types = blocks.map((b) => b.type);
    expect(types).toContain('bulleted_list_item');
    expect(types).toContain('numbered_list_item');
    expect(types).toContain('to_do');
    // b 的子项挂到 children
    const b = blocks.find(
      (x) => x.type === 'bulleted_list_item' && JSON.stringify(x).includes('"content":"b"'),
    ) as any;
    expect(b.bulleted_list_item.children).toHaveLength(2);
    const done = blocks.find((x) => x.type === 'to_do' && JSON.stringify(x).includes('完成')) as any;
    expect(done.to_do.checked).toBe(true);
  });

  it('表格：主块 + 行挂 __tableRows', () => {
    const blocks = markdownToBlocks('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
    const table = blocks.find((b) => b.type === 'table') as any;
    expect(table).toBeTruthy();
    expect(table.table.table_width).toBe(2);
    expect((table.__tableRows as unknown[]).length).toBe(3);
  });

  it('callout 头部被识别为引用（剥掉 [!type] 标记）', () => {
    const blocks = markdownToBlocks('> [!summary] 摘要\n> 内容行');
    const quotes = blocks.filter((b) => b.type === 'quote');
    expect(quotes).toHaveLength(2);
    expect(JSON.stringify(quotes[0])).toContain('摘要');
    expect(JSON.stringify(quotes[0])).not.toContain('[!summary]');
  });

  it('长对话细节：details 标签被剔除', () => {
    const blocks = markdownToBlocks('<details><summary>🧠</summary>\n\n思考内容\n\n</details>');
    const text = JSON.stringify(blocks);
    expect(text).toContain('思考内容');
    expect(text).not.toContain('<details>');
  });
});

describe('parseInline', () => {
  it('粗体/斜体/行内代码/链接分别加注解', () => {
    const rt = parseInline('普通 **粗** *斜* `码` [链](https://a.b) 尾');
    const plain = rt.find((r) => r.text.content === '普通 ');
    expect(plain?.annotations).toBeUndefined();
    expect(rt.find((r) => r.text.content === '粗')?.annotations?.bold).toBe(true);
    expect(rt.find((r) => r.text.content === '斜')?.annotations?.italic).toBe(true);
    expect(rt.find((r) => r.text.content === '码')?.annotations?.code).toBe(true);
    const link = rt.find((r) => r.text.content === '链');
    expect(link?.text.link?.url).toBe('https://a.b');
  });

  it('纯文本单段返回', () => {
    const rt = parseInline('就是一句话');
    expect(rt).toHaveLength(1);
  });
});
