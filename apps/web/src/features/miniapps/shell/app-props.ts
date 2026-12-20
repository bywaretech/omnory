import type { BlockId, MiniAppDocument, MiniAppMetadata } from '@omnory/domain';

export interface AppProps {
  id: BlockId;
  meta: MiniAppMetadata;
  doc: MiniAppDocument;
  disabled: boolean;
  save: (patch: Partial<MiniAppDocument>) => void;
  report: (message: string) => void;
  exportDocument: () => Promise<void>;
}
