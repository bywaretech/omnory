import type { Block, BlockContent } from '@omnory/domain';

const MAX_SEQUENCE = 4000;

type Json = unknown;

const same = (a: Json, b: Json) => a === b || JSON.stringify(a) === JSON.stringify(b);

const isRecord = (value: Json): value is Record<string, Json> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function matches(base: readonly string[], other: readonly string[]): (number | undefined)[] {
  const n = base.length;
  const m = other.length;
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      table[i]![j] =
        base[i] === other[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const map: (number | undefined)[] = new Array(n);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (base[i] === other[j]) {
      map[i] = j;
      i++;
      j++;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++;
    else j++;
  }
  return map;
}

export function mergeSequence<T>(base: readonly T[], local: readonly T[], remote: readonly T[]) {
  if (Math.max(base.length, local.length, remote.length) > MAX_SEQUENCE) return null;
  const key = (value: T) => JSON.stringify(value);
  const [b, l, r] = [base.map(key), local.map(key), remote.map(key)];
  const inLocal = matches(b, l);
  const inRemote = matches(b, r);
  const out: T[] = [];
  let i = 0;
  let j = 0;
  let k = 0;
  const settle = (o: number, lj: number, rk: number): boolean => {
    const baseChunk = b.slice(i, o).join('\u0000');
    const localChunk = l.slice(j, lj).join('\u0000');
    const remoteChunk = r.slice(k, rk).join('\u0000');
    if (localChunk === baseChunk) out.push(...remote.slice(k, rk));
    else if (remoteChunk === baseChunk || localChunk === remoteChunk)
      out.push(...local.slice(j, lj));
    else return false;
    return true;
  };
  for (let o = 0; o < b.length; o++) {
    const lj = inLocal[o];
    const rk = inRemote[o];
    if (lj === undefined || rk === undefined || lj < j || rk < k) continue;
    if (!settle(o, lj, rk)) return null;
    out.push(local[lj]!);
    i = o + 1;
    j = lj + 1;
    k = rk + 1;
  }
  return settle(b.length, l.length, r.length) ? out : null;
}

function mergeText(base: string, local: string, remote: string): string | null {
  if (![base, local, remote].some((v) => v.includes('\n'))) return null;
  const merged = mergeSequence(base.split('\n'), local.split('\n'), remote.split('\n'));
  return merged ? merged.join('\n') : null;
}

function keyed(values: readonly Json[]): Map<string, Json> | null {
  const map = new Map<string, Json>();
  for (const value of values) {
    if (!isRecord(value) || typeof value['id'] !== 'string' || map.has(value['id'])) return null;
    map.set(value['id'], value);
  }
  return map;
}

function mergeKeyed(base: Json[], local: Json[], remote: Json[]): Json[] | null {
  const [b, l, r] = [keyed(base), keyed(local), keyed(remote)];
  if (!b || !l || !r) return null;
  const result = new Map<string, Json>();
  for (const id of new Set([...l.keys(), ...r.keys(), ...b.keys()])) {
    const merged = mergeValue(b.get(id), l.get(id), r.get(id));
    if (merged === CONFLICT) return null;
    if (merged !== undefined) result.set(id, merged);
  }
  const order = mergeSequence([...b.keys()], [...l.keys()], [...r.keys()]) ?? [
    ...l.keys(),
    ...[...r.keys()].filter((id) => !l.has(id)),
  ];
  return order.filter((id) => result.has(id)).map((id) => result.get(id));
}

const CONFLICT = Symbol('conflict');

function mergeRow(base: Json, local: Json, remote: Json): Json | typeof CONFLICT {
  if (
    Array.isArray(base) &&
    Array.isArray(local) &&
    Array.isArray(remote) &&
    base.length === local.length &&
    base.length === remote.length
  ) {
    const cells = base.map((cell, index) => mergeValue(cell, local[index], remote[index]));
    return cells.includes(CONFLICT) ? CONFLICT : cells;
  }
  return mergeValue(base, local, remote);
}

function mergeValue(base: Json, local: Json, remote: Json): Json | typeof CONFLICT {
  if (same(local, remote)) return local;
  if (same(base, local)) return remote;
  if (same(base, remote)) return local;
  if (typeof base === 'string' && typeof local === 'string' && typeof remote === 'string')
    return mergeText(base, local, remote) ?? CONFLICT;
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    const byId = mergeKeyed(base, local, remote);
    if (byId) return byId;
    if (
      base.length === local.length &&
      base.length === remote.length &&
      base.every(Array.isArray)
    ) {
      const rows = base.map((row, index) => mergeRow(row, local[index], remote[index]));
      return rows.includes(CONFLICT) ? CONFLICT : rows;
    }
    return mergeSequence(base, local, remote) ?? CONFLICT;
  }
  if (isRecord(base) && isRecord(local) && isRecord(remote)) {
    const out: Record<string, Json> = {};
    for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const merged = mergeValue(base[key], local[key], remote[key]);
      if (merged === CONFLICT) return CONFLICT;
      if (merged !== undefined) out[key] = merged;
    }
    return out;
  }
  return CONFLICT;
}

export function mergeBlocks(base: Block, local: Block, remote: Block): Block | null {
  if (base.id !== local.id || local.id !== remote.id) return null;
  if (local.deletedAt !== null || remote.deletedAt !== null) return null;
  if (local.content.kind !== remote.content.kind || base.content.kind !== local.content.kind)
    return null;
  const strip = ({ updatedAt: _updated, ...rest }: Block) => rest;
  const merged = mergeValue(strip(base), strip(local), strip(remote));
  if (merged === CONFLICT || !isRecord(merged)) return null;
  return {
    ...(merged as Omit<Block, 'updatedAt'>),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
}

export function mergeFields(
  base: Block | null,
  local: Block,
  incoming: Block,
  shared: BlockContent,
  preferIncoming: boolean,
): Block {
  const fields = (b: object | null, l: object, r: object) => {
    const out: Record<string, Json> = {};
    const [bv, lv, rv] = [b, l, r] as (Record<string, Json> | null)[];
    for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const [was, mine, theirs] = [bv?.[key], lv![key], rv![key]];
      const value = same(mine, theirs)
        ? mine
        : bv && same(was, mine)
          ? theirs
          : bv && same(was, theirs)
            ? mine
            : preferIncoming
              ? theirs
              : mine;
      if (value !== undefined) out[key] = value;
    }
    return out;
  };
  const content = fields(base?.content ?? null, local.content, incoming.content);
  if (shared.kind === 'text') content['doc'] = shared.doc;
  if (shared.kind === 'code') content['source'] = shared.source;
  if (shared.kind === 'checklist') {
    content['title'] = shared.title;
    content['items'] = shared.items;
  }
  if (shared.kind === 'table') content['rows'] = shared.rows;
  return {
    ...(fields(base, local, incoming) as unknown as Block),
    content: content as unknown as BlockContent,
    updatedAt: Math.max(local.updatedAt, incoming.updatedAt),
  };
}
