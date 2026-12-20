import { useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { useT } from '../../i18n';
import type { BlockProps } from './BlockContent';

export function FrameBlock({ block, editing, surface }: BlockProps<'frame'>) {
  const t = useT();
  const actions = useActions();
  const services = useServices();
  const [draft, setDraft] = useState(block.content.title);
  const cancelled = useRef(false);
  const count = useDoc(() => services.commands.frameContents(block.id).length);
  const title = block.content.title || t('daily.frame.untitled');

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      actions.stopEditing();
      return;
    }
    const next = draft.trim().slice(0, 200);
    if (next !== block.content.title)
      actions.updateContent(block.id, { kind: 'frame', title: next });
    actions.stopEditing();
  };

  if (surface !== 'canvas') {
    return (
      <div className="block-body frame-summary">
        <strong>{title}</strong>
        <span className="muted">{t('daily.frame.items', { count })}</span>
      </div>
    );
  }

  return (
    <div className="frame-body">
      <div className="frame-header">
        {editing ? (
          <input
            className="frame-title-input"
            autoFocus
            value={draft}
            maxLength={200}
            aria-label={t('daily.frame.titleLabel')}
            placeholder={t('daily.frame.untitled')}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') {
                  cancelled.current = true;
                  setDraft(block.content.title);
                }
                e.currentTarget.blur();
              }
            }}
          />
        ) : (
          <span className="frame-title">{title}</span>
        )}
        <span className="frame-count">{count}</span>
      </div>
    </div>
  );
}
