import type { BlockId, DocumentSnapshot } from '@omnory/domain';
import { blockChange, connectorChange, placementChange } from './changes';
import type { PersistenceCoordinator } from './persistence';
import type { VaultRepository, VaultRestoreBatch } from './ports';
import type { DocumentStore } from './store';

export async function persistCreation(
  deps: { store: DocumentStore; repository: VaultRepository; persistence: PersistenceCoordinator },
  snapshot: DocumentSnapshot,
  assets: VaultRestoreBatch['assets'],
  signal?: AbortSignal,
): Promise<BlockId[]> {
  signal?.throwIfAborted();
  await deps.persistence.requireSaved();
  signal?.throwIfAborted();
  await deps.repository.restore({ replace: false, snapshot, assets, revisions: [], meta: {} });
  signal?.throwIfAborted();
  deps.store.commit(
    'transform',
    [
      ...snapshot.blocks.map((block) => blockChange(null, block)),
      ...snapshot.placements.map((placement) => placementChange(null, placement)),
      ...snapshot.connectors.map((connector) => connectorChange(null, connector)),
    ],
    { restored: true },
  );
  return snapshot.blocks.map((block) => block.id);
}
