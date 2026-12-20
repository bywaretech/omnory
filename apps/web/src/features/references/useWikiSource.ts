import { type BlockId, contentTitle, docFromPlainText } from '@omnory/domain';
import type { RichViewHandlers, WikiSource } from '@omnory/editors';
import { normalizeText } from '@omnory/search';
import { useMemo } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

function useOpenBlock() {
  const actions = useActions();
  return useMemo(
    () => (id: string) => {
      const ui = useUi.getState();
      if (ui.dialog?.type === 'focus') {
        ui.openDialog({ type: 'focus', id: id as BlockId });
        return;
      }
      actions.stopEditing();
      actions.reveal(id as BlockId);
    },
    [actions],
  );
}

export function useWikiHandlers(): Pick<RichViewHandlers, 'onOpenBlock' | 'resolveBlock'> {
  const services = useServices();
  const open = useOpenBlock();
  return useMemo(
    () => ({
      onOpenBlock: open,
      resolveBlock: (id: string) => {
        const block = services.store.getState().blocks.get(id as BlockId);
        if (!block || block.deletedAt !== null) return null;
        return contentTitle(block.content) || null;
      },
    }),
    [services, open],
  );
}

export function useWikiSource(selfId: BlockId): WikiSource {
  const services = useServices();
  const actions = useActions();
  const t = useT();
  const open = useOpenBlock();
  return useMemo<WikiSource>(
    () => ({
      search: (query) => {
        const needle = normalizeText(query.trim());
        const out: { id: string; label: string; kind: string; score: number; at: number }[] = [];
        for (const block of services.store.getState().blocks.values()) {
          if (block.id === selfId || block.deletedAt !== null) continue;
          if (block.content.kind === 'frame' || block.content.kind === 'ink') continue;
          const label = contentTitle(block.content).trim();
          if (!label) continue;
          const hay = normalizeText(label);
          const index = needle ? hay.indexOf(needle) : 0;
          if (index < 0) continue;
          out.push({
            id: block.id,
            label: label.slice(0, 120),
            kind: block.content.kind,
            score: index === 0 ? 0 : 1,
            at: block.updatedAt,
          });
        }
        return out
          .sort((a, b) => a.score - b.score || b.at - a.at)
          .slice(0, 8)
          .map(({ id, label, kind }) => ({ id, label, kind }));
      },
      create: (title) => {
        const self = services.store.getState().placements.get(selfId);
        const at = self ? { x: self.x + self.w + 48, y: self.y } : undefined;
        const id = services.commands.create(
          { content: { kind: 'text', doc: docFromPlainText(title.slice(0, 200)) } },
          { anchor: at ?? actions.viewportCenter(), avoidCollisions: true },
          'create',
        );
        return id;
      },
      open,
      labels: {
        heading: t('daily.wiki.searching'),
        empty: t('daily.wiki.none'),
        create: (title) => t('daily.wiki.create', { title: title.slice(0, 60) }),
      },
    }),
    [services, actions, selfId, open, t],
  );
}
