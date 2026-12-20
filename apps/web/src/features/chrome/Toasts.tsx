import { IconButton, Progress } from '@omnory/ui';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { type ToastSpec, useUi } from '../../state/ui';

function Toast({ toast }: { toast: ToastSpec }) {
  const t = useT();
  const dismiss = () => useUi.getState().dismissToast(toast.id);
  useEffect(() => {
    if (toast.duration === Infinity) return;
    const timer = setTimeout(dismiss, toast.duration ?? (toast.action ? 6500 : 4000));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id, toast.duration, toast.action]);
  return (
    <div
      className="toast"
      data-tone={toast.tone ?? 'info'}
      role={toast.tone === 'danger' ? 'alert' : 'status'}
    >
      <div className="toast-main">
        <span>{toast.message}</span>
        {toast.action && (
          <button
            type="button"
            className="toast-action"
            onClick={() => {
              toast.action!.run();
              dismiss();
            }}
          >
            {toast.action.label}
          </button>
        )}
        {toast.onCancel ? (
          <button
            type="button"
            className="toast-action"
            onClick={() => {
              toast.onCancel!();
              dismiss();
            }}
          >
            {t('common.cancel')}
          </button>
        ) : (
          <IconButton
            label={t('common.close')}
            icon={<X size={13} />}
            size="sm"
            onClick={dismiss}
          />
        )}
      </div>
      {toast.progress !== undefined && <Progress value={toast.progress} label={toast.message} />}
    </div>
  );
}

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

export function Announcer() {
  const message = useUi((s) => s.announcement);
  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
