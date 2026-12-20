import { beforeEach } from 'vitest';
import { useI18nStore } from '../../../i18n';
beforeEach(() => useI18nStore.setState({ locale: 'pt-BR' }));
import { availableOperations, runOperation } from '../../transform/operations';
import { expect, it, vi } from 'vitest';
import { makeBlock } from '@omnory/test-fixtures';
import type { AppServices } from '../../../app/services';
import { miniAppDocumentSchema } from '@omnory/domain';
import { createMiniApp, miniAppSession } from './engine';
it('rejects stale app writes, locked documents and closed workspaces', () => {
  const block = makeBlock(createMiniApp('form', 'App'));
  let closed = false;
  const commands = { updateContent: vi.fn() };
  const services = {
    get isClosed() {
      return closed;
    },
    store: { getState: () => ({ blocks: new Map([[block.id, block]]) }) },
    commands,
  } as unknown as AppServices;
  const sdk = miniAppSession(services, block.id);
  const doc = miniAppDocumentSchema.parse({ rows: [{ value: 1 }] });
  const previous = sdk.read().source;
  sdk.commit(previous, doc);
  expect(commands.updateContent).toHaveBeenCalledTimes(1);
  if (block.content.kind !== 'code') throw new Error('fixture');
  block.content = { ...block.content, source: '{}' };
  expect(() => sdk.commit(previous, doc)).toThrow('mudou');
  block.locked = true;
  expect(() => sdk.commit('{}', doc)).toThrow('bloqueado');
  closed = true;
  expect(() => sdk.read()).toThrow('fechado');
});

it('prevents generic text transformations from corrupting an app document', () => {
  const block = makeBlock(createMiniApp('calculator', 'Conta'));
  expect(availableOperations(block)).toEqual([]);
  expect(runOperation('upper', block, 'pt-BR', null).type).toBe('error');
});
