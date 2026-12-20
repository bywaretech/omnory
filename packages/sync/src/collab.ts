import type { EntityWrite } from '@omnory/application';
import { fromBase64, toBase64 } from '@omnory/crypto';
import type { Block, BlockContent } from '@omnory/domain';
import * as Y from 'yjs';
import { mergeBlocks } from './merge';

export interface CollabCodec {
  fingerprint(content: BlockContent): string | null;
  write(doc: Y.Doc, content: BlockContent, origin: unknown): void;
  read(doc: Y.Doc, content: BlockContent): BlockContent;
}

export interface CollabRecord {
  l: string;
  s: string;
}

export interface CollabHandle {
  doc: Y.Doc;
  lineage: string;
}

export type CollabUpdateListener = (id: string, lineage: string, update: Uint8Array) => void;

interface Entry {
  lineage: string;
  record: CollabRecord | null;
  doc: Y.Doc | null;
}

export const COLLAB_REMOTE = 'collab:remote';
export const COLLAB_STORE = 'collab:store';
const SAVE_DELAY = 300;

function hash(text: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const hex = (value: number) => value.toString(16).padStart(8, '0');

export function withBlocks(
  records: Record<string, CollabRecord | null>,
  current: (id: string) => Block | undefined,
  batch: readonly EntityWrite[] = [],
): { writes: EntityWrite[]; records: Record<string, CollabRecord | null> } {
  const writes = [...batch];
  const kept: Record<string, CollabRecord | null> = {};
  const included = new Set(batch.filter((w) => w.kind === 'block').map((w) => w.id));
  for (const [id, record] of Object.entries(records)) {
    if (record && !included.has(id)) {
      const block = current(id);
      if (!block) continue;
      writes.push({ kind: 'block', id: block.id, value: block });
    }
    kept[id] = record;
  }
  return { writes, records: kept };
}

export class CollabDocs {
  private readonly entries = new Map<string, Entry>();
  private readonly dirty = new Set<string>();
  private readonly updates = new Set<CollabUpdateListener>();
  private readonly resets = new Set<(id: string) => void>();
  private readonly incomings = new Set<(id: string) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private readonly writing = new Set<Promise<void>>();

  constructor(
    private readonly codec: CollabCodec,
    private readonly persist: (records: Record<string, CollabRecord | null>) => Promise<void>,
  ) {}

  load(records: Iterable<[string, CollabRecord]>): void {
    for (const [id, record] of records)
      this.entries.set(id, { lineage: record.l, record, doc: null });
  }

  supports(content: BlockContent): boolean {
    return this.codec.fingerprint(content) !== null;
  }

  lineageOf(id: string, content: BlockContent): string | null {
    const print = this.codec.fingerprint(content);
    if (print === null) return null;
    const value = `${id}\n${print}`;
    return hex(hash(value, 0)) + hex(hash(value, 0x9e3779b9));
  }

  onUpdate(listener: CollabUpdateListener): () => void {
    this.updates.add(listener);
    return () => this.updates.delete(listener);
  }

  onReset(listener: (id: string) => void): () => void {
    this.resets.add(listener);
    return () => this.resets.delete(listener);
  }

  onBeforeRemote(listener: (id: string) => void): () => void {
    this.incomings.add(listener);
    return () => this.incomings.delete(listener);
  }

  prepare(id: string): void {
    for (const listener of this.incomings) listener(id);
  }

  open(block: Block): CollabHandle | null {
    if (!this.supports(block.content)) return null;
    const entry = this.entries.get(block.id) ?? this.seed(block.id, block.content);
    return { doc: this.materialize(block.id, entry, block.content), lineage: entry.lineage };
  }

  record(block: Block): CollabRecord | null {
    const handle = this.open(block);
    if (!handle) return null;
    return { l: handle.lineage, s: toBase64(Y.encodeStateAsUpdate(handle.doc)) };
  }

  follow(before: Block | null, after: Block | null, remote: boolean): void {
    const id = (after ?? before)?.id;
    if (!id) return;
    const known = this.entries.get(id);
    if (!after || !this.supports(after.content)) {
      if (known) this.remove(id);
      return;
    }
    if (known?.doc === null && before && this.matches(before.content, after.content)) return;
    if (!known && remote) return;
    if (!known && before && this.matches(before.content, after.content)) return;
    const base =
      before && before.content.kind === after.content.kind && this.supports(before.content)
        ? before.content
        : after.content;
    const entry = known ?? this.seed(id, base);
    const doc = this.materialize(id, entry, base);
    this.align(doc, after.content, remote ? COLLAB_REMOTE : COLLAB_STORE);
  }

  receive(input: {
    local: Block;
    incoming: Block;
    record: CollabRecord;
    pending: boolean;
    newer: boolean;
    base: Block | null;
  }): BlockContent | null {
    const { local, incoming, record, pending, newer, base } = input;
    const id = local.id;
    if (local.content.kind !== incoming.content.kind || !this.supports(local.content)) return null;
    if (!this.supports(incoming.content)) return null;
    let entry = this.entries.get(id);
    if (!entry && this.lineageOf(id, local.content) === record.l)
      entry = this.seed(id, local.content);
    if (entry?.lineage === record.l) {
      const doc = this.materialize(id, entry, local.content);
      Y.applyUpdate(doc, fromBase64(record.s), COLLAB_REMOTE);
      return this.codec.read(doc, local.content);
    }
    if (!newer) return null;
    if (!pending) return this.codec.read(this.adopt(id, record), incoming.content);
    if (!base) return null;
    const merged = mergeBlocks(base, local, incoming);
    if (!merged) return null;
    const doc = this.adopt(id, record);
    this.align(doc, merged.content, COLLAB_STORE);
    return this.codec.read(doc, merged.content);
  }

  settle(id: string, record: CollabRecord, block: Block): void {
    if (this.entries.get(id)?.lineage === record.l) return;
    const probe = new Y.Doc();
    Y.applyUpdate(probe, fromBase64(record.s));
    if (this.matches(this.codec.read(probe, block.content), block.content)) this.adopt(id, record);
    probe.destroy();
  }

  applyLive(block: Block, lineage: string, update: Uint8Array): BlockContent | null {
    if (!this.supports(block.content)) return null;
    let entry = this.entries.get(block.id);
    if (entry?.lineage !== lineage) {
      if (this.lineageOf(block.id, block.content) !== lineage) return null;
      this.entries.get(block.id)?.doc?.destroy();
      entry = this.seed(block.id, block.content);
      this.reset(block.id);
    }
    const doc = this.materialize(block.id, entry, block.content);
    Y.applyUpdate(doc, update, COLLAB_REMOTE);
    const content = this.codec.read(doc, block.content);
    return this.matches(content, block.content) ? null : content;
  }

  remove(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.doc?.destroy();
    this.entries.delete(id);
    this.touch(id);
    this.reset(id);
  }

  take(): Record<string, CollabRecord | null> {
    const records: Record<string, CollabRecord | null> = {};
    for (const id of this.dirty) {
      const entry = this.entries.get(id);
      records[id] = entry ? this.encode(entry) : null;
    }
    this.dirty.clear();
    return records;
  }

  snapshot(ids: Iterable<string>): Record<string, CollabRecord> {
    const records: Record<string, CollabRecord> = {};
    for (const id of ids) {
      const entry = this.entries.get(id);
      const record = entry && this.encode(entry);
      if (record) records[id] = record;
    }
    return records;
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const records = this.take();
    if (Object.keys(records).length === 0) return this.settled();
    const write = this.persist(records);
    this.writing.add(write);
    try {
      await write;
    } catch (error) {
      for (const id of Object.keys(records)) this.touch(id);
      throw error;
    } finally {
      this.writing.delete(write);
    }
    await this.settled();
  }

  async settled(): Promise<void> {
    await Promise.allSettled([...this.writing]);
  }

  destroy(): Promise<void> {
    this.destroyed = true;
    const drained = this.flush().catch(() => undefined);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.updates.clear();
    this.resets.clear();
    this.incomings.clear();
    return drained;
  }

  private encode(entry: Entry): CollabRecord | null {
    return entry.doc
      ? { l: entry.lineage, s: toBase64(Y.encodeStateAsUpdate(entry.doc)) }
      : entry.record;
  }

  private matches(a: BlockContent, b: BlockContent): boolean {
    return this.codec.fingerprint(a) === this.codec.fingerprint(b);
  }

  private align(doc: Y.Doc, content: BlockContent, origin: unknown): void {
    if (!this.matches(this.codec.read(doc, content), content))
      this.codec.write(doc, content, origin);
  }

  private seed(id: string, content: BlockContent): Entry {
    const lineage = this.lineageOf(id, content)!;
    const origin = new Y.Doc();
    origin.clientID = hash(lineage, 1);
    this.codec.write(origin, content, COLLAB_STORE);
    const entry: Entry = {
      lineage,
      record: { l: lineage, s: toBase64(Y.encodeStateAsUpdate(origin)) },
      doc: null,
    };
    origin.destroy();
    this.entries.set(id, entry);
    this.touch(id);
    return entry;
  }

  private adopt(id: string, record: CollabRecord): Y.Doc {
    this.entries.get(id)?.doc?.destroy();
    const entry: Entry = { lineage: record.l, record, doc: null };
    this.entries.set(id, entry);
    const doc = this.build(id, entry);
    this.touch(id);
    this.reset(id);
    return doc;
  }

  private materialize(id: string, entry: Entry, current: BlockContent): Y.Doc {
    if (entry.doc) return entry.doc;
    const doc = this.build(id, entry);
    this.align(doc, current, COLLAB_STORE);
    return doc;
  }

  private build(id: string, entry: Entry): Y.Doc {
    const doc = new Y.Doc();
    if (entry.record) Y.applyUpdate(doc, fromBase64(entry.record.s), COLLAB_REMOTE);
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.touch(id);
      if (origin === COLLAB_REMOTE) return;
      for (const listener of this.updates) listener(id, entry.lineage, update);
    });
    entry.doc = doc;
    return doc;
  }

  private reset(id: string): void {
    for (const listener of this.resets) listener(id);
  }

  private touch(id: string): void {
    this.dirty.add(id);
    if (this.destroyed) return;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      void this.flush().catch(() => undefined);
    }, SAVE_DELAY);
  }
}
