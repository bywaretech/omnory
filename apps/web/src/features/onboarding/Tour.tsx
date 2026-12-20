import { Button } from '@omnory/ui';
import {
  ArrowLeft,
  ArrowRight,
  LayoutDashboard,
  Layers,
  type LucideIcon,
  MousePointerClick,
  PenTool,
  Search,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { useOnboarding } from './store';

type StepId = 'canvas' | 'dock' | 'search' | 'capture' | 'views' | 'organizer' | 'privacy';

const STEPS: readonly { id: StepId; icon: LucideIcon }[] = [
  { id: 'canvas', icon: MousePointerClick },
  { id: 'dock', icon: PenTool },
  { id: 'search', icon: Search },
  { id: 'capture', icon: Zap },
  { id: 'views', icon: Layers },
  { id: 'organizer', icon: LayoutDashboard },
  { id: 'privacy', icon: ShieldCheck },
];

const PAD = 8;
const GAP = 14;
const CARD_W = 340;
const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function targetRect(id: StepId): Rect | null {
  const el = document.querySelector<HTMLElement>(`[data-tour="${id}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = Math.max(4, r.left - PAD);
  const y = Math.max(4, r.top - PAD);
  return {
    x,
    y,
    w: Math.min(vw - 4, r.right + PAD) - x,
    h: Math.min(vh - 4, r.bottom + PAD) - y,
  };
}

function placeCard(hole: Rect | null, card: { w: number; h: number }) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampX = (x: number) => Math.min(Math.max(12, x), vw - card.w - 12);
  const clampY = (y: number) => Math.min(Math.max(12, y), vh - card.h - 12);
  if (!hole) return { x: (vw - card.w) / 2, y: (vh - card.h) / 2, side: 'center' as const };
  const large = hole.w * hole.h > vw * vh * 0.45;
  if (large)
    return {
      x: clampX(hole.x + hole.w / 2 - card.w / 2),
      y: clampY(hole.y + hole.h - card.h - 32),
      side: 'inside' as const,
    };
  const cx = hole.x + hole.w / 2 - card.w / 2;
  if (vh - (hole.y + hole.h) >= card.h + GAP + 12)
    return { x: clampX(cx), y: hole.y + hole.h + GAP, side: 'bottom' as const };
  if (hole.y >= card.h + GAP + 12)
    return { x: clampX(cx), y: hole.y - card.h - GAP, side: 'top' as const };
  const cy = clampY(hole.y + hole.h / 2 - card.h / 2);
  if (vw - (hole.x + hole.w) >= card.w + GAP + 12)
    return { x: hole.x + hole.w + GAP, y: cy, side: 'right' as const };
  if (hole.x >= card.w + GAP + 12)
    return { x: hole.x - card.w - GAP, y: cy, side: 'left' as const };
  return { x: clampX(cx), y: clampY(vh - card.h - 24), side: 'inside' as const };
}

export function Tour() {
  const t = useT();
  const step = useOnboarding((s) => s.step);
  const { setStep, endTour } = useOnboarding.getState();
  const current = STEPS[Math.min(step, STEPS.length - 1)]!;
  const last = step >= STEPS.length - 1;
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const [hole, setHole] = useState<Rect | null>(null);
  const [cardSize, setCardSize] = useState({ h: 220 });

  useEffect(() => {
    let frame = 0;
    let prev = '';
    const loop = () => {
      const next = targetRect(current.id);
      const key = next ? `${next.x}|${next.y}|${next.w}|${next.h}` : 'none';
      if (key !== prev) {
        prev = key;
        setHole(next);
      }
      frame = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(frame);
  }, [current.id]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    setCardSize({ h: el.offsetHeight });
    nextRef.current?.focus({ preventScroll: true });
  }, [step]);

  const go = (delta: number) => {
    const next = step + delta;
    if (next < 0) return;
    if (next >= STEPS.length) endTour();
    else setStep(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') endTour();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const width = Math.min(CARD_W, window.innerWidth - 24);
  const pos = placeCard(hole, { w: width, h: cardSize.h });
  const Icon = current.icon;
  const mod = isMac ? '⌘' : 'Ctrl+';

  return (
    <div className="onb-tour" role="dialog" aria-modal="true" aria-labelledby="onb-tour-title">
      <div className="onb-blocker" onPointerDown={(e) => e.preventDefault()} />
      {hole ? (
        <div
          className="onb-hole"
          style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }}
          aria-hidden="true"
        />
      ) : (
        <div className="onb-dim" aria-hidden="true" />
      )}
      <div
        ref={cardRef}
        className="onb-coach"
        data-side={pos.side}
        style={{ left: pos.x, top: pos.y, width }}
        key={current.id}
      >
        <div className="onb-coach-head">
          <span className="onb-coach-icon">
            <Icon size={17} aria-hidden="true" />
          </span>
          <span className="onb-coach-step">
            {t('daily.onboarding.tour.step', { current: step + 1, total: STEPS.length })}
          </span>
          <button type="button" className="onb-coach-skip" onClick={endTour}>
            {t('daily.onboarding.tour.skip')}
          </button>
        </div>
        <h2 id="onb-tour-title">{t(`daily.onboarding.tour.${current.id}.title`)}</h2>
        <p>{t(`daily.onboarding.tour.${current.id}.body`, { mod })}</p>
        <div className="onb-coach-foot">
          <span className="onb-progress" aria-hidden="true">
            {STEPS.map((s, i) => (
              <span key={s.id} data-state={i < step ? 'done' : i === step ? 'active' : undefined} />
            ))}
          </span>
          {step > 0 && (
            <Button
              size="sm"
              variant="ghost"
              icon={<ArrowLeft size={13} aria-hidden="true" />}
              onClick={() => go(-1)}
            >
              {t('daily.onboarding.tour.back')}
            </Button>
          )}
          <Button ref={nextRef} size="sm" variant="primary" onClick={() => go(1)}>
            {last ? t('daily.onboarding.tour.finish') : t('daily.onboarding.tour.next')}
            <ArrowRight size={13} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
