import { tr } from '../../app/tr';
import {
  Activity,
  Link2,
  PenLine,
  ArrowRightLeft,
  Calculator,
  Code2,
  FileImage,
  FileStack,
  FileText,
  Notebook,
  Rows3,
  SlidersHorizontal,
  Table2,
  Workflow,
} from 'lucide-react';
const identities = {
  link: {
    label: 'Link',
    icon: Link2,
    get description() {
      return tr('tools.addressesNotesAndVideo');
    },
  },
  ink: {
    get label() {
      return tr('tools.drawing');
    },
    icon: PenLine,
    get description() {
      return tr('tools.aSpaceToDraw');
    },
  },
  form: {
    get label() {
      return tr('tools.form');
    },
    icon: FileText,
    get description() {
      return tr('tools.everyPieceOfInformationInItsPlace');
    },
  },
  file: {
    get label() {
      return tr('tools.files');
    },
    icon: FileStack,
    get description() {
      return tr('tools.yourOriginalAlwaysPreserved');
    },
  },
  table: {
    get label() {
      return tr('tools.table');
    },
    icon: Table2,
    get description() {
      return tr('tools.informationInPerspective');
    },
  },
  checklist: {
    label: 'Checklist',
    icon: Rows3,
    get description() {
      return tr('tools.oneStepAtATime');
    },
  },

  writer: {
    label: 'Writer',
    icon: FileText,
    get description() {
      return tr('tools.aPageForYourIdeas');
    },
  },
  notepad: {
    label: 'Notepad',
    icon: Notebook,
    get description() {
      return tr('tools.writeFindContinue');
    },
  },
  'code-studio': {
    label: 'Code Studio',
    icon: Code2,
    get description() {
      return tr('tools.yourProjectFileByFile');
    },
  },
  sheets: {
    label: 'Sheets',
    icon: Table2,
    get description() {
      return tr('tools.aGridForThinkingWithNumbers');
    },
  },
  tracker: {
    label: 'Tracker',
    icon: Rows3,
    get description() {
      return tr('tools.theRecordsAndNumbersThatMatter');
    },
  },
  calculator: {
    get label() {
      return tr('tools.calculator');
    },
    icon: Calculator,
    get description() {
      return tr('tools.quickCalculationsWithHistory');
    },
  },
  converter: {
    get label() {
      return tr('tools.converter');
    },
    icon: ArrowRightLeft,
    get description() {
      return tr('tools.formatDataAndTransformText');
    },
  },
  automation: {
    get label() {
      return tr('tools.workflows');
    },
    icon: Workflow,
    get description() {
      return tr('tools.smallStepsOneResult');
    },
  },
  live: {
    label: 'Live Object',
    icon: Activity,
    get description() {
      return tr('tools.trackAValueFromYourBoard');
    },
  },
  builder: {
    label: 'App Builder',
    icon: SlidersHorizontal,
    get description() {
      return tr('tools.designAToolYourWay');
    },
  },
  pdf: {
    label: 'PDF Studio',
    icon: FileStack,
    get description() {
      return tr('tools.readSplitAndCombineYourPages');
    },
  },
  image: {
    label: 'Image Studio',
    icon: FileImage,
    get description() {
      return tr('tools.aSpaceToWorkOnYourImage');
    },
  },
};
export function appIdentity(id: string) {
  return (
    identities[id as keyof typeof identities] ?? {
      label: 'Omnory',
      icon: FileText,
      description: tr('tools.yourContentOnTheBoard'),
    }
  );
}
export function AppGlyph({ id, small = false }: { id: string; small?: boolean }) {
  const Icon = appIdentity(id).icon;
  return (
    <span className={`app-glyph glyph-${id}${small ? ' app-glyph-small' : ''}`} aria-hidden="true">
      <Icon size={small ? 16 : 24} strokeWidth={1.6} />
    </span>
  );
}
export function AppArtwork({ id }: { id: string }) {
  return (
    <div className={`app-artwork artwork-${id}`} aria-hidden="true">
      {id === 'writer' ? (
        <div className="art-paper">
          <span>Aa</span>
          <i />
          <i />
          <i />
        </div>
      ) : id === 'notepad' ? (
        <div className="art-note">
          <span>{tr('tools.anIdea')}</span>
          <i />
          <i />
          <i />
        </div>
      ) : id === 'code-studio' ? (
        <div className="art-code">
          <span>
            01 <b>function</b> criar()
          </span>
          <span>02 &nbsp; return ideia;</span>
          <span>03 &#125;</span>
        </div>
      ) : id === 'sheets' ? (
        <div className="art-grid">
          {Array.from({ length: 15 }, (_, i) => (
            <i key={i}>{i === 7 ? 'ƒ' : i === 12 ? 'Σ' : ''}</i>
          ))}
        </div>
      ) : id === 'tracker' ? (
        <div className="art-tracker">
          <div className="art-tracker-kpi">
            <span>Σ</span>
            <strong>1.240</strong>
          </div>
          <div className="art-tracker-rows">
            <i />
            <i />
            <i />
          </div>
        </div>
      ) : id === 'calculator' ? (
        <div className="art-calculation">
          <span>x × y</span>
          <strong>=</strong>
        </div>
      ) : id === 'converter' ? (
        <div className="art-convert">
          <span>&#123;&#125;</span>
          <em>→</em>
          <span>CSV</span>
        </div>
      ) : id === 'automation' ? (
        <div className="art-flow">
          <i />
          <span>→</span>
          <i />
          <span>→</span>
          <i />
        </div>
      ) : id === 'live' ? (
        <div className="art-live">
          <span>↗</span>
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      ) : id === 'pdf' ? (
        <div className="art-pdf">
          <div className="art-pdf-back" />
          <div className="art-pdf-front">
            <span>PDF</span>
            <i />
            <i />
          </div>
        </div>
      ) : id === 'image' ? (
        <div className="art-image">
          <div className="art-image-frame">
            <span className="art-image-sun" />
            <span className="art-image-hill" />
          </div>
        </div>
      ) : id === 'builder' ? (
        <div className="art-builder">
          <span className="art-builder-pill" />
          <span className="art-builder-field" />
          <span className="art-builder-cta" />
        </div>
      ) : (
        <AppGlyph id={id} />
      )}
    </div>
  );
}
