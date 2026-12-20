import { inspectXml } from './xml-structure';
import { isAlias, isMap, isScalar, isSeq, parseDocument } from 'yaml';

export type StructureFormat = 'json' | 'xml' | 'yaml';
export interface StructureNode {
  label: string;
  value: string;
  kind:
    | 'object'
    | 'array'
    | 'element'
    | 'attribute'
    | 'text'
    | 'string'
    | 'number'
    | 'boolean'
    | 'null'
    | 'alias';
  children?: StructureNode[];
}
export type StructureResult =
  | { ok: true; root: StructureNode; formatted: string }
  | { ok: false; reason: 'syntax' | 'limit' | 'entities'; message: string; line: number | null };
export const STRUCTURE_LIMITS = { characters: 256_000, nodes: 5000, depth: 48 } as const;
class StructureFailure extends Error {
  constructor(
    readonly reason: 'syntax' | 'limit' | 'entities',
    message: string,
  ) {
    super(message);
  }
}
export function inspectStructure(source: string, format: StructureFormat): StructureResult {
  let count = 0;
  const budget = (depth: number) => {
    if (++count > STRUCTURE_LIMITS.nodes || depth > STRUCTURE_LIMITS.depth)
      throw new StructureFailure('limit', 'structure limits');
  };
  const scalar = (label: string, value: unknown): StructureNode => ({
    label,
    value: value === null || value === undefined ? 'null' : String(value),
    kind:
      value == null
        ? 'null'
        : typeof value === 'number'
          ? 'number'
          : typeof value === 'boolean'
            ? 'boolean'
            : 'string',
  });
  try {
    if (source.length > STRUCTURE_LIMITS.characters)
      throw new StructureFailure('limit', 'source limit');
    if (format === 'json') {
      const value: unknown = JSON.parse(source);
      const build = (value: unknown, label: string, depth: number): StructureNode => {
        budget(depth);
        if (value === null || typeof value !== 'object') return scalar(label, value);
        const entries = Array.isArray(value)
          ? value.map((v, i) => [String(i), v] as const)
          : Object.entries(value);
        return {
          label,
          value: String(entries.length),
          kind: Array.isArray(value) ? 'array' : 'object',
          children: entries.map(([k, v]) => build(v, k, depth + 1)),
        };
      };
      return { ok: true, root: build(value, '$', 0), formatted: JSON.stringify(value, null, 2) };
    }
    if (format === 'yaml') {
      const doc = parseDocument(source, {
        schema: 'core',
        resolveKnownTags: false,
        strict: true,
        uniqueKeys: true,
        prettyErrors: false,
      });
      const issue = doc.errors[0] ?? doc.warnings[0];
      if (issue)
        return {
          ok: false,
          reason: 'syntax',
          message: issue.message.slice(0, 200),
          line: issue.pos ? source.slice(0, issue.pos[0]).split('\n').length : null,
        };
      const keyLabel = (key: unknown) =>
        isScalar(key) ? String(key.value) : isAlias(key) ? `*${key.source}` : '?';
      const build = (node: unknown, label: string, depth: number): StructureNode => {
        budget(depth);
        if (isAlias(node)) {
          if (!node.resolve(doc))
            throw new StructureFailure('syntax', `Unresolved alias: ${node.source}`);
          return { label, value: `*${node.source}`, kind: 'alias' };
        }
        const anchor =
          node && typeof node === 'object' && 'anchor' in node && node.anchor
            ? ` &${String(node.anchor)}`
            : '';
        if (isMap(node))
          return {
            label: label + anchor,
            value: String(node.items.length),
            kind: 'object',
            children: node.items.map((p, i) => {
              if (isScalar(p.key)) return build(p.value, keyLabel(p.key), depth + 1);
              budget(depth + 1);
              return {
                label: `?${i}`,
                value: '2',
                kind: 'object' as const,
                children: [build(p.key, '?', depth + 2), build(p.value, ':', depth + 2)],
              };
            }),
          };
        if (isSeq(node))
          return {
            label: label + anchor,
            value: String(node.items.length),
            kind: 'array',
            children: node.items.map((v, i) => build(v, String(i), depth + 1)),
          };
        return scalar(label + anchor, isScalar(node) ? node.value : null);
      };
      const root = build(doc.contents, '$', 0);
      return { ok: true, root, formatted: doc.toString({ indent: 2, lineWidth: 0 }) };
    }
    const xml = inspectXml(source, budget, () => {
      throw new StructureFailure('entities', 'entities-disabled');
    });
    return { ok: true, ...xml };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof StructureFailure ? error.reason : 'syntax',
      message: error instanceof Error ? error.message.slice(0, 200) : 'invalid',
      line: null,
    };
  }
}
