import { Dialog } from '@omnory/ui';
import {
  CalendarRange,
  ClipboardList,
  GraduationCap,
  type LucideIcon,
  Columns3,
  MessagesSquare,
  NotebookPen,
  Target,
  Sun,
  Users,
} from 'lucide-react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { cameraStore } from '../../state/camera';
import { useUi } from '../../state/ui';
import { buildTemplate, layoutBounds, TEMPLATE_IDS, type TemplateId } from './templates';

const ICONS: Record<TemplateId, LucideIcon> = {
  meeting: Users,
  brief: ClipboardList,
  daily: Sun,
  weekly: CalendarRange,
  study: GraduationCap,
  kanban: Columns3,
  okr: Target,
  retro: MessagesSquare,
  journal: NotebookPen,
};

export default function TemplatesDialog() {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const close = () => useUi.getState().closeDialog();

  const apply = (id: TemplateId) => {
    const layout = buildTemplate(id, t.locale);
    const box = layoutBounds(layout);
    const center = actions.viewportCenter();
    const origin = { x: center.x - box.w / 2 - box.x, y: center.y - box.h / 2 - box.y };
    close();
    useUi.getState().setView('canvas');
    const ids = services.commands.insertLayout(origin, layout.frames, layout.items);
    useUi.getState().select(ids.slice(layout.frames.length));
    cameraStore.fit(
      { x: origin.x + box.x, y: origin.y + box.y, w: box.w, h: box.h },
      { maxZoom: Math.max(cameraStore.camera.zoom, 1) },
    );
  };

  return (
    <Dialog
      open
      onClose={close}
      size="lg"
      title={t('daily.templates.title')}
      description={t('daily.templates.subtitle')}
    >
      <ul className="ui-dialog-body templates-grid">
        {TEMPLATE_IDS.map((id) => {
          const Icon = ICONS[id];
          return (
            <li key={id}>
              <button type="button" className="template-card" onClick={() => apply(id)}>
                <span className="template-icon" data-template={id}>
                  <Icon size={18} aria-hidden="true" />
                </span>
                <span className="template-text">
                  <strong>{t(`daily.templates.${id}.name`)}</strong>
                  <span>{t(`daily.templates.${id}.desc`)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
