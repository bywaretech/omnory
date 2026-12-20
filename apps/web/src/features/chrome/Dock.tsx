import { IconButton, MenuButton } from '@omnory/ui';
import {
  CheckSquare,
  Code2,
  Hand,
  ImagePlus,
  Link2,
  MoreHorizontal,
  MousePointer2,
  Paperclip,
  PenLine,
  Spline,
  Table2,
  Type,
} from 'lucide-react';
import { useRef } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useT } from '../../i18n';
import { type Tool, useUi } from '../../state/ui';

export function Dock() {
  const t = useT();
  const actions = useActions();
  const tool = useUi((s) => s.tool);
  const fileInput = useRef<HTMLInputElement>(null);
  const toolButton = (id: Tool, label: string, shortcut: string, icon: React.ReactNode) => (
    <IconButton
      label={label}
      shortcut={shortcut}
      icon={icon}
      pressed={tool === id}
      active={tool === id}
      onClick={() => useUi.getState().setTool(id)}
    />
  );
  return (
    <div
      className="dock"
      data-tour="dock"
      role="toolbar"
      aria-label={t('dock.label')}
      data-stop-canvas
    >
      {toolButton('select', t('dock.select'), 'v', <MousePointer2 size={17} />)}
      {toolButton('hand', t('dock.hand'), 'h', <Hand size={17} />)}
      <span className="dock-sep" aria-hidden="true" />
      <IconButton
        label={t('dock.text')}
        shortcut="t"
        icon={<Type size={17} />}
        onClick={() => actions.insert('text')}
      />
      {toolButton('pen', t('dock.pen'), 'p', <PenLine size={17} />)}
      {toolButton('connect', t('dock.connector'), 'a', <Spline size={17} />)}
      <span className="dock-sep" aria-hidden="true" />
      <IconButton
        label={t('dock.file')}
        shortcut="mod+o"
        icon={<ImagePlus size={17} />}
        onClick={() => fileInput.current?.click()}
      />
      <MenuButton
        label={t('dock.insert')}
        icon={<MoreHorizontal size={17} />}
        entries={[
          {
            id: 'code',
            label: t('dock.code'),
            icon: <Code2 size={15} />,
            shortcut: 'c',
            onSelect: () => actions.insert('code'),
          },
          {
            id: 'checklist',
            label: t('dock.checklist'),
            icon: <CheckSquare size={15} />,
            shortcut: 'l',
            onSelect: () => actions.insert('checklist'),
          },
          {
            id: 'table',
            label: t('dock.table'),
            icon: <Table2 size={15} />,
            onSelect: () => actions.insert('table'),
          },
          {
            id: 'link',
            label: t('dock.link'),
            icon: <Link2 size={15} />,
            onSelect: () => actions.insert('link'),
          },
          { id: 'sep', separator: true },
          {
            id: 'file',
            label: t('dock.file'),
            icon: <Paperclip size={15} />,
            shortcut: 'mod+o',
            onSelect: () => fileInput.current?.click(),
          },
        ]}
      />
      <input
        ref={fileInput}
        id="omnory-file-input"
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          void actions.importFiles(files);
        }}
      />
    </div>
  );
}
