import { tr } from '../../../app/tr';
import type { MiniAppDocument } from '@omnory/domain';

export type MiniAppField = MiniAppDocument['fields'][number];

export function slugifyFieldKey(label: string, taken: ReadonlySet<string>): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[^a-z]+/, '')
    .slice(0, 26);
  const root = base || 'campo';
  if (!taken.has(root)) return root;
  let i = 2;
  while (taken.has(`${root}_${i}`)) i++;
  return `${root}_${i}`;
}

export interface BuilderTemplate {
  id: string;
  label: string;
  description: string;
  mode: 'form' | 'tracker' | 'calculator';
  title: string;
  fields: MiniAppField[];
  expression: string;
}

export const BUILDER_TEMPLATES: BuilderTemplate[] = [
  {
    id: 'gastos',
    get label() {
      return tr('tools.expenseTracker');
    },
    get description() {
      return tr('tools.recordExpensesWithDatesAndAutomaticTotals');
    },
    mode: 'tracker',
    get title() {
      return tr('tools.expenseTracker');
    },
    fields: [
      {
        key: 'descricao',
        get label() {
          return tr('tools.description');
        },
        type: 'text',
        required: true,
      },
      { key: 'valor', label: 'Valor', type: 'number', required: true },
      {
        key: 'data',
        get label() {
          return tr('tools.date');
        },
        type: 'date',
        required: false,
      },
      {
        key: 'pago',
        get label() {
          return tr('tools.paid');
        },
        type: 'checkbox',
        required: false,
      },
    ],
    expression: '',
  },
  {
    id: 'margem',
    get label() {
      return tr('tools.priceWithMargin');
    },
    get description() {
      return tr('tools.calculateTheFinalPriceFromCostAndMargin');
    },
    mode: 'calculator',
    get title() {
      return tr('tools.priceWithMargin');
    },
    fields: [
      {
        key: 'custo',
        get label() {
          return tr('tools.cost');
        },
        type: 'number',
        required: true,
      },
      {
        key: 'margem',
        get label() {
          return tr('tools.margin');
        },
        type: 'number',
        required: true,
      },
    ],
    expression: 'custo * (1 + margem / 100)',
  },
  {
    id: 'orcamento',
    get label() {
      return tr('tools.projectBudget');
    },
    get description() {
      return tr('tools.multiplyEstimatedHoursByYourHourlyRate');
    },
    mode: 'calculator',
    get title() {
      return tr('tools.projectBudget');
    },
    fields: [
      {
        key: 'horas',
        get label() {
          return tr('tools.hours');
        },
        type: 'number',
        required: true,
      },
      {
        key: 'valor_hora',
        get label() {
          return tr('tools.hourlyRate');
        },
        type: 'number',
        required: true,
      },
      {
        key: 'desconto',
        get label() {
          return tr('tools.discount');
        },
        type: 'number',
        required: false,
      },
    ],
    expression: 'horas * valor_hora - desconto',
  },
  {
    id: 'briefing',
    get label() {
      return tr('tools.quickBrief');
    },
    get description() {
      return tr('tools.structuredFormForCapturingDecisions');
    },
    mode: 'form',
    get title() {
      return tr('tools.quickBrief');
    },
    fields: [
      {
        key: 'projeto',
        get label() {
          return tr('tools.project');
        },
        type: 'text',
        required: true,
      },
      {
        key: 'prazo',
        get label() {
          return tr('tools.deadline');
        },
        type: 'date',
        required: false,
      },
      {
        key: 'orcamento',
        get label() {
          return tr('tools.budget');
        },
        type: 'number',
        required: false,
      },
      {
        key: 'aprovado',
        get label() {
          return tr('tools.approved');
        },
        type: 'checkbox',
        required: false,
      },
    ],
    expression: '',
  },
];

export function formatFormSummary(
  title: string,
  fields: readonly MiniAppField[],
  row: Record<string, string | number | boolean>,
): string {
  const lines = [title, ''];
  for (const field of fields) {
    const raw = row[field.key];
    const formatted =
      field.type === 'checkbox'
        ? raw
          ? tr('tools.yes')
          : tr('tools.no')
        : raw === undefined || raw === ''
          ? '—'
          : String(raw);
    lines.push(`${field.label}: ${formatted}`);
  }
  return lines.join('\n');
}
