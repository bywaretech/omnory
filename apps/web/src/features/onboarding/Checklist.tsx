import { Button, IconButton, Kbd } from '@omnory/ui';
import { Check, ChevronDown, GraduationCap, PartyPopper, X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useVaultSettings } from '../../app/services';
import { useT } from '../../i18n';
import { useOnboarding } from './store';
import { TASKS, type TaskContext } from './tasks';

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

function Ring({ value, size = 34 }: { value: number; size?: number }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <svg
      className="onb-ring"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
    >
      <circle cx={size / 2} cy={size / 2} r={r} className="onb-ring-track" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        className="onb-ring-value"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value)}
      />
    </svg>
  );
}

export function Checklist() {
  const t = useT();
  const actions = useActions();
  const state = useDoc((s) => s);
  const { exampleIds } = useVaultSettings();
  const events = useOnboarding((s) => s.events);
  const collapsed = useOnboarding((s) => s.collapsed);
  const { setCollapsed, hideChecklist, complete } = useOnboarding.getState();
  const mod = isMac ? '⌘' : 'Ctrl+';

  const status = useMemo(() => {
    const ctx: TaskContext = { state, events, examples: new Set(exampleIds) };
    return TASKS.map((task) => ({ task, done: task.done(ctx) }));
  }, [state, events, exampleIds]);
  const doneCount = status.filter((s) => s.done).length;
  const allDone = doneCount === TASKS.length;
  const next = status.find((s) => !s.done)?.task.id;

  const previous = useRef(doneCount);
  const flashRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (doneCount > previous.current) {
      flashRef.current?.classList.remove('is-bump');
      void flashRef.current?.offsetWidth;
      flashRef.current?.classList.add('is-bump');
    }
    previous.current = doneCount;
  }, [doneCount]);

  if (collapsed) {
    return (
      <div className="onb-checklist" data-collapsed data-stop-canvas ref={flashRef}>
        <button
          type="button"
          className="onb-pill"
          aria-label={t('daily.onboarding.checklist.expand')}
          onClick={() => setCollapsed(false)}
        >
          <Ring value={doneCount / TASKS.length} size={26} />
          <span>{t('daily.onboarding.checklist.title')}</span>
          <span className="onb-pill-count">
            {doneCount}/{TASKS.length}
          </span>
        </button>
      </div>
    );
  }

  return (
    <section
      className="onb-checklist"
      data-stop-canvas
      ref={flashRef}
      aria-labelledby="onb-checklist-title"
    >
      <header className="onb-check-head">
        <Ring value={doneCount / TASKS.length} />
        <div>
          <h2 id="onb-checklist-title">{t('daily.onboarding.checklist.title')}</h2>
          <span>
            {t('daily.onboarding.checklist.progress', { done: doneCount, total: TASKS.length })}
          </span>
        </div>
        <IconButton
          size="sm"
          label={t('daily.onboarding.checklist.collapse')}
          icon={<ChevronDown size={15} />}
          onClick={() => setCollapsed(true)}
        />
        <IconButton
          size="sm"
          label={t('daily.onboarding.checklist.hide')}
          icon={<X size={15} />}
          onClick={hideChecklist}
        />
      </header>
      {allDone ? (
        <div className="onb-celebrate" role="status">
          <span className="onb-confetti" aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => (
              <i key={i} style={{ '--i': i } as React.CSSProperties} />
            ))}
          </span>
          <PartyPopper size={28} aria-hidden="true" />
          <strong>{t('daily.onboarding.checklist.doneTitle')}</strong>
          <p>{t('daily.onboarding.checklist.doneBody', { mod })}</p>
          <Button variant="primary" onClick={complete}>
            {t('daily.onboarding.checklist.finish')}
          </Button>
        </div>
      ) : (
        <>
          <p className="onb-check-sub">
            <GraduationCap size={13} aria-hidden="true" />
            {t('daily.onboarding.checklist.subtitle')}
          </p>
          <ol className="onb-tasks">
            {status.map(({ task, done }) => (
              <li
                key={task.id}
                data-done={done || undefined}
                data-next={task.id === next || undefined}
              >
                <span className="onb-task-check" aria-hidden="true">
                  {done && <Check size={12} strokeWidth={3} />}
                </span>
                <span className="onb-task-text">
                  <strong>
                    {t(`daily.onboarding.checklist.tasks.${task.id}.title`)}
                    <span className="sr-only">{done ? ' ✓' : ''}</span>
                  </strong>
                  <span>{t(`daily.onboarding.checklist.tasks.${task.id}.hint`, { mod })}</span>
                </span>
                {!done && (
                  <span className="onb-task-actions">
                    {task.shortcut && <Kbd shortcut={task.shortcut} />}
                    <button type="button" className="onb-task-do" onClick={() => task.run(actions)}>
                      {t('daily.onboarding.checklist.do')}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
