import { youtubeEmbedUrl, type YoutubeVideo, type BlockId } from '@omnory/domain';
import { Button } from '@omnory/ui';
import { Play, Square } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useUi } from '../../state/ui';
import { useT } from '../../i18n';

export function YoutubePlayer({
  video,
  title,
  blockId,
}: {
  video: YoutubeVideo;
  title: string;
  blockId: BlockId;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState(true);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    if (node.clientWidth > 0) setRoomy(node.clientWidth >= 200);
    const observer = new ResizeObserver(() => setRoomy(node.clientWidth >= 200));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const [active, setActive] = useState(false);
  const origin = /^https?:$/.test(location.protocol)
    ? location.origin
    : 'https://app.omnory.desktop';
  return (
    <div ref={root} className="youtube-player" data-interactive>
      {active && roomy ? (
        <>
          <iframe
            title={title || t('youtube.player')}
            src={youtubeEmbedUrl(video, origin)}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          />
          <Button
            size="sm"
            variant="ghost"
            icon={<Square size={12} aria-hidden="true" />}
            onClick={() => setActive(false)}
          >
            {t('youtube.stop')}
          </Button>
          <span className="ui-hint">{t('youtube.unavailable')}</span>
        </>
      ) : (
        <div className="youtube-placeholder">
          <span className="youtube-badge">YouTube</span>
          <Button
            icon={<Play size={17} aria-hidden="true" />}
            onClick={() =>
              roomy ? setActive(true) : useUi.getState().openDialog({ type: 'focus', id: blockId })
            }
          >
            {t('youtube.play')}
          </Button>
          <span className="ui-hint">{t('youtube.privacy')}</span>
        </div>
      )}
    </div>
  );
}
