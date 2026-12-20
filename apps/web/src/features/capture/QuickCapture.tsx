import { Button, Dialog, IconButton } from '@omnory/ui';
import { ImagePlus, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { contentFromText } from './detect';

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
const MAX_FILES = 8;

export default function QuickCapture({ initialText = '' }: { initialText?: string }) {
  const t = useT();
  const actions = useActions();
  const [text, setText] = useState(initialText.slice(0, 100_000));
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const previews = useMemo(
    () => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null)),
    [files],
  );
  useEffect(() => () => previews.forEach((url) => url && URL.revokeObjectURL(url)), [previews]);

  const close = () => useUi.getState().closeDialog();
  const addFiles = (list: Iterable<File>) =>
    setFiles((current) => [...current, ...list].slice(0, MAX_FILES));
  const canSave = !busy && (text.trim().length > 0 || files.length > 0);

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    const contents = text.trim() ? [contentFromText(text)] : [];
    close();
    if (contents.length > 0) actions.captureToInbox(contents);
    if (files.length > 0) await actions.importFiles(files, undefined, actions.captureToInbox);
  };

  return (
    <Dialog
      open
      onClose={close}
      size="md"
      placement="top"
      className="quick-capture"
      title={
        <span className="quick-capture-title">
          <Zap size={15} aria-hidden="true" />
          {t('daily.capture.title')}
        </span>
      }
      footer={
        <>
          <label
            className="ui-btn quick-capture-attach"
            data-variant="ghost"
            data-size="sm"
            title={t('dock.file')}
          >
            <ImagePlus size={14} aria-hidden="true" />
            <span className="sr-only">{t('dock.file')}</span>
            <input
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <span className="quick-capture-hint">
            {t('daily.capture.hint', { mod: isMac ? '⌘' : 'Ctrl+' })}
          </span>
          <span className="dialog-spacer" />
          <Button variant="primary" disabled={!canSave} onClick={() => void save()}>
            {t('daily.capture.save')}
          </Button>
        </>
      }
    >
      <div
        className="ui-dialog-body quick-capture-body"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files.length === 0) return;
          e.preventDefault();
          addFiles(e.dataTransfer.files);
        }}
      >
        <textarea
          ref={area}
          className="quick-capture-input"
          autoFocus
          rows={4}
          value={text}
          maxLength={100_000}
          placeholder={t('daily.capture.placeholder')}
          aria-label={t('daily.capture.title')}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const pasted = [...e.clipboardData.files];
            if (pasted.length === 0) return;
            e.preventDefault();
            addFiles(pasted);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void save();
            }
          }}
        />
        {files.length > 0 && (
          <ul className="quick-capture-files" aria-label={t('daily.capture.image')}>
            {files.map((file, i) => (
              <li key={`${file.name}-${i}`}>
                {previews[i] ? (
                  <img src={previews[i]!} alt={file.name} />
                ) : (
                  <span className="quick-capture-file">{file.name}</span>
                )}
                <IconButton
                  size="sm"
                  label={t('daily.capture.removeImage')}
                  icon={<X size={12} />}
                  onClick={() => setFiles((current) => current.filter((_, j) => j !== i))}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
