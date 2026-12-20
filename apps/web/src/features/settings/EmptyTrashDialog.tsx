import { trashedBlocks } from '@omnory/application';
import { Button, Dialog } from '@omnory/ui';
import { useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

export default function EmptyTrashDialog() {
  const t = useT();
  const actions = useActions();
  const ids = useDoc((s) =>
    trashedBlocks(s)
      .map((b) => b.id)
      .join(','),
  );
  const list = ids ? ids.split(',') : [];
  const [busy, setBusy] = useState(false);
  const close = () => useUi.getState().closeDialog();
  return (
    <Dialog
      open
      onClose={close}
      title={t('settings.emptyTrash')}
      description={t('settings.emptyTrashConfirm', { count: list.length })}
      footer={
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button
            variant="danger"
            disabled={busy || list.length === 0}
            onClick={async () => {
              setBusy(true);
              await actions.purge(list as never);
              close();
            }}
          >
            {t('menu.deleteForever')}
          </Button>
        </>
      }
    />
  );
}
