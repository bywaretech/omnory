import { useI18nStore } from '../../i18n';
import { tr } from '../../app/tr';
import { miniAppDocumentSchema, type BlockId, type MiniAppDocument } from '@omnory/domain';
import { Lock, TriangleAlert, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDoc, useServices } from '../../app/services';
import { APPS } from './apps/registry';
import { MiniAppPreview } from './preview/miniapp-preview';
import { miniAppSession } from './runtime/engine';
import { exportMiniApp } from './runtime/exports';

function parse(source: string) {
  try {
    return miniAppDocumentSchema.safeParse(JSON.parse(source));
  } catch {
    return miniAppDocumentSchema.safeParse(null);
  }
}

export function MiniAppSurface({ id, editing }: { id: BlockId; editing: boolean }) {
  useI18nStore((state) => state.locale);
  const services = useServices();
  const block = useDoc((s) => s.blocks.get(id));
  const [error, setError] = useState('');
  const session = useMemo(() => miniAppSession(services, id), [services, id]);
  const content = block?.content.kind === 'code' ? block.content : null;
  const parsed = useMemo(() => (content?.miniApp ? parse(content.source) : null), [content]);
  if (!block || !content?.miniApp || !parsed) return null;
  const meta = content.miniApp;
  if (meta.schemaVersion !== 1)
    return (
      <p role="alert" className="ma-fatal">
        {tr('tools.thisAppRequiresANewerVersionOfOmnoryThe')}
      </p>
    );
  if (!parsed.success)
    return (
      <p role="alert" className="ma-fatal">
        {tr('tools.thisAppContainsInvalidDataExportTheOriginalTo')}
      </p>
    );
  const doc = parsed.data;
  if (!editing) return <MiniAppPreview id={id} meta={meta} doc={doc} />;
  const App = APPS[meta.id];
  const save = (patch: Partial<MiniAppDocument>) => {
    try {
      session.commit(content.source, { ...doc, ...patch });
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="miniapp-surface" data-app={meta.id}>
      {block.locked && (
        <p className="ma-banner" role="status">
          <Lock size={14} aria-hidden="true" />{' '}
          {tr('tools.thisAppIsLockedForEditingUnlockItsBlock')}
        </p>
      )}
      {error && (
        <p className="ma-banner" data-tone="error" role="alert">
          <TriangleAlert size={14} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" aria-label={tr('tools.dismissNotice')} onClick={() => setError('')}>
            <X size={14} aria-hidden="true" />
          </button>
        </p>
      )}
      {App ? (
        <App
          id={id}
          meta={meta}
          doc={doc}
          disabled={block.locked}
          save={save}
          report={setError}
          exportDocument={async () => {
            try {
              await services.platform.saveFile(exportMiniApp(meta, doc));
            } catch (e) {
              setError(e instanceof Error ? e.message : tr('tools.exportFailed'));
            }
          }}
        />
      ) : (
        <p role="alert" className="ma-fatal">
          {tr('tools.thisAppTypeIsNotSupportedInThisVersion')}
        </p>
      )}
    </div>
  );
}
