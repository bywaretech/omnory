import { type ComponentPropsWithRef, useLayoutEffect, useRef } from 'react';
import { shiftCaret } from './caret';

export function LiveInput({
  value,
  ref,
  ...props
}: Omit<ComponentPropsWithRef<'input'>, 'value'> & { value: string }) {
  const element = useRef<HTMLInputElement | null>(null);
  const node = element.current;
  const before =
    node && node === document.activeElement && node.value !== value
      ? { value: node.value, start: node.selectionStart ?? 0, end: node.selectionEnd ?? 0 }
      : null;

  useLayoutEffect(() => {
    if (!before) return;
    element.current?.setSelectionRange(
      shiftCaret(before.value, value, before.start),
      shiftCaret(before.value, value, before.end),
    );
  });

  return (
    <input
      {...props}
      value={value}
      ref={(next) => {
        element.current = next;
        if (typeof ref === 'function') ref(next);
        else if (ref) ref.current = next;
      }}
    />
  );
}
