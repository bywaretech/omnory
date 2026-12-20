import { Dialog } from '@omnory/ui';
import { useUi } from '../../state/ui';

const ALLOWED = /^\/legal\/[a-z-]+\.html$/;

export default function DocumentDialog({ src, title }: { src: string; title: string }) {
  if (!ALLOWED.test(src)) return null;
  return (
    <Dialog open onClose={() => useUi.getState().closeDialog()} size="lg" title={title}>
      <div className="ui-dialog-body document-frame">
        <iframe src={src} title={title} sandbox="allow-same-origin" referrerPolicy="no-referrer" />
      </div>
    </Dialog>
  );
}
