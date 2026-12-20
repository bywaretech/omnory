import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';

export interface CollabBinding {
  key: string;
  doc: Y.Doc;
  awareness: Awareness;
  user: { name: string; color: string };
  external: (origin: unknown) => boolean;
  flush?: () => void;
}

export const RICH_FIELD = 'content';
export const CODE_FIELD = 'source';
