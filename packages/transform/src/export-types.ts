import type { AssetMeta, Block, Connector, Placement } from '@omnory/domain';

export type ExportFormat = 'txt' | 'md' | 'json' | 'csv' | 'pdf' | 'docx' | 'png' | 'svg' | 'zip';
export type ExportOrder = 'visual' | 'selection' | 'manual';

export interface ExportAsset {
  meta: AssetMeta;
  load: () => Promise<Uint8Array>;
  loadRaster?: () => Promise<{
    bytes: Uint8Array;
    mime: 'image/png' | 'image/jpeg';
    width: number;
    height: number;
  } | null>;
}

export interface ExportItem {
  block: Block;
  placement: Placement | null;
  asset: ExportAsset | null;
  selectionText?: string;
}

export interface ExportContext {
  items: readonly ExportItem[];
  connectors: readonly Connector[];
  separator: string;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

export type ExportWarning =
  | { code: 'imageOmitted'; name: string }
  | { code: 'imageRasterized' }
  | { code: 'referencesOmitted' }
  | { code: 'unsupportedCharacters'; count: number }
  | { code: 'attachmentsAsReferences'; count: number }
  | { code: 'nonTextSkipped'; count: number }
  | { code: 'noTables' }
  | { code: 'formulaGuard' }
  | { code: 'visualRaster' }
  | { code: 'tableStructureSimplified' };

export interface ExportResult {
  data: Uint8Array;
  mime: string;
  extension: string;
  warnings: ExportWarning[];
}
