import { type Block, contentTitle } from '@omnory/domain';
import { useT } from '../../i18n';
import { ChevronDown } from 'lucide-react';
import { KindIcon } from './KindIcon';
import { ImageBlock, InkBlock } from './MediaBlocks';

export function CollapsedContent({ block, onExpand }: { block: Block; onExpand: () => void }) {
  const t = useT();
  return (
    <div className="block-collapsed">
      <KindIcon kind={block.content.kind} size={14} />
      <span>{contentTitle(block.content) || t(`kinds.${block.content.kind}`)}</span>
      <button
        type="button"
        className="ui-icon-btn"
        data-size="sm"
        data-interactive
        aria-label={t('menu.expand')}
        onClick={onExpand}
      >
        <ChevronDown size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function CompactContent({ block }: { block: Block }) {
  const t = useT();
  const content = block.content;
  if (content.kind === 'image')
    return <ImageBlock block={{ ...block, content }} editing={false} surface="preview" />;
  if (content.kind === 'ink')
    return <InkBlock block={{ ...block, content }} editing={false} surface="preview" />;
  return (
    <div className="block-compact">
      <KindIcon kind={content.kind} size={22} />
      <span>{contentTitle(content) || t(`kinds.${content.kind}`)}</span>
    </div>
  );
}
