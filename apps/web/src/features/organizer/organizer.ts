import {
  type Block,
  type BlockId,
  type ColorTag,
  contentTitle,
  type Placement,
  richToPlainText,
} from '@omnory/domain';
import type { Point } from '@omnory/workspace';
import { isDocxFile } from '../docx/docx-mime';
import { extractHashtags } from '../images/annotations';

export type OrganizerCategory =
  | 'text'
  | 'checklist'
  | 'image'
  | 'pdf'
  | 'docx'
  | 'file'
  | 'link'
  | 'code'
  | 'table'
  | 'ink'
  | 'miniapp';

export const ALL_ORGANIZER_CATEGORIES: readonly OrganizerCategory[] = [
  'text',
  'checklist',
  'image',
  'pdf',
  'docx',
  'file',
  'link',
  'code',
  'table',
  'ink',
  'miniapp',
];

export type OrganizerSort = 'recent' | 'oldest' | 'title' | 'size';

export interface OrganizerZone {
  id: string;
  name: string;
  row: number;
  kinds: OrganizerCategory[];
  tagFilter?: string;
  colorFilter?: ColorTag | null;
  /** 0 = auto columns based on item count; 1..4 = fixed columns */
  columns: number;
}

export interface OrganizerPlan {
  id: string;
  name: string;
  sort: OrganizerSort;
  cardGap: number;
  zoneGap: number;
  zones: OrganizerZone[];
}

interface OrganizerResult {
  assignments: Map<string, BlockId[]>;
  overflow: BlockId[];
  positions: Map<BlockId, Point>;
  zoneRects: { id: string; name: string; x: number; y: number; w: number; h: number }[];
}

const STORAGE_KEY = 'omnory.organizer.plans.v1';

export function classifyBlock(block: Block): OrganizerCategory {
  const c = block.content;
  switch (c.kind) {
    case 'text':
      return 'text';
    case 'checklist':
      return 'checklist';
    case 'image':
      return 'image';
    case 'link':
      return 'link';
    case 'table':
      return 'table';
    case 'ink':
      return 'ink';
    case 'code':
      return c.miniApp ? 'miniapp' : 'code';
    case 'file':
      if (c.mime === 'application/pdf') return 'pdf';
      if (isDocxFile(c.mime, c.name)) return 'docx';
      return 'file';
    case 'frame':
    case 'unknown':
      return 'file';
  }
}

function blockSearchableText(block: Block): string {
  const c = block.content;
  if (c.kind === 'text') return richToPlainText(c.doc);
  if (c.kind === 'checklist') return `${c.title}\n${c.items.map((i) => i.text).join('\n')}`;
  if (c.kind === 'link') return `${c.title}\n${c.note}\n${c.url}`;
  if (c.kind === 'file') return `${c.name}\n${c.text ?? ''}`;
  if (c.kind === 'image') return `${c.name}\n${c.alt}\n${c.ocr ?? ''}`;
  if (c.kind === 'code') return `${c.miniApp?.title ?? c.filename ?? ''}\n${c.source}`;
  return contentTitle(c);
}

function blockMatchesZone(block: Block, zone: OrganizerZone): boolean {
  if (zone.colorFilter && block.color !== zone.colorFilter) return false;
  const tag = zone.tagFilter?.trim().replace(/^#/, '').toLowerCase() ?? '';
  if (tag) {
    const tags = extractHashtags(blockSearchableText(block));
    if (!tags.some((t) => t.toLowerCase() === tag)) return false;
  }
  if (zone.kinds.length === 0) return Boolean(tag || zone.colorFilter);
  return zone.kinds.includes(classifyBlock(block));
}

function sortBlockIds(
  ids: BlockId[],
  blocks: ReadonlyMap<BlockId, Block>,
  placements: ReadonlyMap<BlockId, Placement>,
  sort: OrganizerSort,
): BlockId[] {
  return [...ids].sort((a, b) => {
    const ba = blocks.get(a);
    const bb = blocks.get(b);
    if (!ba || !bb) return 0;
    if (sort === 'recent') return bb.updatedAt - ba.updatedAt;
    if (sort === 'oldest') return ba.createdAt - bb.createdAt;
    if (sort === 'title') {
      return contentTitle(ba.content).localeCompare(contentTitle(bb.content));
    }
    const pa = placements.get(a);
    const pb = placements.get(b);
    const areaA = pa ? pa.w * pa.h : 0;
    const areaB = pb ? pb.w * pb.h : 0;
    return areaB - areaA;
  });
}

function packZoneMasonry(
  ids: readonly BlockId[],
  placements: ReadonlyMap<BlockId, Placement>,
  columnsSpec: number,
  gap: number,
): { offsets: Map<BlockId, Point>; w: number; h: number } {
  const offsets = new Map<BlockId, Point>();
  if (ids.length === 0) return { offsets, w: 0, h: 0 };
  const cols =
    columnsSpec > 0
      ? Math.min(columnsSpec, ids.length)
      : Math.min(3, Math.max(1, Math.ceil(Math.sqrt(ids.length))));
  const colWidth = Math.max(260, ...ids.map((id) => placements.get(id)?.w ?? 260));
  const colY = new Array<number>(cols).fill(0);
  const colMaxW = new Array<number>(cols).fill(0);

  for (const id of ids) {
    const pl = placements.get(id);
    const w = pl?.w ?? 280;
    const h = pl?.h ?? 120;
    let bestCol = 0;
    for (let c = 1; c < cols; c++) {
      if (colY[c]! < colY[bestCol]!) bestCol = c;
    }
    const x = bestCol * (colWidth + gap);
    const y = colY[bestCol]!;
    offsets.set(id, { x, y });
    colY[bestCol] = y + h + gap;
    colMaxW[bestCol] = Math.max(colMaxW[bestCol]!, w);
  }

  let totalW = 0;
  for (let c = 0; c < cols; c++) {
    if (colMaxW[c]! > 0) totalW = Math.max(totalW, c * (colWidth + gap) + colMaxW[c]!);
  }
  const totalH = Math.max(0, ...colY.map((y) => Math.max(0, y - gap)));
  return { offsets, w: totalW, h: totalH };
}

/**
 * Compute non-overlapping 2D canvas positions according to a dynamic user-defined zone layout.
 */
export function computeOrganizerLayout(
  blocks: ReadonlyMap<BlockId, Block>,
  placements: ReadonlyMap<BlockId, Placement>,
  plan: OrganizerPlan,
  options: { targetIds?: readonly BlockId[]; origin?: Point; includeLocked?: boolean } = {},
): OrganizerResult {
  const assignments = new Map<string, BlockId[]>();
  for (const z of plan.zones) assignments.set(z.id, []);
  const overflow: BlockId[] = [];

  const candidates = (options.targetIds ?? [...blocks.keys()]).filter((id) => {
    const b = blocks.get(id);
    const pl = placements.get(id);
    if (!b || !pl || b.deletedAt !== null || b.content.kind === 'frame') return false;
    if (!options.includeLocked && b.locked) return false;
    return true;
  });

  // Prioritize more specific zones (with tag or color filter) before broad kind-only zones
  const orderedForMatching = [...plan.zones].sort((a, b) => {
    const scoreA = (a.tagFilter?.trim() ? 2 : 0) + (a.colorFilter ? 2 : 0);
    const scoreB = (b.tagFilter?.trim() ? 2 : 0) + (b.colorFilter ? 2 : 0);
    return scoreB - scoreA;
  });

  for (const id of candidates) {
    const block = blocks.get(id)!;
    const matched = orderedForMatching.find((z) => blockMatchesZone(block, z));
    if (matched) assignments.get(matched.id)!.push(id);
    else overflow.push(id);
  }

  for (const [zid, list] of assignments) {
    assignments.set(zid, sortBlockIds(list, blocks, placements, plan.sort));
  }
  const sortedOverflow = sortBlockIds(overflow, blocks, placements, plan.sort);

  // Group non-empty zones by row index
  const rowMap = new Map<number, OrganizerZone[]>();
  for (const z of plan.zones) {
    const list = assignments.get(z.id) ?? [];
    if (list.length === 0) continue;
    const arr = rowMap.get(z.row) ?? [];
    arr.push(z);
    rowMap.set(z.row, arr);
  }
  const rowKeys = [...rowMap.keys()].sort((a, b) => a - b);

  const origin = options.origin ?? { x: 80, y: 80 };
  const positions = new Map<BlockId, Point>();
  const zoneRects: OrganizerResult['zoneRects'] = [];
  let cursorY = origin.y;

  for (const rowKey of rowKeys) {
    const rowZones = rowMap.get(rowKey)!;
    let cursorX = origin.x;
    let rowHeight = 0;

    for (const zone of rowZones) {
      const ids = assignments.get(zone.id) ?? [];
      const packed = packZoneMasonry(ids, placements, zone.columns, plan.cardGap);
      for (const [id, offset] of packed.offsets) {
        positions.set(id, {
          x: Math.round(cursorX + offset.x),
          y: Math.round(cursorY + offset.y),
        });
      }
      zoneRects.push({
        id: zone.id,
        name: zone.name,
        x: cursorX,
        y: cursorY,
        w: packed.w,
        h: packed.h,
      });
      cursorX += packed.w + plan.zoneGap;
      rowHeight = Math.max(rowHeight, packed.h);
    }

    if (rowHeight > 0) cursorY += rowHeight + plan.zoneGap;
  }

  if (sortedOverflow.length > 0) {
    const packed = packZoneMasonry(sortedOverflow, placements, 0, plan.cardGap);
    for (const [id, offset] of packed.offsets) {
      positions.set(id, {
        x: Math.round(origin.x + offset.x),
        y: Math.round(cursorY + offset.y),
      });
    }
  }

  return { assignments, overflow: sortedOverflow, positions, zoneRects };
}

export function starterPlans(labels: {
  visualDocs: string;
  columnsByType: string;
  projectHub: string;
  images: string;
  notes: string;
  files: string;
  linksCode: string;
  miniapps: string;
  drawings: string;
}): OrganizerPlan[] {
  return [
    {
      id: 'starter-visual-docs',
      name: labels.visualDocs,
      sort: 'recent',
      cardGap: 24,
      zoneGap: 96,
      zones: [
        { id: 'z-images', name: labels.images, row: 0, kinds: ['image', 'ink'], columns: 2 },
        { id: 'z-notes', name: labels.notes, row: 0, kinds: ['text', 'checklist'], columns: 2 },
        { id: 'z-files', name: labels.files, row: 1, kinds: ['pdf', 'docx', 'file'], columns: 2 },
        {
          id: 'z-links',
          name: labels.linksCode,
          row: 1,
          kinds: ['link', 'code', 'table', 'miniapp'],
          columns: 2,
        },
      ],
    },
    {
      id: 'starter-columns',
      name: labels.columnsByType,
      sort: 'recent',
      cardGap: 24,
      zoneGap: 84,
      zones: [
        { id: 'c-notes', name: labels.notes, row: 0, kinds: ['text', 'checklist'], columns: 1 },
        { id: 'c-images', name: labels.images, row: 0, kinds: ['image'], columns: 1 },
        { id: 'c-files', name: labels.files, row: 0, kinds: ['pdf', 'docx', 'file'], columns: 1 },
        {
          id: 'c-links',
          name: labels.linksCode,
          row: 0,
          kinds: ['link', 'code', 'table'],
          columns: 1,
        },
        { id: 'c-apps', name: labels.miniapps, row: 0, kinds: ['miniapp', 'ink'], columns: 1 },
      ],
    },
    {
      id: 'starter-project',
      name: labels.projectHub,
      sort: 'recent',
      cardGap: 24,
      zoneGap: 96,
      zones: [
        { id: 'p-notes', name: labels.notes, row: 0, kinds: ['text', 'checklist'], columns: 2 },
        {
          id: 'p-apps',
          name: labels.miniapps,
          row: 0,
          kinds: ['miniapp', 'table', 'code'],
          columns: 2,
        },
        { id: 'p-draw', name: labels.drawings, row: 1, kinds: ['image', 'ink'], columns: 3 },
        {
          id: 'p-files',
          name: labels.files,
          row: 2,
          kinds: ['pdf', 'docx', 'file', 'link'],
          columns: 3,
        },
      ],
    },
  ];
}

function isOrganizerPlan(value: unknown): value is OrganizerPlan {
  if (typeof value !== 'object' || value === null) return false;
  const plan = value as Partial<OrganizerPlan>;
  return (
    typeof plan.id === 'string' &&
    typeof plan.name === 'string' &&
    typeof plan.cardGap === 'number' &&
    typeof plan.zoneGap === 'number' &&
    Array.isArray(plan.zones) &&
    plan.zones.every(
      (z) =>
        typeof z === 'object' &&
        z !== null &&
        typeof z.id === 'string' &&
        typeof z.name === 'string' &&
        typeof z.row === 'number' &&
        Array.isArray(z.kinds),
    )
  );
}

export function loadSavedOrganizerPlans(synced: readonly unknown[] = []): OrganizerPlan[] {
  const fromVault = synced.filter(isOrganizerPlan);
  if (fromVault.length > 0) return fromVault;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isOrganizerPlan) : [];
  } catch {
    return [];
  }
}

export function saveOrganizerPlans(plans: OrganizerPlan[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plans));
  } catch {
    // ignore storage quota failures
  }
}

export function normalizeRows(zones: readonly OrganizerZone[]): OrganizerZone[] {
  const uniqueRows = [...new Set(zones.map((z) => z.row))].sort((a, b) => a - b);
  const remap = new Map(uniqueRows.map((r, idx) => [r, idx]));
  return zones.map((z) => ({ ...z, row: remap.get(z.row) ?? 0 }));
}

export interface AutoPlanLabels {
  autoName: string;
  categories: Record<OrganizerCategory, string>;
  visualsGroup: string;
  notesTasksGroup: string;
  filesGroup: string;
  codeTablesGroup: string;
  toolsGroup: string;
}

function optimalColumns(count: number, avgWidth: number): number {
  if (count <= 1) return 1;
  if (avgWidth >= 460) return Math.min(2, count);
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

interface DraftZone {
  id: string;
  name: string;
  kinds: OrganizerCategory[];
  tagFilter?: string;
  tier: 0 | 1 | 2;
  blockIds: BlockId[];
}

/**
 * Dynamically inspects all live blocks on the board and builds a tailored,
 * balanced 2D zone layout (separating dominant #tags, visuals, notes, tools, and documents)
 * with zero empty zones and adaptive inner columns.
 */
export function buildSmartAutoPlan(
  blocks: ReadonlyMap<BlockId, Block>,
  placements: ReadonlyMap<BlockId, Placement>,
  labels: AutoPlanLabels,
  options: { targetIds?: readonly BlockId[]; includeLocked?: boolean } = {},
): OrganizerPlan {
  const cardGap = 24;
  const zoneGap = 96;

  const candidates = (options.targetIds ?? [...blocks.keys()]).filter((id) => {
    const b = blocks.get(id);
    const pl = placements.get(id);
    if (!b || !pl || b.deletedAt !== null || b.content.kind === 'frame') return false;
    if (!options.includeLocked && b.locked) return false;
    return true;
  });

  if (candidates.length === 0) {
    return {
      id: 'auto-smart',
      name: labels.autoName,
      sort: 'recent',
      cardGap,
      zoneGap,
      zones: [
        {
          id: 'auto-default',
          name: labels.categories.text,
          row: 0,
          kinds: ['text', 'checklist'],
          columns: 2,
        },
      ],
    };
  }

  const draftZones: DraftZone[] = [];
  const claimed = new Set<BlockId>();

  // 1. Discover dominant thematic #tags (>= 2 blocks, not swallowing the entire board)
  const tagMap = new Map<string, BlockId[]>();
  for (const id of candidates) {
    const tags = extractHashtags(blockSearchableText(blocks.get(id)!));
    const uniqueLower = new Set(tags.map((t) => t.toLowerCase()));
    for (const tag of uniqueLower) {
      const list = tagMap.get(tag) ?? [];
      list.push(id);
      tagMap.set(tag, list);
    }
  }
  const dominantTags = [...tagMap.entries()]
    .filter(([, ids]) => ids.length >= 2 && ids.length < Math.max(3, candidates.length * 0.85))
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 3);

  for (const [tag, ids] of dominantTags) {
    const fresh = ids.filter((id) => !claimed.has(id));
    if (fresh.length < 2) continue;
    const kindsPresent = [...new Set(fresh.map((id) => classifyBlock(blocks.get(id)!)))];
    draftZones.push({
      id: `auto-tag-${tag}`,
      name: `#${tag}`,
      kinds: kindsPresent,
      tagFilter: tag,
      tier: 0,
      blockIds: fresh,
    });
    for (const id of fresh) claimed.add(id);
  }

  // 2. Bucket remaining blocks by category
  const byCat = new Map<OrganizerCategory, BlockId[]>();
  for (const id of candidates) {
    if (claimed.has(id)) continue;
    const cat = classifyBlock(blocks.get(id)!);
    const list = byCat.get(cat) ?? [];
    list.push(id);
    byCat.set(cat, list);
  }

  const pushCatZone = (id: string, name: string, kinds: OrganizerCategory[], tier: 0 | 1 | 2) => {
    const ids = kinds.flatMap((k) => byCat.get(k) ?? []);
    if (ids.length === 0) return;
    draftZones.push({ id, name, kinds, tier, blockIds: ids });
  };

  // Visuals: Images & Drawings
  const imgCount = byCat.get('image')?.length ?? 0;
  const inkCount = byCat.get('ink')?.length ?? 0;
  if (imgCount >= 2 && inkCount >= 2) {
    pushCatZone('auto-image', labels.categories.image, ['image'], 0);
    pushCatZone('auto-ink', labels.categories.ink, ['ink'], 0);
  } else if (imgCount > 0 && inkCount > 0) {
    pushCatZone('auto-visuals', labels.visualsGroup, ['image', 'ink'], 0);
  } else if (imgCount > 0) {
    pushCatZone('auto-image', labels.categories.image, ['image'], 0);
  } else if (inkCount > 0) {
    pushCatZone('auto-ink', labels.categories.ink, ['ink'], 0);
  }

  // Notes & Checklists
  const textCount = byCat.get('text')?.length ?? 0;
  const checkCount = byCat.get('checklist')?.length ?? 0;
  if (textCount >= 2 && checkCount >= 2) {
    pushCatZone('auto-text', labels.categories.text, ['text'], 0);
    pushCatZone('auto-checklist', labels.categories.checklist, ['checklist'], 1);
  } else if (textCount > 0 && checkCount > 0) {
    pushCatZone('auto-notes', labels.notesTasksGroup, ['text', 'checklist'], 0);
  } else if (textCount > 0) {
    pushCatZone('auto-text', labels.categories.text, ['text'], 0);
  } else if (checkCount > 0) {
    pushCatZone('auto-checklist', labels.categories.checklist, ['checklist'], 0);
  }

  // Interactive Tools & Structured Content: Miniapps, Code, Tables
  const appCount = byCat.get('miniapp')?.length ?? 0;
  const codeCount = byCat.get('code')?.length ?? 0;
  const tableCount = byCat.get('table')?.length ?? 0;
  if (appCount > 0 && codeCount + tableCount >= 2) {
    pushCatZone('auto-miniapp', labels.categories.miniapp, ['miniapp'], 1);
    if (codeCount >= 2 && tableCount >= 2) {
      pushCatZone('auto-code', labels.categories.code, ['code'], 1);
      pushCatZone('auto-table', labels.categories.table, ['table'], 1);
    } else {
      const present: OrganizerCategory[] = [];
      if (codeCount > 0) present.push('code');
      if (tableCount > 0) present.push('table');
      pushCatZone(
        'auto-codetable',
        present.length === 1 ? labels.categories[present[0]!] : labels.codeTablesGroup,
        present,
        1,
      );
    }
  } else if (appCount + codeCount + tableCount > 0) {
    const present: OrganizerCategory[] = [];
    if (appCount > 0) present.push('miniapp');
    if (codeCount > 0) present.push('code');
    if (tableCount > 0) present.push('table');
    const name =
      present.length === 1
        ? labels.categories[present[0]!]
        : appCount === 0
          ? labels.codeTablesGroup
          : labels.toolsGroup;
    pushCatZone('auto-tools', name, present, 1);
  }

  // Documents & Files: PDF, Word (.docx), Other files
  const pdfCount = byCat.get('pdf')?.length ?? 0;
  const docxCount = byCat.get('docx')?.length ?? 0;
  const fileCount = byCat.get('file')?.length ?? 0;
  const docHeavy = [pdfCount >= 2, docxCount >= 2, fileCount >= 2].filter(Boolean).length >= 2;
  if (docHeavy) {
    pushCatZone('auto-pdf', labels.categories.pdf, ['pdf'], 2);
    pushCatZone('auto-docx', labels.categories.docx, ['docx'], 2);
    pushCatZone('auto-file', labels.categories.file, ['file'], 2);
  } else if (pdfCount + docxCount + fileCount > 0) {
    const present: OrganizerCategory[] = [];
    if (pdfCount > 0) present.push('pdf');
    if (docxCount > 0) present.push('docx');
    if (fileCount > 0) present.push('file');
    pushCatZone(
      'auto-files',
      present.length === 1 ? labels.categories[present[0]!] : labels.filesGroup,
      present,
      2,
    );
  }

  // Links & YouTube
  if ((byCat.get('link')?.length ?? 0) > 0) {
    pushCatZone('auto-link', labels.categories.link, ['link'], 2);
  }

  // 3. Size each zone & balance into harmonious widescreen 2D rows
  const sized = draftZones.map((dz) => {
    const avgW =
      dz.blockIds.reduce((sum, id) => sum + (placements.get(id)?.w ?? 300), 0) /
      Math.max(1, dz.blockIds.length);
    const cols = optimalColumns(dz.blockIds.length, avgW);
    const estW = cols * Math.max(260, avgW) + Math.max(0, cols - 1) * cardGap;
    const totalArea = dz.blockIds.reduce((sum, id) => {
      const p = placements.get(id);
      return sum + (p ? p.w * p.h : 300 * 140);
    }, 0);
    return { dz, cols, estW, totalArea };
  });

  const boardArea = sized.reduce((sum, s) => sum + s.totalArea, 0);
  const targetRowWidth = Math.max(1380, Math.min(2400, Math.sqrt(boardArea * 1.7)));

  const zones: OrganizerZone[] = [];
  let row = 0;
  let rowWidth = 0;
  let rowCount = 0;
  let rowHasTier0 = false;

  for (const item of sized) {
    const tierBreak = rowHasTier0 && item.dz.tier === 2 && rowCount >= 2;
    const widthOverflow = rowCount > 0 && rowWidth + zoneGap + item.estW > targetRowWidth;
    const maxColsHit = rowCount >= 3;
    if (rowCount > 0 && (tierBreak || widthOverflow || maxColsHit)) {
      row++;
      rowWidth = 0;
      rowCount = 0;
      rowHasTier0 = false;
    }
    zones.push({
      id: item.dz.id,
      name: item.dz.name,
      row,
      kinds: item.dz.kinds,
      ...(item.dz.tagFilter ? { tagFilter: item.dz.tagFilter } : {}),
      columns: item.cols,
    });
    rowWidth = rowCount === 0 ? item.estW : rowWidth + zoneGap + item.estW;
    rowCount++;
    if (item.dz.tier === 0) rowHasTier0 = true;
  }

  return {
    id: 'auto-smart',
    name: labels.autoName,
    sort: 'recent',
    cardGap,
    zoneGap,
    zones: normalizeRows(zones),
  };
}
