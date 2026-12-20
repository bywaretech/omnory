import { orderedTableRows, type TableSort } from './table';
import type { MiniAppMetadata } from './miniapps';
import type { AssetId } from './ids';
import { type RichNode, richTitle, richToPlainText } from './rich-text';

export interface TextContent {
  kind: 'text';
  presentation?: 'writer';
  doc: RichNode;
}

export interface CodeContent {
  miniApp?: MiniAppMetadata;
  kind: 'code';
  language: string;
  source: string;
  lineNumbers: boolean;
  filename: string | null;
}

export type ImageAnnotationKind = 'highlight' | 'arrow' | 'text' | 'blur' | 'shape' | 'ocr';

export interface ImageAnnotation {
  id: string;
  kind: ImageAnnotationKind;
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  shape?: 'rect' | 'ellipse';
  curved?: boolean;
  text?: string;
  ocrText?: string;
  label?: string;
  color: string;
  opacity: number;
  thickness: number;
  fill?: boolean;
  rounded?: boolean;
  shadow?: boolean;
  visible: boolean;
}

export interface ImageContent {
  kind: 'image';
  assetId: AssetId;
  name: string;
  mime: string;
  alt: string;
  width: number;
  height: number;
  ocr: string | null;
  crop: CropRect | null;
  annotations?: ImageAnnotation[];
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FileContent {
  kind: 'file';
  assetId: AssetId;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  text: string | null;
  preview: AssetId | null;
  pdf?: { pages: number; indexedPages: number; ocrPages: number[] };
}

export interface LinkContent {
  kind: 'link';
  presentation?: 'link' | 'video';
  url: string;
  title: string;
  note: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ChecklistContent {
  kind: 'checklist';
  title: string;
  items: ChecklistItem[];
}

export interface TableContent {
  kind: 'table';
  sort?: TableSort | null;
  header: boolean;
  rows: string[][];
}

export interface InkStroke {
  points: number[];
  width: number;
  color: InkColor;
}

export type InkColor = 'ink' | 'accent' | 'red' | 'green' | 'amber';

export interface InkText {
  id: string;
  x: number;
  y: number;
  text: string;
  size: number;
  color: InkColor;
}

export type InkBackground = 'plain' | 'dots' | 'grid' | 'lines';

export interface InkContent {
  kind: 'ink';
  strokes: InkStroke[];
  texts?: InkText[];
  background?: InkBackground;
}

export interface FrameContent {
  kind: 'frame';
  title: string;
  auto?: boolean;
}

export interface UnknownContent {
  kind: 'unknown';
  originalKind: string;
  raw: string;
}

export type BlockContent =
  | TextContent
  | CodeContent
  | ImageContent
  | FileContent
  | LinkContent
  | ChecklistContent
  | TableContent
  | InkContent
  | FrameContent
  | UnknownContent;

export type BlockKind = BlockContent['kind'];

export const BLOCK_KINDS: readonly BlockKind[] = [
  'text',
  'code',
  'image',
  'file',
  'link',
  'checklist',
  'table',
  'ink',
  'frame',
  'unknown',
];

export function contentToPlainText(content: BlockContent): string {
  switch (content.kind) {
    case 'text':
      return richToPlainText(content.doc);
    case 'code':
      return content.source;
    case 'image':
      return content.alt;
    case 'file':
      return content.text
        ? `${content.name}\n${content.text.replace(/\f/g, '\n\n')}`
        : content.name;
    case 'link':
      return [content.title, content.url, content.note].filter(Boolean).join('\n');
    case 'checklist':
      return [
        content.title,
        ...content.items.map((item) => `${item.done ? '[x]' : '[ ]'} ${item.text}`),
      ]
        .filter((line) => line.length > 0)
        .join('\n');
    case 'table':
      return orderedTableRows(content)
        .map(({ cells }) => cells.join('\t'))
        .join('\n');
    case 'ink':
      return (content.texts ?? []).map((t) => t.text).join('\n');
    case 'frame':
      return content.title;
    case 'unknown':
      return content.raw;
  }
}

export function contentTitle(content: BlockContent): string {
  switch (content.kind) {
    case 'text':
      return richTitle(content.doc);
    case 'code':
      return content.filename ?? firstLine(content.source);
    case 'image':
      return content.alt || content.name;
    case 'file':
      return content.name;
    case 'link':
      return content.title || hostOf(content.url);
    case 'checklist':
      return content.title || content.items[0]?.text || '';
    case 'table':
      return (content.rows[0] ?? []).join(' · ');
    case 'ink':
      return '';
    case 'frame':
      return content.title;
    case 'unknown':
      return content.originalKind;
  }
}

function firstLine(text: string): string {
  return (text.split('\n').find((line) => line.trim().length > 0) ?? '').trim().slice(0, 120);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function isContentEmpty(content: BlockContent): boolean {
  switch (content.kind) {
    case 'text':
      return richToPlainText(content.doc).trim().length === 0;
    case 'code':
      return content.source.trim().length === 0;
    case 'checklist':
      return content.title.trim() === '' && content.items.every((item) => item.text.trim() === '');
    case 'table':
      return content.rows.every((row) => row.every((cell) => cell.trim() === ''));
    case 'ink':
      return content.strokes.length === 0 && (content.texts ?? []).length === 0;
    default:
      return false;
  }
}

export function assetIdOf(content: BlockContent): AssetId | null {
  return content.kind === 'image' || content.kind === 'file' ? content.assetId : null;
}

export function assetIdsOf(content: BlockContent): AssetId[] {
  if (content.kind === 'image') return [content.assetId];
  if (content.kind === 'file')
    return content.preview ? [content.assetId, content.preview] : [content.assetId];
  return [];
}
