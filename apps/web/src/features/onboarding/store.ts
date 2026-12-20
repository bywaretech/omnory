import { create } from 'zustand';

type OnboardingPhase = 'off' | 'welcome' | 'tour' | 'checklist';
export type OnboardingEvent = 'search' | 'capture' | 'organize' | 'views';

interface Persisted {
  seen: boolean;
  checklist: boolean;
  collapsed: boolean;
  completed: boolean;
  events: OnboardingEvent[];
}

interface OnboardingState extends Persisted {
  phase: OnboardingPhase;
  step: number;
  start: () => void;
  beginTour: () => void;
  setStep: (step: number) => void;
  endTour: () => void;
  skip: () => void;
  showChecklist: () => void;
  hideChecklist: () => void;
  setCollapsed: (collapsed: boolean) => void;
  complete: () => void;
  record: (event: OnboardingEvent) => void;
}

const KEY = 'omnory.onboarding.v2';
const LEGACY_KEY = 'omnory.onboarding.v1';
const DEFAULTS: Persisted = {
  seen: false,
  checklist: false,
  collapsed: false,
  completed: false,
  events: [],
};
const EVENTS = new Set<OnboardingEvent>(['search', 'capture', 'organize', 'views']);

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS, seen: localStorage.getItem(LEGACY_KEY) !== null };
    const value = JSON.parse(raw) as Partial<Persisted>;
    return {
      seen: value.seen === true,
      checklist: value.checklist === true,
      collapsed: value.collapsed === true,
      completed: value.completed === true,
      events: Array.isArray(value.events) ? value.events.filter((e) => EVENTS.has(e)) : [],
    };
  } catch {
    return { ...DEFAULTS, seen: true };
  }
}

function save(state: Persisted) {
  try {
    const { seen, checklist, collapsed, completed, events } = state;
    localStorage.setItem(KEY, JSON.stringify({ seen, checklist, collapsed, completed, events }));
  } catch {
    /* storage unavailable: onboarding simply restarts next time */
  }
}

export const useOnboarding = create<OnboardingState>((set, get) => {
  const initial = load();
  const update = (patch: Partial<OnboardingState>) => {
    set(patch);
    save(get());
  };
  return {
    ...initial,
    phase: initial.checklist && !initial.completed ? 'checklist' : 'off',
    step: 0,
    start: () => update({ phase: 'welcome', step: 0 }),
    beginTour: () => update({ phase: 'tour', step: 0, seen: true }),
    setStep: (step) => set({ step }),
    endTour: () =>
      update({
        phase: 'checklist',
        seen: true,
        checklist: true,
        collapsed: false,
        completed: false,
      }),
    skip: () => update({ phase: 'checklist', checklist: true, collapsed: true, seen: true }),
    showChecklist: () =>
      update({ phase: 'checklist', checklist: true, collapsed: false, completed: false }),
    hideChecklist: () => update({ phase: 'off', checklist: false }),
    setCollapsed: (collapsed) => update({ collapsed }),
    complete: () => update({ phase: 'off', checklist: false, completed: true }),
    record: (event) => {
      if (get().events.includes(event)) return;
      update({ events: [...get().events, event] });
    },
  };
});
