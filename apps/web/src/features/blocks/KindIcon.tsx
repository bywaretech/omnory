import type { BlockKind } from '@omnory/domain';
import {
  CheckSquare,
  Code2,
  File,
  HelpCircle,
  Frame,
  Image,
  Link2,
  PenLine,
  Table2,
  Type,
} from 'lucide-react';

const ICONS = {
  text: Type,
  code: Code2,
  image: Image,
  file: File,
  link: Link2,
  checklist: CheckSquare,
  table: Table2,
  ink: PenLine,
  frame: Frame,
  unknown: HelpCircle,
} as const;

export function KindIcon({ kind, size = 15 }: { kind: BlockKind | string; size?: number }) {
  const Icon = ICONS[kind as BlockKind] ?? HelpCircle;
  return <Icon size={size} aria-hidden="true" strokeWidth={1.75} />;
}
