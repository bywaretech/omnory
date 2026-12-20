import { type BlockContent, type RichNode, uuidv7 } from '@omnory/domain';
import type { Locale } from '../../i18n';

export type TemplateId =
  'meeting' | 'brief' | 'daily' | 'weekly' | 'study' | 'kanban' | 'okr' | 'retro' | 'journal';
export const TEMPLATE_IDS: readonly TemplateId[] = [
  'meeting',
  'daily',
  'weekly',
  'brief',
  'study',
  'kanban',
  'okr',
  'retro',
  'journal',
];

interface TemplateLayout {
  frames: { x: number; y: number; w: number; h: number; title: string }[];
  items: { content: BlockContent; x: number; y: number; w?: number }[];
}

const text = (value: string): RichNode => ({ type: 'text', text: value });
const h = (level: 1 | 2 | 3, value: string): RichNode => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});
const p = (value = ''): RichNode =>
  value ? { type: 'paragraph', content: [text(value)] } : { type: 'paragraph' };
const bullets = (values: readonly string[]): RichNode => ({
  type: 'bulletList',
  content: values.map((v) => ({ type: 'listItem', content: [p(v)] })),
});
const tasks = (values: readonly string[]): RichNode => ({
  type: 'taskList',
  content: values.map((v) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(v)] })),
});
const note = (...nodes: RichNode[]): BlockContent => ({
  kind: 'text',
  doc: { type: 'doc', content: nodes },
});
const checklist = (title: string, items: readonly string[]): BlockContent => ({
  kind: 'checklist',
  title,
  items: items.map((value) => ({ id: uuidv7(), text: value, done: false })),
});

const COPY = {
  'pt-BR': {
    meeting: 'Ata de reunião',
    participants: 'Participantes',
    agenda: 'Pauta',
    decisions: 'Decisões',
    next: 'Próximos passos',
    actions: 'Ações',
    topic: 'Tópico',
    owner: 'Responsável — tarefa',
    brief: 'Briefing',
    goal: 'Objetivo',
    goalHint: 'Qual problema estamos resolvendo e como saberemos que deu certo?',
    audience: 'Público',
    audienceHint: 'Quem usa, em que contexto, com quais necessidades.',
    scope: 'Escopo',
    inScope: 'Dentro do escopo',
    outScope: 'Fora do escopo',
    deadlines: ['Entrega', 'Data', 'Responsável'],
    milestones: ['Kickoff', 'Protótipo', 'Lançamento'],
    daily: 'Daily',
    yesterday: 'Ontem',
    today: 'Hoje',
    blockers: 'Bloqueios',
    week: 'Semana de',
    priorities: 'Prioridades da semana',
    days: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'],
    study: 'Estudo',
    summary: 'Resumo',
    concepts: 'Conceitos-chave',
    questions: 'Dúvidas',
    review: 'Revisão espaçada',
    reviews: ['Revisar em 1 dia', 'Revisar em 7 dias', 'Revisar em 30 dias'],
    columns: ['A fazer', 'Fazendo', 'Feito'],
    card: 'Nova tarefa #kanban',
    okr: 'OKRs do trimestre',
    objective: 'Objetivo',
    keyResultsTitle: 'Resultados-chave',
    keyResults: ['Resultado-chave 1', 'Resultado-chave 2', 'Resultado-chave 3'],
    initiatives: 'Iniciativas',
    retroColumns: ['O que foi bem', 'O que melhorar', 'Ações'],
    retroCard: 'Escreva um ponto #retro',
    journal: 'Diário',
    gratitude: 'Sou grato por',
    highlight: 'Destaque do dia',
    learned: 'O que aprendi',
    mood: 'Humor (1–5)',
    tagMeeting: '#reuniao',
    tagStudy: '#estudo',
  },
  'en-US': {
    meeting: 'Meeting notes',
    participants: 'Attendees',
    agenda: 'Agenda',
    decisions: 'Decisions',
    next: 'Next steps',
    actions: 'Action items',
    topic: 'Topic',
    owner: 'Owner — task',
    brief: 'Brief',
    goal: 'Goal',
    goalHint: 'What problem are we solving and how will we know it worked?',
    audience: 'Audience',
    audienceHint: 'Who uses it, in what context, with which needs.',
    scope: 'Scope',
    inScope: 'In scope',
    outScope: 'Out of scope',
    deadlines: ['Deliverable', 'Date', 'Owner'],
    milestones: ['Kickoff', 'Prototype', 'Launch'],
    daily: 'Daily',
    yesterday: 'Yesterday',
    today: 'Today',
    blockers: 'Blockers',
    week: 'Week of',
    priorities: 'Weekly priorities',
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    study: 'Study',
    summary: 'Summary',
    concepts: 'Key concepts',
    questions: 'Questions',
    review: 'Spaced review',
    reviews: ['Review in 1 day', 'Review in 7 days', 'Review in 30 days'],
    columns: ['To do', 'Doing', 'Done'],
    card: 'New task #kanban',
    okr: 'Quarterly OKRs',
    objective: 'Objective',
    keyResultsTitle: 'Key results',
    keyResults: ['Key result 1', 'Key result 2', 'Key result 3'],
    initiatives: 'Initiatives',
    retroColumns: ['What went well', 'What to improve', 'Actions'],
    retroCard: 'Write a point #retro',
    journal: 'Journal',
    gratitude: 'I am grateful for',
    highlight: 'Highlight of the day',
    learned: 'What I learned',
    mood: 'Mood (1–5)',
    tagMeeting: '#meeting',
    tagStudy: '#study',
  },
} as const;

export function buildTemplate(id: TemplateId, locale: Locale, now = new Date()): TemplateLayout {
  const c = COPY[locale];
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(now);
  switch (id) {
    case 'meeting':
      return {
        frames: [],
        items: [
          {
            x: 0,
            y: 0,
            w: 380,
            content: note(
              h(1, `${c.meeting} — ${date}`),
              h(3, c.participants),
              p(),
              h(3, c.agenda),
              bullets([`${c.topic} 1`, `${c.topic} 2`]),
              h(3, c.decisions),
              bullets(['']),
              p(c.tagMeeting),
            ),
          },
          { x: 412, y: 0, w: 300, content: checklist(c.actions, [c.owner, c.owner]) },
        ],
      };
    case 'brief':
      return {
        frames: [{ x: 0, y: 0, w: 1060, h: 520, title: `${c.brief}` }],
        items: [
          { x: 32, y: 32, w: 320, content: note(h(2, c.goal), p(c.goalHint)) },
          { x: 372, y: 32, w: 320, content: note(h(2, c.audience), p(c.audienceHint)) },
          {
            x: 712,
            y: 32,
            w: 316,
            content: note(
              h(2, c.scope),
              h(3, c.inScope),
              bullets(['']),
              h(3, c.outScope),
              bullets(['']),
            ),
          },
          {
            x: 32,
            y: 260,
            w: 660,
            content: {
              kind: 'table',
              header: true,
              rows: [[...c.deadlines], ...c.milestones.map((m) => [m, '', ''])],
            },
          },
        ],
      };
    case 'daily':
      return {
        frames: [],
        items: [
          {
            x: 0,
            y: 0,
            w: 360,
            content: note(
              h(2, `${c.daily} — ${date}`),
              h(3, c.yesterday),
              tasks(['']),
              h(3, c.today),
              tasks(['']),
              h(3, c.blockers),
              bullets(['']),
              p('#daily'),
            ),
          },
        ],
      };
    case 'weekly': {
      const monday = new Date(now);
      monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const label = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(
        monday,
      );
      return {
        frames: [{ x: 0, y: 0, w: 1660, h: 460, title: `${c.week} ${label}` }],
        items: [
          { x: 32, y: 32, w: 1596, content: note(h(2, c.priorities), tasks(['', '', ''])) },
          ...c.days.map((day, i) => ({
            x: 32 + i * 324,
            y: 220,
            w: 300,
            content: checklist(day, ['']),
          })),
        ],
      };
    }
    case 'study':
      return {
        frames: [],
        items: [
          {
            x: 0,
            y: 0,
            w: 420,
            content: note(
              h(1, `${c.study}: `),
              h(3, c.summary),
              p(),
              h(3, c.concepts),
              bullets(['']),
              h(3, c.questions),
              bullets(['']),
              p(c.tagStudy),
            ),
          },
          { x: 452, y: 0, w: 280, content: checklist(c.review, [...c.reviews]) },
        ],
      };
    case 'kanban':
      return {
        frames: c.columns.map((title, i) => ({ x: i * 360, y: 0, w: 336, h: 560, title })),
        items: [{ x: 24, y: 24, w: 288, content: note(p(c.card)) }],
      };
    case 'okr':
      return {
        frames: [{ x: 0, y: 0, w: 760, h: 420, title: c.okr }],
        items: [
          { x: 32, y: 32, w: 340, content: note(h(2, c.objective), p()) },
          { x: 392, y: 32, w: 336, content: checklist(c.keyResultsTitle, [...c.keyResults]) },
          { x: 32, y: 220, w: 340, content: note(h(3, c.initiatives), bullets(['', ''])) },
        ],
      };
    case 'retro':
      return {
        frames: c.retroColumns.map((title, i) => ({ x: i * 360, y: 0, w: 336, h: 460, title })),
        items: [{ x: 24, y: 24, w: 288, content: note(p(c.retroCard)) }],
      };
    case 'journal':
      return {
        frames: [],
        items: [
          {
            x: 0,
            y: 0,
            w: 380,
            content: note(
              h(2, `${c.journal} — ${date}`),
              h(3, c.gratitude),
              bullets(['']),
              h(3, c.highlight),
              p(),
              h(3, c.learned),
              p(),
              h(3, c.mood),
              p(),
            ),
          },
        ],
      };
  }
}

export function layoutBounds(layout: TemplateLayout) {
  const rects = [
    ...layout.frames,
    ...layout.items.map((i) => ({ x: i.x, y: i.y, w: i.w ?? 320, h: 200 })),
  ];
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
