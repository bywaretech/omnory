import type { StructureNode } from '@omnory/transform';
import { memo, useState } from 'react';
import { useT } from '../../i18n';
const Node = memo(function Node({ node, depth }: { node: StructureNode; depth: number }) {
  const t = useT();
  const [visible, setVisible] = useState(100);
  const [open, setOpen] = useState(depth < 2);
  const label = <span className="tok-propertyName">{node.label}</span>;
  if (!node.children)
    return (
      <div className="json-row">
        {label}
        <span className="json-colon">: </span>
        <span className={`structure-value structure-${node.kind}`}>
          {node.kind === 'string' ? JSON.stringify(node.value) : node.value}
        </span>
      </div>
    );
  return (
    <details className="json-node" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-interactive>
        {label}
        <span className="json-colon">: </span>
        <span className="json-summary">
          {node.kind === 'array'
            ? `[${node.value}]`
            : node.kind === 'element'
              ? `<${node.label}>`
              : `{${node.value}}`}
        </span>
      </summary>
      {open && (
        <div className="json-children">
          {node.children.slice(0, visible).map((child, i) => (
            <Node key={i} node={child} depth={depth + 1} />
          ))}
          {node.children.length > visible && (
            <button
              className="structure-more"
              data-interactive
              onClick={() => setVisible((n) => n + 100)}
            >
              {t('structure.more', { count: Math.min(100, node.children.length - visible) })}
            </button>
          )}
        </div>
      )}
    </details>
  );
});
export function StructureTree({ root }: { root: StructureNode }) {
  return (
    <div className="json-tree structure-tree" data-scroll-inside>
      <Node node={root} depth={0} />
    </div>
  );
}
