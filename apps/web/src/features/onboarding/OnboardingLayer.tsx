import { Checklist } from './Checklist';
import { useOnboarding } from './store';
import { Tour } from './Tour';
import { Welcome } from './Welcome';

export default function OnboardingLayer() {
  const phase = useOnboarding((s) => s.phase);
  if (phase === 'welcome') return <Welcome />;
  if (phase === 'tour') return <Tour />;
  if (phase === 'checklist') return <Checklist />;
  return null;
}
