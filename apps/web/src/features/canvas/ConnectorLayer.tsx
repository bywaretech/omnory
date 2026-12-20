import type { Connector, ConnectorId } from '@omnory/domain';
import { arrowHead, connectorPath, pathData } from '@omnory/workspace';
import { memo, useMemo } from 'react';
import { useDoc } from '../../app/services';
import { useUi } from '../../state/ui';
import { useRemoteRect } from '../presence/useRemoteRect';
import type { DraftConnector } from './gestures';

const ConnectorPath = memo(function ConnectorPath({ connector }: { connector: Connector }) {
  const from = useRemoteRect(
    useDoc((s) =>
      s.blocks.get(connector.from)?.deletedAt === null
        ? s.placements.get(connector.from)
        : undefined,
    ),
  );
  const to = useRemoteRect(
    useDoc((s) =>
      s.blocks.get(connector.to)?.deletedAt === null ? s.placements.get(connector.to) : undefined,
    ),
  );
  const selected = useUi((s) => s.selectedConnector === connector.id);
  const geometry = useMemo(() => (from && to ? connectorPath(from, to) : null), [from, to]);
  if (!geometry) return null;
  const d = pathData(geometry);
  return (
    <g className="connector" data-connector-id={connector.id} data-selected={selected || undefined}>
      <path className="connector-hit" d={d} />
      <path className="connector-line" d={d} />
      {connector.end === 'arrow' && <path className="connector-line" d={arrowHead(geometry)} />}
    </g>
  );
});

export function ConnectorLayer({ draft }: { draft: DraftConnector | null }) {
  const connectors = useDoc((s) => s.connectors);
  const draftFrom = useDoc((s) => (draft ? s.placements.get(draft.from) : undefined));
  const draftTo = useDoc((s) => (draft?.target ? s.placements.get(draft.target) : undefined));
  const list = useMemo(() => [...connectors.values()], [connectors]);
  const draftGeometry = draft && draftFrom ? connectorPath(draftFrom, draftTo ?? draft.to) : null;
  return (
    <svg className="connectors" aria-hidden="true">
      {list.map((connector) => (
        <ConnectorPath key={connector.id as ConnectorId} connector={connector} />
      ))}
      {draftGeometry && (
        <g className="connector" data-draft="true">
          <path className="connector-line" d={pathData(draftGeometry)} />
          <path className="connector-line" d={arrowHead(draftGeometry)} />
        </g>
      )}
    </svg>
  );
}
