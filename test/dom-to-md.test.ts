// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { domToMarkdown } from '@/core/adapters/dom-to-md';

function el(html: string): HTMLElement {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div;
}

describe('DOM → Markdown（降级路线共用工具）', () => {
  it('代码块保留语言与内容', () => {
    const md = domToMarkdown(el('<pre><code class="language-ts">const a: number = 1;</code></pre>'));
    expect(md).toContain('```ts');
    expect(md).toContain('const a: number = 1;');
  });

  it('嵌套列表与有序列表', () => {
    const md = domToMarkdown(
      el('<ul><li>一<ul><li>一点一</li></ul></li><li>二</li></ul><ol><li>步骤A</li><li>步骤B</li></ol>'),
    );
    expect(md).toContain('- 一');
    expect(md).toContain('  - 一点一');
    expect(md).toContain('1. 步骤A');
    expect(md).toContain('2. 步骤B');
  });

  it('链接与图片', () => {
    const md = domToMarkdown(
      el('<p>看 <a href="https://example.com">这里</a></p><p><img src="https://x/y.png" alt="图"></p>'),
    );
    expect(md).toContain('[这里](https://example.com/)');
    expect(md).toContain('![图](https://x/y.png)');
  });

  it('表格转 GFM', () => {
    const md = domToMarkdown(
      el('<table><tr><th>名称</th><th>值</th></tr><tr><td>a</td><td>1</td></tr></table>'),
    );
    expect(md).toContain('| 名称 | 值 |');
    expect(md).toContain('| --- | --- |');
    expect(md).toContain('| a | 1 |');
  });

  it('标题层级与引用', () => {
    const md = domToMarkdown(el('<h2>标题二</h2><blockquote><p>引用内容</p></blockquote>'));
    expect(md).toContain('## 标题二');
    expect(md).toContain('> 引用内容');
  });
});
