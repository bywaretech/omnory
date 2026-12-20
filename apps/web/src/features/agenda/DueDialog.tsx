import type { BlockId } from '@omnory/domain';
import { Button, Dialog, Switch } from '@omnory/ui';
import { useMemo, useState } from 'react';
import { useDoc, useServices } from '../../app/services';
import { formatDateTime, useT } from '../../i18n';
import { useUi } from '../../state/ui';

const pad = (n: number) => String(n).padStart(2, '0');

function toLocalInput(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function atNine(daysFromToday: number): number {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(9, 0, 0, 0);
  return d.getTime();
}

function nextMonday(): number {
  const d = new Date();
  const delta = (8 - d.getDay()) % 7 || 7;
  return atNine(delta);
}

export default function DueDialog({ ids }: { ids: BlockId[] }) {
  const t = useT();
  const services = useServices();
  const first = useDoc((s) => s.blocks.get(ids[0]!));
  const [value, setValue] = useState(() => toLocalInput(first?.dueAt ?? atNine(1)));
  const [remind, setRemind] = useState(first?.remind ?? false);
  const parsed = useMemo(() => {
    const at = new Date(value).getTime();
    return Number.isFinite(at) && at > 0 ? at : null;
  }, [value]);
  const close = () => useUi.getState().closeDialog();

  const apply = async (at: number | null) => {
    if (at !== null && remind && !(await services.platform.notificationsAllowed(true))) {
      useUi.getState().toast({ message: t('daily.due.notificationsBlocked'), tone: 'warning' });
    }
    services.commands.setDue(ids, at, remind);
    if (at !== null)
      useUi.getState().announce(t('daily.due.saved', { when: formatDateTime(t.locale, at) }));
    close();
  };

  const quick = [
    {
      id: 'today',
      label: t('daily.due.today'),
      at: () => Math.max(atNine(0), Date.now() + 3_600_000),
    },
    { id: 'tomorrow', label: t('daily.due.tomorrow'), at: () => atNine(1) },
    { id: 'week', label: t('daily.due.nextWeek'), at: nextMonday },
  ];

  return (
    <Dialog
      open
      onClose={close}
      title={t('daily.due.set').replace('…', '')}
      footer={
        <>
          {first?.dueAt != null && (
            <Button variant="ghost" onClick={() => void apply(null)}>
              {t('daily.due.clear')}
            </Button>
          )}
          <span className="dialog-spacer" />
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={parsed === null} onClick={() => void apply(parsed)}>
            {t('common.apply')}
          </Button>
        </>
      }
    >
      <form
        className="ui-dialog-body due-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed !== null) void apply(parsed);
        }}
      >
        <div className="due-quick" role="group" aria-label={t('daily.due.label')}>
          {quick.map((q) => (
            <button
              key={q.id}
              type="button"
              className="chip"
              aria-pressed={parsed !== null && toLocalInput(q.at()) === value}
              onClick={() => setValue(toLocalInput(q.at()))}
            >
              {q.label}
            </button>
          ))}
        </div>
        <input
          className="ui-input"
          type="datetime-local"
          aria-label={t('daily.due.label')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <label className="due-remind">
          <Switch checked={remind} onChange={setRemind} label={t('daily.due.remind')} />
          <span>{t('daily.due.remind')}</span>
        </label>
      </form>
    </Dialog>
  );
}
