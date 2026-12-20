import { useCanvasToolbarPosition } from './useCanvasToolbarPosition';
import { loadFormatToolbar, type ToolbarIcons } from '@omnory/editors';
import { IconButton } from '@omnory/ui';
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Quote,
  SquareCode,
  Strikethrough,
  Table2,
  Rows3,
  Columns3,
  Minus,
  Trash2,
  PanelTop,
} from 'lucide-react';
import { lazy, Suspense } from 'react';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

const Toolbar = lazy(() =>
  loadFormatToolbar().then((FormatToolbar) => ({ default: FormatToolbar })),
);

const s = 15;
const icons: ToolbarIcons = {
  bold: <Bold size={s} />,
  italic: <Italic size={s} />,
  strike: <Strikethrough size={s} />,
  code: <Code size={s} />,
  link: <Link2 size={s} />,
  heading1: <Heading1 size={s} />,
  heading2: <Heading2 size={s} />,
  heading3: <Heading3 size={s} />,
  bulletList: <List size={s} />,
  orderedList: <ListOrdered size={s} />,
  taskList: <ListChecks size={s} />,
  quote: <Quote size={s} />,
  codeBlock: <SquareCode size={s} />,
  table: <Table2 size={s} />,
  addRow: <Rows3 size={s} />,
  addColumn: <Columns3 size={s} />,
  deleteRow: <Minus size={s} />,
  deleteColumn: <Minus size={s} />,
  deleteTable: <Trash2 size={s} />,
  headerRow: <PanelTop size={s} />,
};

function requestLink(initial: string): Promise<string | null> {
  return new Promise((resolve) => useUi.getState().openDialog({ type: 'link', initial, resolve }));
}

export function FormatBar({ editor, floating }: { editor: unknown; floating: boolean }) {
  const t = useT();
  const toolbarRef = useCanvasToolbarPosition(floating);
  return (
    <div
      ref={toolbarRef}
      className="format-bar"
      data-floating={floating || undefined}
      role="toolbar"
      aria-label={t('format.label')}
      data-stop-canvas
      onPointerDown={(e) => e.preventDefault()}
    >
      <Suspense fallback={null}>
        <Toolbar
          editor={editor as never}
          icons={icons}
          requestLink={requestLink}
          labels={{
            bold: t('format.bold'),
            italic: t('format.italic'),
            strike: t('format.strike'),
            code: t('format.code'),
            link: t('format.link'),
            heading1: t('format.h1'),
            heading2: t('format.h2'),
            heading3: t('format.h3'),
            bulletList: t('format.bullet'),
            orderedList: t('format.ordered'),
            taskList: t('format.task'),
            quote: t('format.quote'),
            codeBlock: t('format.codeBlock'),
            linkPrompt: t('format.linkPrompt'),
            table: t('format.table'),
            addRow: t('block.addRow'),
            addColumn: t('block.addColumn'),
            deleteRow: t('block.removeRow'),
            deleteColumn: t('block.removeColumn'),
            deleteTable: t('format.deleteTable'),
            headerRow: t('block.headerRow'),
          }}
          renderButton={({ key, label, icon, active, shortcut, onClick }) => (
            <IconButton
              key={key}
              label={label}
              icon={icon}
              active={active}
              shortcut={shortcut}
              size="sm"
              tooltipSide="top"
              onClick={onClick}
            />
          )}
        />
      </Suspense>
    </div>
  );
}
