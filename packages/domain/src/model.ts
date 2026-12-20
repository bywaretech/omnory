import type { BlockContent } from './content';
import type { AssetId, BlockId, ConnectorId, GroupId, RevisionId } from './ids';

export const SCHEMA_VERSION = 1;
export const CANVAS_VIEW = 'canvas';

export type ColorTag = 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'violet';
export const COLOR_TAGS: readonly ColorTag[] = ['gray', 'blue', 'green', 'amber', 'red', 'violet'];

export interface Block {
  id: BlockId;
  content: BlockContent;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  locked: boolean;
  color: ColorTag | null;
  references?: BlockId[];
  pinned?: boolean;
  dueAt?: number | null;
  remind?: boolean;
}

export interface Placement {
  id: BlockId;
  view: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  group: GroupId | null;
  autoHeight: boolean;
  minH: number | null;
  collapsed: boolean;
}

export type ConnectorEnd = 'none' | 'arrow';

export interface Connector {
  id: ConnectorId;
  from: BlockId;
  to: BlockId;
  label: string;
  end: ConnectorEnd;
  createdAt: number;
}

export interface AssetMeta {
  id: AssetId;
  sha256: string;
  size: number;
  mime: string;
  name: string;
  createdAt: number;
}

export interface Revision {
  id: RevisionId;
  blockId: BlockId;
  content: BlockContent;
  createdAt: number;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface PositionBookmark {
  id: string;
  name: string;
  camera: CameraState;
}

export interface DocumentSnapshot {
  blocks: Block[];
  placements: Placement[];
  connectors: Connector[];
}

export type EntityKind = 'block' | 'placement' | 'connector';

export interface EntityMap {
  block: Block;
  placement: Placement;
  connector: Connector;
}
