import { IconButton, MenuButton } from '@omnory/ui';
import { Bookmark, Map as MapIcon, Maximize, Minus, Plus, Undo2 } from 'lucide-react';
import { useActions } from '../../app/ActionsContext';
import { useVaultSettings } from '../../app/services';
import { useT } from '../../i18n';
import { cameraStore, useCamera } from '../../state/camera';
import { usePrefs } from '../../state/prefs';
import { Minimap } from './Minimap';

export function ZoomControls() {
  const t = useT();
  const actions = useActions();
  const zoom = useCamera((c) => Math.round(c.zoom * 100));
  const minimap = usePrefs((s) => s.minimap);
  const settings = useVaultSettings();
  return (
    <div className="viewport-hud" data-minimap={minimap || undefined} data-stop-canvas>
      {minimap && <Minimap />}
      <div className="zoom-controls" role="group" aria-label={t('zoom.level')}>
        <IconButton
          label={t('zoom.out')}
          shortcut="mod+-"
          icon={<Minus size={14} />}
          size="sm"
          onClick={() => actions.zoomBy(1 / 1.25)}
        />
        <MenuButton
          label={t('zoom.level')}
          entries={() => [
            {
              id: 'fit',
              label: t('zoom.fit'),
              icon: <Maximize size={15} />,
              shortcut: 'mod+0',
              onSelect: actions.fitAll,
            },
            {
              id: 'fitSel',
              label: t('zoom.fitSelection'),
              shortcut: 'f',
              onSelect: actions.fitSelection,
              disabled: actions.selectedIds().length === 0,
            },
            {
              id: 'back',
              label: t('zoom.back'),
              icon: <Undo2 size={15} />,
              shortcut: 'mod+[',
              onSelect: () => cameraStore.back(),
              disabled: !cameraStore.canGoBack,
            },
            { id: 'sep', separator: true },
            { id: '50', label: '50%', onSelect: () => actions.zoomTo(0.5) },
            { id: '100', label: '100%', shortcut: 'mod+1', onSelect: () => actions.zoomTo(1) },
            { id: '200', label: '200%', onSelect: () => actions.zoomTo(2) },
            { id: 'sep2', separator: true },
            {
              id: 'bookmark',
              label: t('zoom.bookmark'),
              icon: <Bookmark size={15} />,
              onSelect: actions.saveBookmark,
            },
            ...settings.bookmarks.map((b) => ({
              id: b.id,
              label: b.name,
              onSelect: () => cameraStore.travel(b.camera),
            })),
          ]}
        >
          <span className="zoom-value">{zoom}%</span>
        </MenuButton>
        <IconButton
          label={t('zoom.in')}
          shortcut="mod+="
          icon={<Plus size={14} />}
          size="sm"
          onClick={() => actions.zoomBy(1.25)}
        />
        <span className="dock-sep" aria-hidden="true" />
        <IconButton
          label={t('zoom.fit')}
          shortcut="mod+0"
          icon={<Maximize size={14} />}
          size="sm"
          onClick={actions.fitAll}
        />
        <IconButton
          label={t('zoom.minimap')}
          icon={<MapIcon size={14} />}
          size="sm"
          active={minimap}
          pressed={minimap}
          onClick={() => usePrefs.getState().set({ minimap: !minimap })}
        />
      </div>
    </div>
  );
}
