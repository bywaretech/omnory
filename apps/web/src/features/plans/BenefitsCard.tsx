import { Button } from '@omnory/ui';
import { Cloud, Crown, Sparkles } from 'lucide-react';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { useAccountState } from '../account/AccountPanel';
import { tierOf } from './tier';

export function BenefitsCard({ signedIn }: { signedIn: boolean }) {
  const t = useT();
  const tier = tierOf(useAccountState());
  const open = () => useUi.getState().openDialog({ type: 'plans' });
  return (
    <section className="benefits-card" data-tier={tier}>
      <span className="benefits-icon" aria-hidden="true">
        {signedIn ? <Crown size={18} /> : <Cloud size={18} />}
      </span>
      <div>
        <strong>
          {signedIn
            ? `${t('plans.yourPlan')}: ${t(`plans.tiers.${tier}.name`)}`
            : t('plans.tiers.account.name')}
        </strong>
        <span>{signedIn ? t(`plans.tiers.${tier}.desc`) : t('plans.tiers.account.desc')}</span>
      </div>
      <Button size="sm" icon={<Sparkles size={13} aria-hidden="true" />} onClick={open}>
        {t('plans.open')}
      </Button>
    </section>
  );
}
