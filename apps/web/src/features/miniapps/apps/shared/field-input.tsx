import type { MiniAppDocument } from '@omnory/domain';

type Field = MiniAppDocument['fields'][number];
type Value = string | number | boolean;

function coerceFieldValue(field: Field, input: HTMLInputElement): Value {
  if (field.type === 'checkbox') return input.checked;
  if (field.type === 'number') return input.value === '' ? '' : Number(input.value);
  return input.value;
}

export function FieldInput({
  field,
  value,
  disabled,
  label,
  className,
  onChange,
}: {
  field: Field;
  value: Value | undefined;
  disabled: boolean;
  label?: string;
  className?: string;
  onChange: (value: Value) => void;
}) {
  return (
    <input
      className={className}
      aria-label={label}
      type={field.type}
      inputMode={field.type === 'number' ? 'decimal' : undefined}
      disabled={disabled}
      required={field.required}
      checked={field.type === 'checkbox' ? Boolean(value) : undefined}
      value={field.type !== 'checkbox' ? String(value ?? '') : undefined}
      onChange={(e) => onChange(coerceFieldValue(field, e.target))}
    />
  );
}

export const updateRow = (
  rows: MiniAppDocument['rows'],
  index: number,
  key: string,
  value: Value,
): MiniAppDocument['rows'] => rows.map((row, i) => (i === index ? { ...row, [key]: value } : row));
