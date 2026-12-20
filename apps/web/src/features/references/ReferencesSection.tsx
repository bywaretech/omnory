import { contentTitle, type AssetId, type Block, type BlockId } from '@omnory/domain';
import { Button, IconButton } from '@omnory/ui';
import { ArrowUpRight, Link2, Unlink, Crosshair } from 'lucide-react';
import { useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { formatBytes, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';
import { useAssetUrl } from '../blocks/useAssetUrl';

function ReferenceThumb({ assetId, kind }: { assetId: AssetId; kind: Block['content']['kind'] }) {
  const { url } = useAssetUrl(assetId);
  return url ? (
    <img className="reference-thumb-img" src={url} alt="" draggable={false} />
  ) : (
    <KindIcon kind={kind} size={14} />
  );
}

function ReferenceRow({
  id,
  source,
  incoming,
  editable,
  blocks,
  onRemove,
}: {
  id: BlockId;
  source: BlockId;
  incoming: boolean;
  editable: boolean;
  blocks: ReadonlyMap<BlockId, Block>;
  onRemove: (source: BlockId, target: BlockId) => void;
}) {
  const t = useT(),
    actions = useActions();
  const block = blocks.get(id),
    missing = !block,
    trashed = block?.deletedAt !== null;
  const title = block
    ? contentTitle(block.content).slice(0, 160) || t(`kinds.${block.content.kind}`)
    : t('references.missing');
  const thumbAsset =
    block?.content.kind === 'image'
      ? block.content.assetId
      : block?.content.kind === 'file'
        ? block.content.preview
        : null;
  const detail = missing
    ? id
    : trashed
      ? t('references.trashed')
      : block!.content.kind === 'file'
        ? `${formatBytes(t.locale, block!.content.size)}${
            block!.content.pdf?.pages
              ? ` · ${t('block.pages', { count: block!.content.pdf.pages })}`
              : ''
          }`
        : block!.content.kind === 'image'
          ? `${block!.content.width}×${block!.content.height}`
          : t(`kinds.${block!.content.kind}`);
  return (
    <li className="reference-row" data-target-id={id}>
      <span
        className="reference-icon"
        data-thumb={thumbAsset ? true : undefined}
        aria-hidden="true"
      >
        {block ? (
          thumbAsset ? (
            <ReferenceThumb assetId={thumbAsset} kind={block.content.kind} />
          ) : (
            <KindIcon kind={block.content.kind} size={14} />
          )
        ) : (
          <Link2 size={14} />
        )}
      </span>
      <button
        className="reference-open"
        disabled={missing}
        title={id}
        aria-label={t(incoming ? 'references.openSource' : 'references.openTarget', { title })}
        onClick={() => useUi.getState().openDialog({ type: 'focus', id })}
      >
        <span>{title}</span>
        <small>{detail}</small>
      </button>
      {!missing && (
        <IconButton
          size="sm"
          label={t('references.reveal', { title })}
          icon={<Crosshair size={13} />}
          disabled={trashed}
          onClick={() => {
            useUi.getState().closeDialog();
            actions.reveal(id);
          }}
        />
      )}
      {!incoming && (
        <IconButton
          size="sm"
          label={t('references.remove', { title })}
          icon={<Unlink size={13} />}
          disabled={!editable}
          onClick={() => onRemove(source, id)}
        />
      )}
      {incoming && <ArrowUpRight size={12} aria-hidden="true" />}
    </li>
  );
}
export function ReferencesSection({
  block,
  surface = 'inspector',
}: {
  block: Block;
  surface?: 'inspector' | 'focus';
}) {
  const t = useT(),
    services = useServices();
  const blocks = useDoc((s) => s.blocks);
  const root = useRef<HTMLElement>(null);
  const remove = (source: BlockId, target: BlockId) => {
    if (services.commands.removeReference(source, target))
      requestAnimationFrame(() =>
        root.current
          ?.querySelector<HTMLButtonElement>('[data-add-reference]')
          ?.focus({ preventScroll: true }),
      );
  };
  const [outLimit, setOutLimit] = useState(20),
    [inLimit, setInLimit] = useState(20);
  const outgoing = block.references ?? [];
  const incoming = [...services.references.backlinks(block.id)];
  const editable = !block.locked && block.deletedAt === null;
  return (
    <section
      ref={root}
      className="inspector-section references-section"
      aria-label={t('references.title')}
    >
      <div className="references-heading">
        <h3>{t('references.outgoing', { count: outgoing.length })}</h3>
        <Button
          size="sm"
          data-add-reference
          icon={<Link2 size={13} />}
          disabled={!editable}
          onClick={() =>
            useUi
              .getState()
              .openDialog({ type: 'reference', id: block.id, returnFocus: surface === 'focus' })
          }
        >
          {t('references.add')}
        </Button>
      </div>
      {!editable && (
        <p className="inspector-hint">
          {t(block.locked ? 'references.locked' : 'references.readonly')}
        </p>
      )}
      {outgoing.length ? (
        <ul className="reference-list">
          {outgoing.slice(0, outLimit).map((id) => (
            <ReferenceRow
              key={id}
              id={id}
              source={block.id}
              incoming={false}
              editable={editable}
              blocks={blocks}
              onRemove={remove}
            />
          ))}
        </ul>
      ) : (
        <p className="inspector-hint">{t('references.noOutgoing')}</p>
      )}
      {outgoing.length > outLimit && (
        <Button size="sm" onClick={() => setOutLimit((v) => v + 20)}>
          {t('references.more')}
        </Button>
      )}
      <h3>{t('references.incoming', { count: incoming.length })}</h3>
      {incoming.length ? (
        <ul className="reference-list">
          {incoming.slice(0, inLimit).map((id) => (
            <ReferenceRow
              key={id}
              id={id}
              source={block.id}
              incoming
              editable={false}
              blocks={blocks}
              onRemove={remove}
            />
          ))}
        </ul>
      ) : (
        <p className="inspector-hint">{t('references.noIncoming')}</p>
      )}
      {incoming.length > inLimit && (
        <Button size="sm" onClick={() => setInLimit((v) => v + 20)}>
          {t('references.more')}
        </Button>
      )}
    </section>
  );
}
