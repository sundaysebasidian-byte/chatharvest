/**
 * DOM → Markdown 转换（各平台 DOM 降级路线共用）。
 * 不追求完美还原文档结构，目标是保住正文、代码块、链接、列表和表格。
 */

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DETAILS', 'DIV', 'DL', 'DT', 'DD',
  'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'HEADER', 'HR', 'MAIN',
  'NAV', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE',
]);

function isBlock(el: Element): boolean {
  const tag = el.tagName;
  return BLOCK_TAGS.has(tag) || /^H[1-6]$/.test(tag) || tag === 'UL' || tag === 'OL' ||
    tag === 'LI' || tag === 'TABLE' || tag === 'TR' || tag === 'TD' || tag === 'TH';
}

function langOf(pre: Element): string {
  const code = pre.querySelector('code');
  if (!code) return '';
  for (const cls of code.classList) {
    if (cls.startsWith('language-')) return cls.slice('language-'.length);
  }
  return '';
}

function renderList(el: HTMLUListElement | HTMLOListElement, depth: number): string {
  const ordered = el.tagName === 'OL';
  const lines: string[] = [];
  const items = Array.from(el.children).filter((c) => c.tagName === 'LI');
  items.forEach((li, i) => {
    // 先渲染 li 内容，再把嵌套列表提出来单独缩进
    const nested: string[] = [];
    const inlineParts: string[] = [];
    for (const child of Array.from(li.childNodes)) {
      if (child instanceof Element && (child.tagName === 'UL' || child.tagName === 'OL')) {
        nested.push(renderList(child as HTMLUListElement, depth + 1));
      } else {
        inlineParts.push(renderNode(child, depth));
      }
    }
    const marker = ordered ? `${i + 1}.` : '-';
    const text = inlineParts.join('').replace(/\s+/g, ' ').trim();
    lines.push(`${'  '.repeat(depth)}${marker} ${text}`);
    lines.push(...nested);
  });
  return lines.join('\n');
}

function renderTable(table: HTMLTableElement): string {
  const rows = Array.from(table.querySelectorAll('tr'));
  if (rows.length === 0) return table.textContent?.trim() ?? '';
  const matrix = rows.map((tr) =>
    Array.from(tr.querySelectorAll('th,td')).map(
      (cell) => (cell.textContent ?? '').replace(/\|/g, '\\|').trim(),
    ),
  );
  const width = Math.max(...matrix.map((r) => r.length));
  const norm = matrix.map((r) => {
    const copy = [...r];
    while (copy.length < width) copy.push('');
    return copy;
  });
  const sep = '|' + ' --- |'.repeat(width);
  return [
    '| ' + norm[0].join(' | ') + ' |',
    sep,
    ...norm.slice(1).map((r) => '| ' + r.join(' | ') + ' |'),
  ].join('\n');
}

function renderNode(node: Node, depth: number): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\s+/g, ' ');
  }
  if (!(node instanceof Element)) return '';
  const el = node;
  switch (el.tagName) {
    case 'PRE': {
      const lang = langOf(el);
      const code = (el.querySelector('code')?.textContent ?? el.textContent ?? '').replace(/\n$/, '');
      return `\n\`\`\`${lang}\n${code}\n\`\`\`\n`;
    }
    case 'CODE':
      return el.closest('pre') ? el.textContent ?? '' : `\`${el.textContent ?? ''}\``;
    case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': {
      const level = Number(el.tagName[1]);
      return `\n${'#'.repeat(level)} ${renderChildren(el, depth).trim()}\n`;
    }
    case 'UL': case 'OL':
      return `\n${renderList(el as HTMLUListElement, depth)}\n`;
    case 'LI':
      return renderChildren(el, depth);
    case 'BLOCKQUOTE': {
      const inner = renderChildren(el, depth).trim();
      return `\n${inner.split('\n').map((l) => `> ${l}`).join('\n')}\n`;
    }
    case 'TABLE':
      return `\n${renderTable(el as HTMLTableElement)}\n`;
    case 'IMG': {
      const img = el as HTMLImageElement;
      return `![${img.alt || 'image'}](${img.src})`;
    }
    case 'A': {
      const a = el as HTMLAnchorElement;
      const text = renderChildren(el, depth).trim() || a.href;
      return a.href ? `[${text}](${a.href})` : text;
    }
    case 'BR':
      return '\n';
    case 'HR':
      return '\n---\n';
    case 'INPUT': {
      const input = el as HTMLInputElement;
      return input.type === 'checkbox' ? (input.checked ? '[x] ' : '[ ] ') : '';
    }
    default:
      if (isBlock(el)) {
        const inner = renderChildren(el, depth);
        return inner.trim() ? `\n${inner}\n` : '';
      }
      return renderChildren(el, depth);
  }
}

function renderChildren(el: Element, depth: number): string {
  return Array.from(el.childNodes).map((n) => renderNode(n, depth)).join('');
}

export function domToMarkdown(root: Element): string {
  const raw = renderChildren(root, 0);
  return raw
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}
