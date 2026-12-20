import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';

export interface FieldCaret {
  id: string;
  color: string;
  at: number;
  end: number;
}

let context: CanvasRenderingContext2D | null = null;

function measurer(style: CSSStyleDeclaration): (text: string) => number {
  context ??= document.createElement('canvas').getContext('2d');
  if (!context) return () => 0;
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  if ('letterSpacing' in context)
    context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
  const ctx = context;
  return (text) => ctx.measureText(text).width;
}

function place(input: HTMLInputElement, caret: FieldCaret): CSSProperties | null {
  const style = getComputedStyle(input);
  const width = measurer(style);
  const px = (value: string) => parseFloat(value) || 0;
  const border = px(style.borderLeftWidth);
  const padding = px(style.paddingLeft);
  const inner =
    input.offsetWidth - border - px(style.borderRightWidth) - padding - px(style.paddingRight);
  const spare = Math.max(0, inner - width(input.value));
  const shift =
    style.textAlign === 'right' || style.textAlign === 'end'
      ? spare
      : style.textAlign === 'center'
        ? spare / 2
        : 0;
  const x = (position: number) =>
    padding + shift + width(input.value.slice(0, position)) - input.scrollLeft;
  const [from, to] = [x(Math.min(caret.at, caret.end)), x(Math.max(caret.at, caret.end))];
  const left = Math.max(padding, from);
  if (left > padding + inner + 1 || to < padding - 1) return null;
  const height = Math.min(input.offsetHeight, (parseFloat(style.fontSize) || 14) * 1.35);
  return {
    left: input.offsetLeft + border + left,
    top: input.offsetTop + (input.offsetHeight - height) / 2,
    width: Math.max(2, Math.min(to, padding + inner) - left),
    height,
    background: caret.at === caret.end ? caret.color : `${caret.color}40`,
  };
}

export function RemoteCarets({ field, carets }: { field: string; carets: FieldCaret[] }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [styles, setStyles] = useState<[string, CSSProperties][]>([]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const input = anchor.current?.parentElement?.querySelector<HTMLInputElement>(
      `input[data-field="${CSS.escape(field)}"]`,
    );
    const next = input
      ? carets.flatMap((caret): [string, CSSProperties][] => {
          const style = place(input, caret);
          return style ? [[caret.id, style]] : [];
        })
      : [];
    setStyles((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
  });

  return (
    <span ref={anchor} aria-hidden="true">
      {styles.map(([id, style]) => (
        <span key={id} className="presence-field-caret" style={style} />
      ))}
    </span>
  );
}
