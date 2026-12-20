import {
  Cloud,
  FileText,
  Laptop,
  Lock,
  Search,
  Smartphone,
  Sparkles,
  Workflow,
  Zap,
} from 'lucide-react';
import { useT } from '../../i18n';

export type DemoId =
  | 'canvas'
  | 'search'
  | 'privacy'
  | 'export'
  | 'workspaces'
  | 'history'
  | 'templates'
  | 'organizer'
  | 'semantic'
  | 'exportPro'
  | 'miniapps'
  | 'sync'
  | 'backup';

function Lines({ n = 3 }: { n?: number }) {
  return (
    <span className="fd-lines" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

export function FeatureDemo({ id, run }: { id: DemoId; run: number }) {
  const t = useT();
  const l = (key: keyof typeof t.m.plans.demo.labels) => t(`plans.demo.labels.${key}`);

  const scene = (() => {
    switch (id) {
      case 'canvas':
        return (
          <>
            <div className="fd-dropzone">{l('drop')}</div>
            <div className="fd-card fd-a fd-fly-1">
              <Lines />
            </div>
            <div className="fd-card fd-b fd-fly-2 fd-image" />
            <div className="fd-card fd-c fd-fly-3 fd-pdf">
              <FileText size={16} aria-hidden="true" /> PDF
            </div>
          </>
        );
      case 'search':
      case 'semantic':
        return (
          <>
            <div className="fd-search">
              {id === 'semantic' ? (
                <Sparkles size={14} aria-hidden="true" />
              ) : (
                <Search size={14} aria-hidden="true" />
              )}
              <span className="fd-typing">{id === 'semantic' ? l('query') : 'Ubatuba'}</span>
            </div>
            <div className="fd-result fd-r1">
              <strong>{l('result')}</strong>
              <span>{id === 'semantic' ? l('resultHint') : l('found')}</span>
            </div>
            <div className="fd-result fd-r2">
              <Lines n={2} />
            </div>
          </>
        );
      case 'privacy':
        return (
          <>
            <div className="fd-vault">
              <Lines n={4} />
            </div>
            <div className="fd-lock">
              <Lock size={22} aria-hidden="true" />
              <span>{l('locked')}</span>
            </div>
          </>
        );
      case 'export':
      case 'exportPro':
        return (
          <>
            <div className="fd-card fd-doc">
              <Lines n={4} />
            </div>
            <div className="fd-arrow" />
            <div className="fd-file" data-kind={id === 'exportPro' ? 'docx' : 'pdf'}>
              {id === 'exportPro' ? 'DOCX' : 'PDF'}
            </div>
            <div className="fd-progress">
              <span>{l('exporting')}</span>
              <i />
            </div>
          </>
        );
      case 'workspaces':
        return (
          <div className="fd-spaces">
            {(['work', 'personal', 'study'] as const).map((key, i) => (
              <div key={key} className="fd-space" style={{ '--i': i } as React.CSSProperties}>
                <span className="fd-dot" />
                {l(key)}
              </div>
            ))}
            <div className="fd-space fd-space-new">+</div>
          </div>
        );
      case 'history':
        return (
          <>
            <div className="fd-card fd-note">
              <span className="fd-swap">
                <b>v3</b>
                <b>v2</b>
              </span>
              <Lines n={3} />
            </div>
            <div className="fd-timeline">
              {Array.from({ length: 6 }, (_, i) => (
                <i key={i} />
              ))}
              <span className="fd-thumb" />
            </div>
            <div className="fd-pill fd-restore">{l('restore')}</div>
          </>
        );
      case 'templates':
        return (
          <div className="fd-templates">
            {(['okr', 'retro', 'journal'] as const).map((key) => (
              <div key={key} className="fd-template" data-key={key}>
                <strong>{l(key)}</strong>
                <Lines n={2} />
              </div>
            ))}
          </div>
        );
      case 'organizer':
        return (
          <>
            <div className="fd-section fd-s1">{l('notes')}</div>
            <div className="fd-section fd-s2">{l('images')}</div>
            <div className="fd-section fd-s3">{l('files')}</div>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className={`fd-chip fd-chip-${i}`} />
            ))}
            <div className="fd-pill fd-saved">{l('saved')}</div>
          </>
        );
      case 'miniapps':
        return (
          <div className="fd-flow">
            <div className="fd-node fd-n1">
              <Zap size={13} aria-hidden="true" /> {l('trigger')}
            </div>
            <div className="fd-wire" />
            <div className="fd-node fd-n2">
              <Workflow size={13} aria-hidden="true" /> {l('action')}
            </div>
          </div>
        );
      case 'sync':
        return (
          <>
            <div className="fd-device fd-laptop">
              <Laptop size={30} aria-hidden="true" />
              <span>{l('laptop')}</span>
            </div>
            <div className="fd-device fd-phone">
              <Smartphone size={24} aria-hidden="true" />
              <span>{l('phone')}</span>
            </div>
            <div className="fd-packet">
              <Lock size={11} aria-hidden="true" />
            </div>
            <div className="fd-pill fd-e2ee">{l('encrypted')}</div>
          </>
        );
      case 'backup':
        return (
          <>
            <div className="fd-device fd-laptop">
              <Laptop size={30} aria-hidden="true" />
            </div>
            <div className="fd-cloud">
              <Cloud size={34} aria-hidden="true" />
            </div>
            <div className="fd-packet fd-up">
              <Lock size={11} aria-hidden="true" />
            </div>
            <div className="fd-snapshots">
              {Array.from({ length: 5 }, (_, i) => (
                <i key={i} style={{ '--i': i } as React.CSSProperties} />
              ))}
              <span>{l('snapshot')}</span>
            </div>
          </>
        );
    }
  })();

  return (
    <div className="fd-stage" data-demo={id} key={`${id}-${run}`} aria-hidden="true">
      {scene}
    </div>
  );
}
