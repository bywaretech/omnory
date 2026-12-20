// @vitest-environment jsdom
import { Editor, generateJSON } from '@tiptap/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { isRichEmpty, richToPlainText, type RichNode } from '@omnory/domain';
import { describe, expect, it } from 'vitest';
import { createExtensions } from './RichTextEditor';
import { boundedTableDoc } from './table-attrs';
import { RichTextView } from './rich-view';

describe('rich text tables', () => {
  it('preserves HTML cell structure and text across parsing, editing and static display', () => {
    const doc = generateJSON(
      '<p>Antes</p><table><tr><th>Nome</th><th>Total</th></tr><tr><td>Ana</td><td>42</td></tr></table><p>Depois</p>',
      createExtensions(''),
    ) as RichNode;
    const editor = new Editor({ extensions: createExtensions(''), content: doc });
    try {
      expect(richToPlainText(editor.getJSON() as RichNode)).toBe(
        'Antes\nNome\tTotal\nAna\t42\nDepois',
      );
      const html = renderToStaticMarkup(createElement(RichTextView, { doc }));
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;
      expect(wrapper.querySelectorAll('table tr')).toHaveLength(2);
      expect(wrapper.querySelector('th')?.textContent).toBe('Nome');
      expect(wrapper.querySelector('td')?.textContent).toBe('Ana');
      expect(editor.getJSON().content?.some((node) => node.type === 'table')).toBe(true);
    } finally {
      editor.destroy();
    }
  });

  it('bounds cell spans from pasted HTML and restored JSON before building a table map', () => {
    const doc = generateJSON(
      '<table><tr><td colspan="999999999" rowspan="999999999">Ana</td></tr></table>',
      createExtensions(''),
    ) as RichNode;
    const cell = doc.content?.[0]?.content?.[0]?.content?.[0];
    expect(cell?.attrs?.['colspan']).toBe(100);
    expect(cell?.attrs?.['rowspan']).toBe(100);
    expect(
      boundedTableDoc({ type: 'tableCell', attrs: { colspan: 1e12, rowspan: -4, colwidth: [1e9] } })
        .attrs,
    ).toMatchObject({ colspan: 100, rowspan: 1, colwidth: null });
  });

  it('keeps an empty table as intentional content', () => {
    const editor = new Editor({ extensions: createExtensions('') });
    try {
      editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
      expect(isRichEmpty(editor.getJSON() as RichNode)).toBe(false);
      expect(editor.getJSON().content?.[0]?.content).toHaveLength(2);
      editor.commands.undo();
      expect(isRichEmpty(editor.getJSON() as RichNode)).toBe(true);
    } finally {
      editor.destroy();
    }
  });
});
