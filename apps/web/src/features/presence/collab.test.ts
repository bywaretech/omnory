import { createCollabCodec } from '@omnory/editors/collab';
import { type Block, newBlockId, type RichNode } from '@omnory/domain';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { CollabDocs } from '@omnory/sync';

const paragraph = (text: string): RichNode => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

const note = (id: ReturnType<typeof newBlockId>, ...lines: string[]): Block => ({
  id,
  content: { kind: 'text', doc: { type: 'doc', content: lines.map(paragraph) } },
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
  locked: false,
  color: null,
});

const text = (block: Block) =>
  block.content.kind === 'text'
    ? (block.content.doc.content ?? [])
        .map((p) => (p.content ?? []).map((n) => n.text ?? '').join(''))
        .join('\n')
    : block.content.kind === 'code'
      ? block.content.source
      : '';

const device = () => new CollabDocs(createCollabCodec(), async () => undefined);

function edit(docs: CollabDocs, before: Block, ...lines: string[]): Block {
  const after = note(before.id, ...lines);
  docs.follow(before, after, false);
  return after;
}

const receive = (docs: CollabDocs, local: Block, incoming: Block, from: CollabDocs): Block => {
  const content = docs.receive({
    local,
    incoming,
    record: from.record(incoming)!,
    pending: true,
    newer: true,
    base: null,
  });
  expect(content).not.toBeNull();
  return { ...local, content: content! };
};

describe('shared documents', () => {
  it('seeds identical content into identical structures on every device', () => {
    const block = note(newBlockId(), 'Primeira linha', 'Segunda linha');
    const a = device().record(block)!;
    const b = device().record(block)!;
    expect(a).toEqual(b);
  });

  it('keeps both writers when they type in the same paragraph', () => {
    const base = note(newBlockId(), 'Reunião de quinta');
    const a = device();
    const b = device();
    const fromA = edit(a, base, 'Pauta: Reunião de quinta');
    const fromB = edit(b, base, 'Reunião de quinta às 15h');
    const onB = receive(b, fromB, fromA, a);
    const onA = receive(a, fromA, fromB, b);
    expect(text(onA)).toBe('Pauta: Reunião de quinta às 15h');
    expect(text(onB)).toBe(text(onA));
  });

  it('keeps new lines written by each side', () => {
    const base = note(newBlockId(), 'Lista');
    const a = device();
    const b = device();
    const fromA = edit(a, base, 'Lista', 'do dono');
    const fromB = edit(b, base, 'Lista', 'do colaborador');
    const merged = text(receive(a, fromA, fromB, b));
    expect(merged).toContain('do dono');
    expect(merged).toContain('do colaborador');
    expect(merged.match(/Lista/g)).toHaveLength(1);
  });

  it('applies live updates to a device that only has the same content', () => {
    const base = note(newBlockId(), 'Olá');
    const a = device();
    const b = device();
    let sent: { lineage: string; updates: Uint8Array[] } = { lineage: '', updates: [] };
    a.onUpdate((_id, lineage, update) => {
      sent = { lineage, updates: [...sent.updates, update] };
    });
    edit(a, base, 'Olá, mundo');
    const content = b.applyLive(base, sent.lineage, Y.mergeUpdates(sent.updates));
    expect(text({ ...base, content: content! })).toBe('Olá, mundo');
  });

  it('ignores a live update that belongs to another history', () => {
    const a = device();
    const b = device();
    const id = newBlockId();
    const handle = a.open(note(id, 'um'))!;
    expect(b.applyLive(note(id, 'outro'), handle.lineage, Y.encodeStateAsUpdate(handle.doc))).toBe(
      null,
    );
  });

  it('survives a reload without duplicating text', async () => {
    const saved: Record<string, { l: string; s: string }> = {};
    const base = note(newBlockId(), 'Antes');
    const first = new CollabDocs(createCollabCodec(), async (records) => {
      Object.assign(saved, records);
    });
    const after = edit(first, base, 'Antes e depois');
    await first.flush();
    const second = device();
    second.load(Object.entries(saved));
    const other = device();
    const theirs = edit(other, base, 'Começo. Antes');
    expect(text(receive(second, after, theirs, other))).toBe('Começo. Antes e depois');
  });

  it('merges code written at both ends', () => {
    const id = newBlockId();
    const code = (source: string): Block => ({
      ...note(id),
      content: { kind: 'code', language: 'js', source, lineNumbers: true, filename: null },
    });
    const base = code('const a = 1;\n');
    const a = device();
    const b = device();
    const fromA = code('// topo\nconst a = 1;\n');
    const fromB = code('const a = 1;\nconst b = 2;\n');
    a.follow(base, fromA, false);
    b.follow(base, fromB, false);
    expect(text(receive(a, fromA, fromB, b))).toBe('// topo\nconst a = 1;\nconst b = 2;\n');
  });

  it('keeps rich formatting, tables and task lists through the shared form', () => {
    const codec = createCollabCodec();
    const doc: RichNode = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Título' }] },
        {
          type: 'taskList',
          content: [{ type: 'taskItem', attrs: { checked: true }, content: [paragraph('feito')] }],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [{ type: 'tableCell', content: [paragraph('célula')] }],
            },
          ],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'negrito', marks: [{ type: 'bold' }] }],
        },
      ],
    };
    const content = { kind: 'text' as const, doc };
    const shared = new Y.Doc();
    codec.write(shared, content, null);
    expect(codec.fingerprint(codec.read(shared, content))).toBe(codec.fingerprint(content));
  });
});
