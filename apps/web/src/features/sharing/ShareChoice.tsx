import { useId, type ReactNode } from 'react';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
}

export function ShareChoice<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  layout,
}: {
  label: string;
  value: T;
  options: ChoiceOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  layout: 'cards' | 'segmented';
}) {
  const name = useId();
  return (
    <fieldset className="share-choice" data-layout={layout} disabled={disabled}>
      <legend className="ui-label">{label}</legend>
      <div className="share-choice-options">
        {options.map((option) => (
          <label key={option.value} className="share-option">
            <input
              type="radio"
              name={name}
              className="share-option-input"
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.icon && (
              <span className="share-option-icon" aria-hidden="true">
                {option.icon}
              </span>
            )}
            <span className="share-option-text">
              <span className="share-option-label">{option.label}</span>
              {option.hint && <span className="share-option-hint">{option.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
