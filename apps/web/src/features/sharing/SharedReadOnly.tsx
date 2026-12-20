import { assetIdsOf, contentTitle, contentToPlainText, type Block } from '@omnory/domain';
import { Button, Callout } from '@omnory/ui';
import { useState } from 'react';
import { useDoc, useServices, useVaultSettings } from '../../app/services';
import { Dialogs } from '../../app/Dialogs';
import { WorkspaceSwitcher } from '../chrome/WorkspaceSwitcher';
import { useSyncStatus } from '../sync/SyncPanel';
import { PresenceStack } from '../presence/PresenceStack';
import { useT } from '../../i18n';
import { ImageBlock, InkBlock } from '../blocks/MediaBlocks';
import { sharingError } from './useSharing';
export default function SharedReadOnly() {
  const t = useT(),
    services = useServices(),
    settings = useVaultSettings(),
    status = useSyncStatus();
  const blocks = useDoc((s) => s.blocks);
  const [search, setSearch] = useState(''),
    [error, setError] = useState('');
  const visible = [...blocks.values()].filter(
    (b) =>
      !b.deletedAt &&
      (contentTitle(b.content) + ' ' + contentToPlainText(b.content))
        .toLocaleLowerCase()
        .includes(search.toLocaleLowerCase()),
  );
  return (
    <div className="shared-reader">
      <header>
        <WorkspaceSwitcher currentName={settings.spaceName} />
        <span>{t('sharing.viewer')}</span>
        <PresenceStack canJump={false} />
      </header>
      <main>
        <h1>{settings.spaceName || t('sharing.sharedWorkspace')}</h1>
        <p className="ui-hint">{t('sharing.readerHint')}</p>
        {status?.phase === 'blocked' || status?.phase === 'error' ? (
          <Callout tone="warning">{t('sharing.connectionLost')}</Callout>
        ) : (
          <span role="status" className="ui-hint">
            {status?.phase === 'syncing' ? t('sync.syncing') : t('sharing.reading')}
          </span>
        )}
        <label className="ui-field">
          <span className="ui-label">{t('sharing.search')}</span>
          <input
            className="ui-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="shared-reader-blocks">
          {visible.map((b: Block) => (
            <article key={b.id}>
              <h2>{contentTitle(b.content) || t(`kinds.${b.content.kind}`)}</h2>
              {b.content.kind === 'image' ? (
                <ImageBlock
                  block={{ ...b, content: b.content }}
                  editing={false}
                  surface="preview"
                />
              ) : b.content.kind === 'ink' ? (
                <InkBlock block={{ ...b, content: b.content }} editing={false} surface="preview" />
              ) : (
                <pre>{contentToPlainText(b.content)}</pre>
              )}
              {assetIdsOf(b.content).map((id) => (
                <Button
                  size="sm"
                  key={id}
                  onClick={async () => {
                    try {
                      const meta = await services.repository.getAssetMeta(id),
                        blob = await services.repository.getAsset(id);
                      if (meta && blob)
                        await services.platform.saveFile({
                          suggestedName: meta.name,
                          mime: meta.mime,
                          data: new Uint8Array(await blob.arrayBuffer()),
                        });
                    } catch (e) {
                      setError(sharingError(t, e));
                    }
                  }}
                >
                  {t('sharing.download')}
                </Button>
              ))}
            </article>
          ))}
        </div>
        {!visible.length && <p>{t('sharing.readerEmpty')}</p>}
        {error && (
          <span className="ui-error" role="alert">
            {error}
          </span>
        )}
      </main>
      <Dialogs />
    </div>
  );
}
