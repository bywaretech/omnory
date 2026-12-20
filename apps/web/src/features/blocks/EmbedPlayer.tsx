import type { Embed } from '@omnory/domain';
import { Button } from '@omnory/ui';
import { ExternalLink, Play, Square } from 'lucide-react';
import { useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useT } from '../../i18n';

const NAMES: Record<Embed['provider'], string> = {
  vimeo: 'Vimeo',
  loom: 'Loom',
  figma: 'Figma',
  codepen: 'CodePen',
};

export function EmbedPlayer({ embed, url, title }: { embed: Embed; url: string; title: string }) {
  const t = useT();
  const actions = useActions();
  const [active, setActive] = useState(false);
  return (
    <div className="embed-player" data-provider={embed.provider} data-interactive>
      {active ? (
        <>
          <div className="embed-frame" style={{ paddingTop: `${embed.ratio * 100}%` }}>
            <iframe
              title={title || NAMES[embed.provider]}
              src={embed.src}
              allow="fullscreen; picture-in-picture; clipboard-write"
              allowFullScreen
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            icon={<Square size={12} aria-hidden="true" />}
            onClick={() => setActive(false)}
          >
            {t('youtube.stop')}
          </Button>
        </>
      ) : (
        <div className="embed-placeholder">
          <span className="embed-badge">{NAMES[embed.provider]}</span>
          <p>{t('daily.embeds.privacy', { host: embed.host })}</p>
          <div className="embed-actions">
            <Button
              size="sm"
              variant="primary"
              icon={<Play size={13} aria-hidden="true" />}
              onClick={() => setActive(true)}
            >
              {t('daily.embeds.load')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<ExternalLink size={13} aria-hidden="true" />}
              onClick={() => void actions.openLink(url)}
            >
              {t('daily.embeds.open')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
