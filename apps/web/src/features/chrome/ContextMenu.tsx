import { type BlockId, COLOR_TAGS, contentToPlainText, docFromPlainText } from '@omnory/domain';
import { MenuList, type MenuEntry } from '@omnory/ui';
import {
  AlignCenterHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowUpToLine,
  ArrowDownToLine,
  CalendarClock,
  CalendarX,
  Frame,
  LayoutTemplate,
  Pin,
  PinOff,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Code2,
  Copy,
  Crop,
  Download,
  Expand,
  Group,
  LayoutDashboard,
  Lock,
  Pencil,
  Spline,
  Trash2,
  Type,
  Ungroup,
  Unlock,
  Wand2,
} from 'lucide-react';
import { useCallback } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { runSmartAutoOrganize } from '../organizer/auto-organize';

const s = 15;

export function ContextMenu() {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const menu = useUi((st) => st.contextMenu);
  const close = useCallback(() => useUi.getState().setContextMenu(null), []);
  if (!menu) return null;
  const ui = useUi.getState();
  let entries: MenuEntry[];

  if (menu.target.type === 'canvas') {
    entries = [
      {
        id: 'text',
        label: t('menu.insertText'),
        icon: <Type size={s} />,
        shortcut: 't',
        onSelect: () => actions.createText(menu.world),
      },
      {
        id: 'code',
        label: t('menu.insertCode'),
        icon: <Code2 size={s} />,
        onSelect: () => actions.insert('code', menu.world),
      },
      {
        id: 'check',
        label: t('menu.insertChecklist'),
        icon: <CheckSquare size={s} />,
        onSelect: () => actions.insert('checklist', menu.world),
      },
      {
        id: 'frame',
        label: t('daily.frame.create'),
        icon: <Frame size={s} />,
        shortcut: 's',
        onSelect: () => actions.createFrame(menu.world),
      },
      {
        id: 'templates',
        label: t('daily.templates.title'),
        icon: <LayoutTemplate size={s} />,
        onSelect: () => useUi.getState().openDialog({ type: 'templates' }),
      },
      { id: 'sep', separator: true },
      {
        id: 'paste',
        label: t('menu.pasteHere'),
        icon: <Clipboard size={s} />,
        onSelect: async () => {
          const text = await navigator.clipboard?.readText?.().catch(() => '');
          if (text) {
            const data = new DataTransfer();
            data.setData('text/plain', text);
            await actions.pasteData(data, menu.world);
          }
        },
      },
      { id: 'all', label: t('menu.selectAll'), shortcut: 'mod+a', onSelect: actions.selectAll },
      { id: 'sep-org', separator: true },
      {
        id: 'auto-organize',
        label: t('organizer.autoCommand'),
        icon: <Wand2 size={s} />,
        onSelect: () => runSmartAutoOrganize(services),
      },
      {
        id: 'organizer',
        label: t('organizer.command'),
        icon: <LayoutDashboard size={s} />,
        onSelect: () => useUi.getState().openDialog({ type: 'organizer' }),
      },
    ];
  } else if (menu.target.type === 'connector') {
    const id = menu.target.id;
    const connector = services.store.getState().connectors.get(id);
    entries = [
      {
        id: 'arrow',
        label: t('menu.toggleArrow'),
        icon: <Spline size={s} />,
        onSelect: () =>
          connector &&
          services.commands.updateConnector(id, {
            end: connector.end === 'arrow' ? 'none' : 'arrow',
          }),
      },
      {
        id: 'remove',
        label: t('menu.removeConnector'),
        icon: <Trash2 size={s} />,
        danger: true,
        shortcut: 'backspace',
        onSelect: () => services.commands.removeConnectors([id]),
      },
    ];
  } else {
    const ids = menu.target.ids.filter(
      (id) => services.store.getState().blocks.get(id)?.deletedAt === null,
    ) as BlockId[];
    const blocks = ids.map((id) => services.store.getState().blocks.get(id)!);
    const single = blocks.length === 1 ? blocks[0]! : null;
    const allLocked = blocks.every((b) => b.locked);
    const allCollapsed = ids.every((id) => services.store.getState().placements.get(id)?.collapsed);
    const grouped =
      ids.length > 1 && ids.every((id) => services.store.getState().placements.get(id)?.group);
    const allPinned = blocks.every((b) => b.pinned);
    const hasDue = blocks.some((b) => b.dueAt != null);
    const nonFrames = blocks.filter((b) => b.content.kind !== 'frame');
    const textual = blocks.filter(
      (b) =>
        b.content.kind === 'text' || b.content.kind === 'code' || b.content.kind === 'checklist',
    );
    entries = [
      ...(single
        ? [
            {
              id: 'edit',
              label: t('menu.edit'),
              icon: <Pencil size={s} />,
              shortcut: 'enter',
              onSelect: () => actions.startEditing(single.id),
            },
            {
              id: 'focus',
              label: t('menu.openFocused'),
              icon: <Expand size={s} />,
              onSelect: () => ui.openDialog({ type: 'focus', id: single.id }),
            },
            ...(single.content.kind === 'image' && !single.locked
              ? [
                  {
                    id: 'crop',
                    label: t('crop.action'),
                    icon: <Crop size={s} />,
                    onSelect: () => ui.openDialog({ type: 'crop', id: single.id }),
                  },
                ]
              : []),
            { id: 'sep0', separator: true as const },
          ]
        : []),
      {
        id: 'dup',
        label: t('menu.duplicate'),
        icon: <Copy size={s} />,
        shortcut: 'mod+d',
        onSelect: () => actions.duplicate(ids),
      },
      {
        id: 'front',
        label: t('menu.bringToFront'),
        icon: <ArrowUpToLine size={s} />,
        shortcut: 'mod+]',
        onSelect: () => services.commands.reorder(ids, 'front'),
      },
      {
        id: 'back',
        label: t('menu.sendToBack'),
        icon: <ArrowDownToLine size={s} />,
        shortcut: 'mod+shift+[',
        onSelect: () => services.commands.reorder(ids, 'back'),
      },
      ...(ids.length > 1
        ? [
            {
              id: 'group',
              label: grouped ? t('menu.ungroup') : t('menu.group'),
              icon: grouped ? <Ungroup size={s} /> : <Group size={s} />,
              shortcut: 'mod+g',
              onSelect: actions.group,
            },
            {
              id: 'alignL',
              label: t('menu.alignLeft'),
              icon: <AlignStartVertical size={s} />,
              onSelect: () => services.commands.align(ids, 'left'),
            },
            {
              id: 'alignT',
              label: t('menu.alignTop'),
              icon: <AlignStartHorizontal size={s} />,
              onSelect: () => services.commands.align(ids, 'top'),
            },
            {
              id: 'alignC',
              label: t('menu.alignCenter'),
              icon: <AlignCenterHorizontal size={s} />,
              onSelect: () => services.commands.align(ids, 'hcenter'),
            },
            {
              id: 'distH',
              label: t('menu.distributeH'),
              icon: <AlignEndVertical size={s} />,
              onSelect: () => services.commands.align(ids, 'distributeX'),
              disabled: ids.length < 3,
            },
          ]
        : []),
      ...(textual.length > 1
        ? [
            {
              id: 'join',
              label: t('menu.joinTexts'),
              icon: <Type size={s} />,
              onSelect: () =>
                actions.create(
                  {
                    kind: 'text',
                    doc: docFromPlainText(
                      textual.map((b) => contentToPlainText(b.content)).join('\n\n'),
                    ),
                  },
                  undefined,
                  { centered: true },
                ),
            },
          ]
        : []),
      { id: 'sep1', separator: true },
      { id: 'colorHead', heading: t('menu.color') },
      {
        id: 'colors',
        label: t('menu.color'),
        swatches: [null, ...COLOR_TAGS].map((color) => ({
          id: `color-${color ?? 'none'}`,
          label: color ? t(`colors.${color}`) : t('menu.noColor'),
          swatch: <span className="swatch" data-color={color ?? 'none'} />,
          checked: blocks.every((b) => b.color === color),
          onSelect: () => services.commands.setColor(ids, color),
        })),
      },
      { id: 'sep2', separator: true },
      {
        id: 'pin',
        label: allPinned ? t('daily.pin.unpin') : t('daily.pin.pin'),
        icon: allPinned ? <PinOff size={s} /> : <Pin size={s} />,
        shortcut: 'mod+shift+u',
        onSelect: () => actions.togglePin(ids),
      },
      {
        id: 'due',
        label: t('daily.due.set'),
        icon: <CalendarClock size={s} />,
        shortcut: 'mod+shift+d',
        onSelect: () => ui.openDialog({ type: 'due', ids }),
      },
      ...(hasDue
        ? [
            {
              id: 'due-clear',
              label: t('daily.due.clear'),
              icon: <CalendarX size={s} />,
              onSelect: () => services.commands.setDue(ids, null),
            },
          ]
        : []),
      ...(nonFrames.length > 0
        ? [
            {
              id: 'frame-sel',
              label: t('daily.frame.aroundSelection'),
              icon: <Frame size={s} />,
              onSelect: () => actions.frameSelection(nonFrames.map((b) => b.id)),
            },
          ]
        : []),
      {
        id: 'collapse',
        label: allCollapsed ? t('menu.expand') : t('menu.collapse'),
        icon: allCollapsed ? <ChevronDown size={s} /> : <ChevronUp size={s} />,
        onSelect: () => services.commands.setCollapsed(ids, !allCollapsed),
      },
      {
        id: 'lock',
        label: allLocked ? t('menu.unlock') : t('menu.lock'),
        icon: allLocked ? <Unlock size={s} /> : <Lock size={s} />,
        onSelect: () => services.commands.setLocked(ids, !allLocked),
      },
      {
        id: 'transform',
        label: t('menu.transform'),
        icon: <Wand2 size={s} />,
        onSelect: () => ui.openDialog({ type: 'transform', ids }),
      },
      {
        id: 'export',
        label: t('menu.export'),
        icon: <Download size={s} />,
        shortcut: 'mod+shift+e',
        onSelect: () => ui.openDialog({ type: 'export', ids }),
      },
      { id: 'sep3', separator: true },
      {
        id: 'trash',
        label: t('menu.trash'),
        icon: <Trash2 size={s} />,
        danger: true,
        shortcut: 'backspace',
        disabled: allLocked,
        onSelect: () => actions.trash(ids),
      },
    ];
  }
  return (
    <MenuList
      entries={entries}
      at={{ x: menu.x, y: menu.y }}
      onClose={close}
      label={t('topbar.menu')}
    />
  );
}
