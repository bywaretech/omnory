import { normalizeUrlInput } from '@omnory/domain';
import { Button, Dialog } from '@omnory/ui';
import { useState } from 'react';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

export default function LinkDialog({
  initial,
  resolve,
}: {
  initial: string;
  resolve: (value: string | null) => void;
}) {
  const t = useT();
  const [value, setValue] = useState(initial);
  const normalized = value.trim() === '' ? '' : normalizeUrlInput(value);
  const finish = (result: string | null) => {
    useUi.getState().closeDialog();
    resolve(result);
  };
  return (
    <Dialog
      open
      onClose={() => finish(null)}
      title={t('format.linkPrompt')}
      description={t('format.linkHint')}
      footer={
        <>
          <Button onClick={() => finish(null)}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            disabled={normalized === null}
            onClick={() => finish(normalized)}
          >
            {t('common.apply')}
          </Button>
        </>
      }
    >
      <form
        className="ui-dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (normalized !== null) finish(normalized);
        }}
      >
        <input
          className="ui-input"
          autoFocus
          inputMode="url"
          placeholder="https://"
          value={value}
          aria-invalid={normalized === null}
          onChange={(e) => setValue(e.target.value)}
        />
        {normalized === null && <span className="ui-error">{t('block.invalidUrl')}</span>}
      </form>
    </Dialog>
  );
}
