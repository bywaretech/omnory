import {
  type Block,
  type BlockContent,
  type ClipboardPayload,
  type BlockId,
  type ColorTag,
  type Connector,
  type ConnectorId,
  CANVAS_VIEW,
  type GroupId,
  newBlockId,
  MAX_BLOCK_REFERENCES,
  remapReferences,
  newConnectorId,
  newGroupId,
  type Placement,
  type DocumentSnapshot,
  wikiLinkTargets,
} from '@omnory/domain';
import {
  type AlignMode,
  align,
  distribute,
  findFreeSpot,
  packItems,
  type Point,
  type Rect,
} from '@omnory/workspace';
import { blockChange, type Change, connectorChange, placementChange } from './changes';
import { defaultSize } from './defaults';
import type { SpatialSync } from './spatial-sync';
import type { DocumentStore } from './store';

export interface NewBlock {
  content: BlockContent;
  w?: number;
  h?: number;
}

export interface PlaceOptions {
  anchor: Point;
  centered?: boolean;
  avoidCollisions?: boolean;
}

export class WorkspaceCommands {
  constructor(
    private readonly store: DocumentStore,
    private readonly spatial: SpatialSync,
    private readonly now: () => number = Date.now,
  ) {}

  private get state() {
    return this.store.getState();
  }

  private topZ(): number {
    let max = 0;
    for (const p of this.state.placements.values()) max = Math.max(max, p.z);
    return max;
  }

  private makeBlock(content: BlockContent): Block {
    const at = this.now();
    return {
      id: newBlockId(),
      content,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
      locked: false,
      color: null,
    };
  }

  create(input: NewBlock, options: PlaceOptions, label = 'create'): BlockId {
    return this.createMany([input], options, label)[0]!;
  }

  createMany(inputs: readonly NewBlock[], options: PlaceOptions, label = 'create'): BlockId[] {
    const snapshot = this.prepareMany(inputs, options);
    this.store.commit(label, [
      ...snapshot.blocks.map((block) => blockChange(null, block)),
      ...snapshot.placements.map((placement) => placementChange(null, placement)),
    ]);
    return snapshot.blocks.map((block) => block.id);
  }

  prepareMany(inputs: readonly NewBlock[], options: PlaceOptions): DocumentSnapshot {
    if (inputs.length === 0) return { blocks: [], placements: [], connectors: [] };
    const sizes = inputs.map((input) => {
      const base = defaultSize(input.content);
      return { w: input.w ?? base.w, h: input.h ?? base.h, autoHeight: base.autoHeight };
    });
    let positions: Point[];
    if (inputs.length === 1) {
      const size = sizes[0]!;
      const desired = options.centered
        ? { x: options.anchor.x - size.w / 2, y: options.anchor.y - size.h / 2, ...size }
        : { x: options.anchor.x, y: options.anchor.y, ...size };
      positions = [options.avoidCollisions ? findFreeSpot(this.spatial.solid, desired) : desired];
    } else {
      positions = packItems(this.spatial.solid, options.anchor, sizes);
    }
    let z = this.topZ();
    const blocks: Block[] = [];
    const placements: Placement[] = [];
    inputs.forEach((input, i) => {
      const block = this.makeBlock(input.content);
      const size = sizes[i]!;
      const position = positions[i]!;
      const placement: Placement = {
        id: block.id,
        view: CANVAS_VIEW,
        x: Math.round(position.x),
        y: Math.round(position.y),
        w: size.w,
        h: size.h,
        z: ++z,
        group: null,
        autoHeight: size.autoHeight,
        minH: null,
        collapsed: false,
      };
      blocks.push(block);
      placements.push(placement);
    });
    return { blocks, placements, connectors: [] };
  }

  paste(items: ClipboardPayload['items'], anchor: Point): BlockId[] {
    const snapshot = this.prepareMany(
      items.map((item) => ({ content: item.content, w: item.w, h: item.h })),
      { anchor },
    );
    const copies = new Map(
      items.flatMap((item, i) =>
        item.sourceId ? [[item.sourceId, snapshot.blocks[i]!.id] as const] : [],
      ),
    );
    const blocks = snapshot.blocks.map((block, i) => ({
      ...block,
      ...(items[i]!.references
        ? { references: remapReferences(items[i]!.references, copies) }
        : {}),
    }));
    const placements = snapshot.placements.map((placement, i) => ({
      ...placement,
      x: Math.round(anchor.x + items[i]!.dx),
      y: Math.round(anchor.y + items[i]!.dy),
    }));
    this.store.commit('paste', [
      ...blocks.map((block) => blockChange(null, block)),
      ...placements.map((placement) => placementChange(null, placement)),
    ]);
    return blocks.map((block) => block.id);
  }

  updateContent(id: BlockId, content: BlockContent, coalesceKey?: string): void {
    const block = this.state.blocks.get(id);
    if (!block || block.content === content) return;
    const references = this.syncWikiReferences(block, content);
    const next: Block = { ...block, content, updatedAt: this.now() };
    if (references) next.references = references;
    else if (references === null) delete next.references;
    this.store.commit('edit', [blockChange(block, next)], {
      coalesceKey: coalesceKey ?? `edit:${id}`,
    });
  }

  private syncWikiReferences(block: Block, content: BlockContent): BlockId[] | null | undefined {
    if (content.kind !== 'text' && block.content.kind !== 'text') return undefined;
    const before =
      block.content.kind === 'text' ? wikiLinkTargets(block.content.doc) : new Set<string>();
    const after = content.kind === 'text' ? wikiLinkTargets(content.doc) : new Set<string>();
    const added = [...after].filter(
      (target) =>
        !before.has(target) &&
        target !== block.id &&
        this.state.blocks.get(target as BlockId)?.deletedAt === null,
    );
    const removed = [...before].filter((target) => !after.has(target));
    if (added.length === 0 && removed.length === 0) return undefined;
    const current = (block.references ?? []).filter((ref) => !removed.includes(ref));
    for (const target of added)
      if (!current.includes(target as BlockId) && current.length < MAX_BLOCK_REFERENCES)
        current.push(target as BlockId);
    return current.length > 0 ? current : null;
  }

  addReference(from: BlockId, to: BlockId): boolean {
    const source = this.state.blocks.get(from),
      target = this.state.blocks.get(to);
    if (
      !source ||
      !target ||
      from === to ||
      source.locked ||
      source.deletedAt !== null ||
      target.deletedAt !== null ||
      source.references?.includes(to) ||
      (source.references?.length ?? 0) >= MAX_BLOCK_REFERENCES
    )
      return false;
    this.store.commit('reference', [
      blockChange(source, {
        ...source,
        references: [...(source.references ?? []), to],
        updatedAt: this.now(),
      }),
    ]);
    return true;
  }

  removeReference(from: BlockId, to: BlockId): boolean {
    const source = this.state.blocks.get(from);
    if (!source || source.locked || source.deletedAt !== null || !source.references?.includes(to))
      return false;
    this.store.commit('unreference', [
      blockChange(source, {
        ...source,
        references: source.references.filter((id) => id !== to),
        updatedAt: this.now(),
      }),
    ]);
    return true;
  }

  setDerived(id: BlockId, content: BlockContent): void {
    const block = this.state.blocks.get(id);
    if (!block) return;
    this.store.commit('derive', [blockChange(block, { ...block, content })], { record: false });
  }

  movePlacements(
    next: ReadonlyMap<BlockId, Point>,
    original?: ReadonlyMap<BlockId, Placement>,
    label = 'move',
  ): void {
    const changes: Change[] = [];
    for (const [id, point] of next) {
      const current = this.state.placements.get(id);
      if (!current) continue;
      const before = original?.get(id) ?? current;
      if (before.x === point.x && before.y === point.y && current === before) continue;
      changes.push(placementChange(before, { ...current, x: point.x, y: point.y }));
    }
    this.store.commit(label, changes);
  }

  nudge(ids: readonly BlockId[], dx: number, dy: number): void {
    const next = new Map<BlockId, Point>();
    for (const id of this.expandLocked(ids)) {
      const p = this.state.placements.get(id);
      if (p) next.set(id, { x: p.x + dx, y: p.y + dy });
    }
    this.store.commit(
      'move',
      [...next].map(([id, point]) => {
        const p = this.state.placements.get(id)!;
        return placementChange(p, { ...p, ...point });
      }),
      { coalesceKey: `nudge:${[...next.keys()].join(',')}` },
    );
  }

  resize(
    id: BlockId,
    patch: Partial<Pick<Placement, 'x' | 'y' | 'w' | 'h' | 'minH'>>,
    original?: Placement,
  ): void {
    const current = this.state.placements.get(id);
    if (!current) return;
    this.store.commit('resize', [placementChange(original ?? current, { ...current, ...patch })]);
  }

  setCollapsed(ids: readonly BlockId[], collapsed: boolean): void {
    const changes = ids
      .map((id) => this.state.placements.get(id))
      .filter((p): p is Placement => Boolean(p) && p!.collapsed !== collapsed)
      .map((p) => placementChange(p, { ...p, collapsed }));
    this.store.commit(collapsed ? 'collapse' : 'expand', changes);
  }

  resetHeight(id: BlockId): void {
    const current = this.state.placements.get(id);
    if (!current || !current.autoHeight || current.minH === null) return;
    this.store.commit('resize', [placementChange(current, { ...current, minH: null })]);
  }

  setMeasuredHeight(id: BlockId, h: number): void {
    this.setMeasuredHeights([[id, h]]);
  }

  setMeasuredHeights(entries: Iterable<readonly [BlockId, number]>): void {
    const changes: Change[] = [];
    for (const [id, h] of entries) {
      const current = this.state.placements.get(id);
      if (current?.autoHeight && Math.abs(current.h - h) >= 1)
        changes.push(placementChange(current, { ...current, h }));
    }
    if (changes.length) this.store.commit('measure', changes, { record: false });
  }

  trash(ids: readonly BlockId[]): number {
    const at = this.now();
    const changes: Change[] = [];
    for (const id of ids) {
      const block = this.state.blocks.get(id);
      if (block && block.deletedAt === null && !block.locked) {
        changes.push(blockChange(block, { ...block, deletedAt: at }));
      }
    }
    for (const connector of this.state.connectors.values()) {
      if (ids.includes(connector.from) || ids.includes(connector.to)) {
        changes.push(connectorChange(connector, null));
      }
    }
    this.store.commit('trash', changes);
    return changes.filter((c) => c.kind === 'block').length;
  }

  restore(ids: readonly BlockId[]): void {
    const changes: Change[] = [];
    for (const id of ids) {
      const block = this.state.blocks.get(id);
      if (block && block.deletedAt !== null)
        changes.push(blockChange(block, { ...block, deletedAt: null }));
    }
    this.store.commit('restore', changes);
  }

  purge(ids: readonly BlockId[]): Block[] {
    const removed: Block[] = [];
    const changes: Change[] = [];
    for (const id of ids) {
      const block = this.state.blocks.get(id);
      const placement = this.state.placements.get(id);
      if (block) {
        removed.push(block);
        changes.push(blockChange(block, null));
      }
      if (placement) changes.push(placementChange(placement, null));
    }
    this.store.commit('purge', changes, { record: false });
    return removed;
  }

  duplicate(ids: readonly BlockId[], offset: Point = { x: 32, y: 32 }): BlockId[] {
    let z = this.topZ();
    const changes: Change[] = [];
    const created: BlockId[] = [];
    const groupMap = new Map<GroupId, GroupId>();
    const valid = [...new Set(ids)].filter((id) => {
      const b = this.state.blocks.get(id);
      return b && b.deletedAt === null && this.state.placements.has(id);
    });
    const copies = new Map(valid.map((id) => [id, newBlockId()]));
    for (const id of valid) {
      const block = this.state.blocks.get(id);
      const placement = this.state.placements.get(id);
      if (!block || !placement || block.deletedAt !== null) continue;
      const copy: Block = {
        ...this.makeBlock(structuredClone(block.content)),
        id: copies.get(id)!,
        color: block.color,
        ...(block.references ? { references: remapReferences(block.references, copies) } : {}),
      };
      const group = placement.group ? (groupMap.get(placement.group) ?? newGroupId()) : null;
      if (placement.group && group) groupMap.set(placement.group, group);
      changes.push(
        blockChange(null, copy),
        placementChange(null, {
          ...placement,
          id: copy.id,
          x: placement.x + offset.x,
          y: placement.y + offset.y,
          z: ++z,
          group,
        }),
      );
      created.push(copy.id);
    }
    this.store.commit('duplicate', changes);
    return created;
  }

  reorder(ids: readonly BlockId[], direction: 'front' | 'back'): void {
    const placements = [...this.state.placements.values()];
    const zs = placements.map((p) => p.z);
    let edge = direction === 'front' ? Math.max(0, ...zs) : Math.min(0, ...zs);
    const sorted = ids
      .map((id) => this.state.placements.get(id))
      .filter((p): p is Placement => Boolean(p))
      .sort((a, b) => (direction === 'front' ? a.z - b.z : b.z - a.z));
    const changes = sorted.map((p) => {
      edge += direction === 'front' ? 1 : -1;
      return placementChange(p, { ...p, z: edge });
    });
    this.store.commit(direction === 'front' ? 'bringToFront' : 'sendToBack', changes);
  }

  setLocked(ids: readonly BlockId[], locked: boolean): void {
    const changes = ids
      .map((id) => this.state.blocks.get(id))
      .filter((b): b is Block => Boolean(b) && b!.locked !== locked)
      .map((b) => blockChange(b, { ...b, locked }));
    this.store.commit(locked ? 'lock' : 'unlock', changes);
  }

  setColor(ids: readonly BlockId[], color: ColorTag | null): void {
    const changes = ids
      .map((id) => this.state.blocks.get(id))
      .filter((b): b is Block => Boolean(b) && b!.color !== color)
      .map((b) => blockChange(b, { ...b, color, updatedAt: this.now() }));
    this.store.commit('color', changes);
  }

  setPinned(ids: readonly BlockId[], pinned: boolean): void {
    const changes = ids
      .map((id) => this.state.blocks.get(id))
      .filter((b): b is Block => Boolean(b) && Boolean(b!.pinned) !== pinned)
      .map((b) => {
        const { pinned: _drop, ...rest } = b;
        return blockChange(b, pinned ? { ...rest, pinned: true } : rest);
      });
    this.store.commit(pinned ? 'pin' : 'unpin', changes);
  }

  setDue(ids: readonly BlockId[], dueAt: number | null, remind = false): void {
    const changes = ids
      .map((id) => this.state.blocks.get(id))
      .filter((b): b is Block => Boolean(b) && !b!.locked)
      .map((b) => {
        const { dueAt: _d, remind: _r, ...rest } = b;
        return blockChange(
          b,
          dueAt === null ? rest : { ...rest, dueAt, ...(remind ? { remind: true } : {}) },
        );
      });
    this.store.commit('due', changes);
  }

  createFrame(rect: Rect, title: string): BlockId {
    const block = this.makeBlock({ kind: 'frame', title });
    let minZ = 0;
    for (const p of this.state.placements.values()) minZ = Math.min(minZ, p.z);
    const placement: Placement = {
      id: block.id,
      view: CANVAS_VIEW,
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      w: Math.max(160, Math.round(rect.w)),
      h: Math.max(120, Math.round(rect.h)),
      z: minZ - 1,
      group: null,
      autoHeight: false,
      minH: null,
      collapsed: false,
    };
    this.store.commit('frame', [blockChange(null, block), placementChange(null, placement)]);
    return block.id;
  }

  insertLayout(
    origin: Point,
    frames: readonly { x: number; y: number; w: number; h: number; title: string }[],
    items: readonly { content: BlockContent; x: number; y: number; w?: number }[],
    label = 'template',
  ): BlockId[] {
    const changes: Change[] = [];
    const ids: BlockId[] = [];
    let minZ = 0;
    for (const p of this.state.placements.values()) minZ = Math.min(minZ, p.z);
    let z = this.topZ();
    const place = (block: Block, rect: Rect, zIndex: number, autoHeight: boolean) => {
      changes.push(
        blockChange(null, block),
        placementChange(null, {
          id: block.id,
          view: CANVAS_VIEW,
          x: Math.round(origin.x + rect.x),
          y: Math.round(origin.y + rect.y),
          w: Math.round(rect.w),
          h: Math.round(rect.h),
          z: zIndex,
          group: null,
          autoHeight,
          minH: null,
          collapsed: false,
        }),
      );
      ids.push(block.id);
    };
    frames.forEach((f, i) =>
      place(this.makeBlock({ kind: 'frame', title: f.title }), f, minZ - frames.length + i, false),
    );
    for (const item of items) {
      const size = defaultSize(item.content);
      const w = item.w ?? size.w;
      place(
        this.makeBlock(item.content),
        { x: item.x, y: item.y, w, h: size.h },
        ++z,
        size.autoHeight,
      );
    }
    this.store.commit(label, changes);
    return ids;
  }

  autoFrameChanges(
    rects: readonly { x: number; y: number; w: number; h: number; title: string }[],
    replaceExisting: boolean,
  ): Change[] {
    const changes: Change[] = [];
    let minZ = 0;
    for (const p of this.state.placements.values()) minZ = Math.min(minZ, p.z);
    if (replaceExisting) {
      for (const block of this.state.blocks.values()) {
        if (block.content.kind !== 'frame' || !block.content.auto || block.locked) continue;
        changes.push(blockChange(block, null));
        const placement = this.state.placements.get(block.id);
        if (placement) changes.push(placementChange(placement, null));
      }
    }
    rects.forEach((rect, i) => {
      const block = this.makeBlock({ kind: 'frame', title: rect.title.slice(0, 200), auto: true });
      changes.push(
        blockChange(null, block),
        placementChange(null, {
          id: block.id,
          view: CANVAS_VIEW,
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          w: Math.round(rect.w),
          h: Math.round(rect.h),
          z: minZ - rects.length + i,
          group: null,
          autoHeight: false,
          minH: null,
          collapsed: false,
        }),
      );
    });
    return changes;
  }

  frameContents(frameId: BlockId): BlockId[] {
    const frame = this.state.placements.get(frameId);
    if (!frame) return [];
    const inside: BlockId[] = [];
    for (const p of this.state.placements.values()) {
      if (p.id === frameId) continue;
      const block = this.state.blocks.get(p.id);
      if (!block || block.deletedAt !== null || block.content.kind === 'frame') continue;
      const cx = p.x + p.w / 2;
      const cy = p.y + Math.min(p.h, 80) / 2;
      if (cx >= frame.x && cx <= frame.x + frame.w && cy >= frame.y && cy <= frame.y + frame.h)
        inside.push(p.id);
    }
    return inside;
  }

  group(ids: readonly BlockId[]): GroupId | null {
    if (ids.length < 2) return null;
    const group = newGroupId();
    const changes = ids
      .map((id) => this.state.placements.get(id))
      .filter((p): p is Placement => Boolean(p))
      .map((p) => placementChange(p, { ...p, group }));
    this.store.commit('group', changes);
    return group;
  }

  ungroup(ids: readonly BlockId[]): void {
    const changes = ids
      .map((id) => this.state.placements.get(id))
      .filter((p): p is Placement => Boolean(p) && p!.group !== null)
      .map((p) => placementChange(p, { ...p, group: null }));
    this.store.commit('ungroup', changes);
  }

  groupMembers(id: BlockId): BlockId[] {
    const group = this.state.placements.get(id)?.group;
    if (!group) return [id];
    const members: BlockId[] = [];
    for (const p of this.state.placements.values()) {
      if (p.group === group && this.state.blocks.get(p.id)?.deletedAt === null) members.push(p.id);
    }
    return members;
  }

  align(ids: readonly BlockId[], mode: AlignMode | 'distributeX' | 'distributeY'): void {
    const rects = new Map<string, Rect>();
    for (const id of ids) {
      const p = this.state.placements.get(id);
      if (p) rects.set(id, { x: p.x, y: p.y, w: p.w, h: p.h });
    }
    const next =
      mode === 'distributeX'
        ? distribute(rects, 'x')
        : mode === 'distributeY'
          ? distribute(rects, 'y')
          : align(rects, mode);
    this.movePlacements(next as Map<BlockId, Point>, undefined, 'align');
  }

  connect(from: BlockId, to: BlockId): ConnectorId | null {
    if (from === to) return null;
    for (const c of this.state.connectors.values()) {
      if ((c.from === from && c.to === to) || (c.from === to && c.to === from)) return null;
    }
    const connector: Connector = {
      id: newConnectorId(),
      from,
      to,
      label: '',
      end: 'arrow',
      createdAt: this.now(),
    };
    this.store.commit('connect', [connectorChange(null, connector)]);
    return connector.id;
  }

  updateConnector(id: ConnectorId, patch: Partial<Pick<Connector, 'label' | 'end'>>): void {
    const current = this.state.connectors.get(id);
    if (!current) return;
    this.store.commit('connector', [connectorChange(current, { ...current, ...patch })], {
      coalesceKey: `connector:${id}`,
    });
  }

  removeConnectors(ids: readonly ConnectorId[]): void {
    const changes = ids
      .map((id) => this.state.connectors.get(id))
      .filter((c): c is Connector => Boolean(c))
      .map((c) => connectorChange(c, null));
    this.store.commit('disconnect', changes);
  }

  private expandLocked(ids: readonly BlockId[]): BlockId[] {
    return ids.filter((id) => !this.state.blocks.get(id)?.locked);
  }
}
