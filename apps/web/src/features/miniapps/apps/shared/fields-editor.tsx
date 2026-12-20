import { tr } from '../../../../app/tr';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { slugifyFieldKey, type MiniAppField } from '../../runtime/fields';

const FIELD_TYPES: { id: MiniAppField['type']; label: string }[] = [
  {
    id: 'text',
    get label() {
      return tr('tools.text');
    },
  },
  {
    id: 'number',
    get label() {
      return tr('tools.number');
    },
  },
  {
    id: 'date',
    get label() {
      return tr('tools.date');
    },
  },
  {
    id: 'checkbox',
    get label() {
      return tr('tools.yesNo');
    },
  },
];

export function FieldsEditor({
  fields,
  disabled,
  onChange,
  showKeys = false,
}: {
  fields: MiniAppField[];
  disabled?: boolean;
  onChange: (next: MiniAppField[]) => void;
  showKeys?: boolean;
}) {
  const swap = (from: number, to: number) => {
    const next = [...fields];
    [next[from], next[to]] = [next[to]!, next[from]!];
    onChange(next);
  };

  const add = () => {
    const taken = new Set(fields.map((f) => f.key));
    const label = tr('tools.fieldNumber', { number: fields.length + 1 });
    const key = slugifyFieldKey(label, taken);
    onChange([...fields, { key, label, type: 'text', required: false }]);
  };

  return (
    <div className="ma-fields-editor">
      <div className="ma-fields-list">
        {fields.map((field, i) => (
          <div className="ma-field-row" key={field.key}>
            <div className="ma-field-row-main">
              <label className="ma-field-mini">
                <span className="sr-only">
                  {tr('tools.fieldLabel')} {i + 1}
                </span>
                <input
                  className="ui-input"
                  disabled={disabled}
                  maxLength={80}
                  placeholder={tr('tools.fieldName')}
                  value={field.label}
                  onChange={(e) =>
                    onChange(
                      fields.map((item, n) =>
                        n === i ? { ...item, label: e.target.value } : item,
                      ),
                    )
                  }
                />
              </label>
              <label className="ma-field-mini">
                <span className="sr-only">
                  {tr('tools.fieldType')} {i + 1}
                </span>
                <select
                  className="ui-input"
                  disabled={disabled}
                  value={field.type}
                  onChange={(e) =>
                    onChange(
                      fields.map((item, n) =>
                        n === i ? { ...item, type: e.target.value as MiniAppField['type'] } : item,
                      ),
                    )
                  }
                >
                  {FIELD_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ma-field-row-meta">
              <label className="ma-check-inline">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={field.required}
                  onChange={(e) =>
                    onChange(
                      fields.map((item, n) =>
                        n === i ? { ...item, required: e.target.checked } : item,
                      ),
                    )
                  }
                />
                <span>{tr('tools.required')}</span>
              </label>
              {showKeys && <code className="ma-key-badge">{field.key}</code>}
              <span className="ma-field-row-actions">
                <button
                  type="button"
                  className="ma-tool"
                  aria-label={tr('tools.moveFieldUp', { number: i + 1 })}
                  disabled={disabled || i === 0}
                  onClick={() => swap(i, i - 1)}
                >
                  <ArrowUp size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ma-tool"
                  aria-label={tr('tools.moveFieldDown', { number: i + 1 })}
                  disabled={disabled || i === fields.length - 1}
                  onClick={() => swap(i, i + 1)}
                >
                  <ArrowDown size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ma-icon-danger"
                  aria-label={tr('tools.removeFieldNumber', { number: i + 1 })}
                  disabled={disabled || fields.length <= 1}
                  onClick={() => onChange(fields.filter((_, n) => n !== i))}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </span>
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="ma-add-field-btn"
        disabled={disabled || fields.length >= 100}
        onClick={add}
      >
        <Plus size={14} aria-hidden="true" /> {tr('tools.addField2')}
      </button>
    </div>
  );
}
