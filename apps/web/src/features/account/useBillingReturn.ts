import { useEffect } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

export function useBillingReturn(): void {
  const t = useT();
  const { account } = useServices();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const outcome = params.get('billing');
    if (outcome !== 'success' && outcome !== 'canceled') return;
    params.delete('billing');
    const query = params.toString();
    history.replaceState(
      null,
      '',
      `${location.pathname}${query ? `?${query}` : ''}${location.hash}`,
    );
    if (outcome === 'canceled') {
      useUi.getState().toast({ message: t('account.billingCanceled') });
      return;
    }
    let done = false;
    const apply = () => {
      if (done || !account.signedIn) return;
      done = true;
      void account
        .afterBillingChange()
        .then(() =>
          useUi.getState().toast({ message: t('account.billingSuccess'), tone: 'success' }),
        );
    };
    const unsubscribe = account.subscribe(apply);
    apply();
    return () => {
      unsubscribe();
    };
  }, [account, t]);
}
