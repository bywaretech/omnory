import { MiniAppSurface } from '../miniapps/MiniAppSurface';
import type { Block } from '@omnory/domain';
import { CodeBlock } from './CodeBlock';
import { FrameBlock } from './FrameBlock';
import { FileBlock, ImageBlock, InkBlock, UnknownBlock } from './MediaBlocks';
import { ChecklistBlock, LinkBlock, TableBlock } from './StructuredBlocks';
import { TextBlock } from './TextBlock';

export type Surface = 'canvas' | 'focus' | 'preview';

export interface BlockProps<K extends Block['content']['kind']> {
  block: Block & { content: Extract<Block['content'], { kind: K }> };
  editing: boolean;
  surface: Surface;
}

export function BlockContent({
  block,
  editing,
  surface,
}: {
  block: Block;
  editing: boolean;
  surface: Surface;
}) {
  const content = block.content;
  switch (content.kind) {
    case 'text':
      return <TextBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'code':
      if (content.miniApp) return <MiniAppSurface id={block.id} editing={editing} />;
      return <CodeBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'image':
      return <ImageBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'file':
      return <FileBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'link':
      return <LinkBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'checklist':
      return <ChecklistBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'table':
      return <TableBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'ink':
      return <InkBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'frame':
      return <FrameBlock block={{ ...block, content }} editing={editing} surface={surface} />;
    case 'unknown':
      return <UnknownBlock block={{ ...block, content }} editing={editing} surface={surface} />;
  }
}
