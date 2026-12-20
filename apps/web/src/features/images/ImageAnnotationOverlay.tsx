import { tr } from '../../app/tr';
import type { ImageAnnotation } from '@omnory/domain';
import { useRef, useState } from 'react';
import { useT } from '../../i18n';
import {
  type AnnotationStyle,
  type AnnotationTool,
  clampUnit,
  curvedArrowControlPoint,
  moveAnnotation,
  newAnnotationId,
  normalizeRect,
  resizeAnnotation,
  type ResizeHandle,
} from './annotations';

interface Props {
  annotations: readonly ImageAnnotation[];
  interactive?: boolean;
  tool?: AnnotationTool;
  style?: AnnotationStyle;
  selectedId?: string | null;
  disabled?: boolean;
  onSelect?: (id: string | null) => void;
  onAdd?: (annotation: ImageAnnotation) => void;
  onChange?: (id: string, patch: Partial<ImageAnnotation>) => void;
  onOcrRegion?: (annotation: ImageAnnotation) => void;
}

type DragState =
  | { mode: 'draw'; x1: number; y1: number; x2: number; y2: number }
  | { mode: 'move'; id: string; startX: number; startY: number; origin: ImageAnnotation }
  | { mode: 'resize'; id: string; handle: ResizeHandle; origin: ImageAnnotation };

const RECT_HANDLES: readonly ResizeHandle[] = ['nw', 'ne', 'sw', 'se'];

export function ImageAnnotationOverlay({
  annotations,
  interactive = false,
  tool = 'select',
  style,
  selectedId = null,
  disabled = false,
  onSelect,
  onAdd,
  onChange,
  onOcrRegion,
}: Props) {
  const t = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const visible = annotations.filter((a) => a.visible);

  const toUnit = (clientX: number, clientY: number) => {
    const rect = hostRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: clampUnit((clientX - rect.left) / rect.width),
      y: clampUnit((clientY - rect.top) / rect.height),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || disabled || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-ann-interactive]')) return;
    const pt = toUnit(e.clientX, e.clientY);
    if (tool === 'select') {
      onSelect?.(null);
      return;
    }
    if (tool === 'text' && style) {
      const created: ImageAnnotation = {
        id: newAnnotationId(),
        kind: 'text',
        x: clampUnit(pt.x),
        y: clampUnit(pt.y),
        text: t('studio.props.calloutPlaceholder'),
        color: style.color,
        opacity: style.opacity,
        thickness: style.thickness,
        rounded: style.rounded,
        shadow: style.shadow,
        visible: true,
      };
      onAdd?.(created);
      onSelect?.(created.id);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ mode: 'draw', x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || !interactive || disabled) return;
    const pt = toUnit(e.clientX, e.clientY);
    if (drag.mode === 'draw') {
      setDrag({ ...drag, x2: pt.x, y2: pt.y });
    } else if (drag.mode === 'move') {
      const moved = moveAnnotation(drag.origin, pt.x - drag.startX, pt.y - drag.startY);
      onChange?.(drag.id, { x: moved.x, y: moved.y, x2: moved.x2, y2: moved.y2 });
    } else if (drag.mode === 'resize') {
      const resized = resizeAnnotation(drag.origin, drag.handle, pt.x, pt.y);
      onChange?.(drag.id, {
        x: resized.x,
        y: resized.y,
        w: resized.w,
        h: resized.h,
        x2: resized.x2,
        y2: resized.y2,
      });
    }
  };

  const onPointerUp = () => {
    if (!drag || !interactive || disabled) return;
    if (drag.mode === 'draw' && style && tool !== 'select' && tool !== 'text') {
      if (tool === 'arrow') {
        const dist = Math.hypot(drag.x2 - drag.x1, drag.y2 - drag.y1);
        if (dist > 0.02) {
          const created: ImageAnnotation = {
            id: newAnnotationId(),
            kind: 'arrow',
            x: drag.x1,
            y: drag.y1,
            x2: drag.x2,
            y2: drag.y2,
            curved: style.curved,
            color: style.color,
            opacity: style.opacity,
            thickness: style.thickness,
            shadow: style.shadow,
            visible: true,
          };
          onAdd?.(created);
          onSelect?.(created.id);
        }
      } else {
        const rect = normalizeRect(drag.x1, drag.y1, drag.x2, drag.y2);
        if (rect.w > 0.02 && rect.h > 0.02) {
          const created: ImageAnnotation = {
            id: newAnnotationId(),
            kind: tool,
            ...rect,
            shape: tool === 'shape' ? style.shape : undefined,
            color: tool === 'ocr' ? '#38bdf8' : style.color,
            opacity: style.opacity,
            thickness: style.thickness,
            fill: style.fill,
            rounded: style.rounded,
            shadow: style.shadow,
            visible: true,
          };
          onAdd?.(created);
          onSelect?.(created.id);
          if (tool === 'ocr') onOcrRegion?.(created);
        }
      }
    }
    setDrag(null);
  };

  const startMove = (e: React.PointerEvent, ann: ImageAnnotation) => {
    if (!interactive || disabled || tool !== 'select') return;
    e.stopPropagation();
    onSelect?.(ann.id);
    const pt = toUnit(e.clientX, e.clientY);
    hostRef.current?.setPointerCapture(e.pointerId);
    setDrag({ mode: 'move', id: ann.id, startX: pt.x, startY: pt.y, origin: ann });
  };

  const startResize = (e: React.PointerEvent, ann: ImageAnnotation, handle: ResizeHandle) => {
    if (!interactive || disabled) return;
    e.stopPropagation();
    hostRef.current?.setPointerCapture(e.pointerId);
    setDrag({ mode: 'resize', id: ann.id, handle, origin: ann });
  };

  const draftAnnotation: ImageAnnotation | null =
    drag?.mode === 'draw' && style && tool !== 'select' && tool !== 'text'
      ? tool === 'arrow'
        ? {
            id: '__draft__',
            kind: 'arrow',
            x: drag.x1,
            y: drag.y1,
            x2: drag.x2,
            y2: drag.y2,
            curved: style.curved,
            color: style.color,
            opacity: style.opacity,
            thickness: style.thickness,
            shadow: style.shadow,
            visible: true,
          }
        : {
            id: '__draft__',
            kind: tool,
            ...normalizeRect(drag.x1, drag.y1, drag.x2, drag.y2),
            shape: tool === 'shape' ? style.shape : undefined,
            color: tool === 'ocr' ? '#38bdf8' : style.color,
            opacity: style.opacity,
            thickness: style.thickness,
            fill: style.fill,
            rounded: style.rounded,
            shadow: style.shadow,
            visible: true,
          }
      : null;

  const list = draftAnnotation ? [...visible, draftAnnotation] : visible;
  const selectedAnn = interactive ? (visible.find((a) => a.id === selectedId) ?? null) : null;

  if (!interactive && list.length === 0) return null;

  return (
    <div
      ref={hostRef}
      className="img-ann-overlay"
      data-interactive-layer={interactive || undefined}
      data-tool={interactive ? tool : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
    >
      <svg className="img-ann-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        {list.map((ann) => {
          if (ann.kind === 'text' || ann.kind === 'blur') return null;
          const isSelected = interactive && ann.id === selectedId;
          const x = ann.x * 1000;
          const y = ann.y * 1000;
          const w = (ann.w ?? 0) * 1000;
          const h = (ann.h ?? 0) * 1000;
          const strokeWidth = Math.max(2, ann.thickness * 1.4);
          const filter = ann.shadow ? 'drop-shadow(0 4px 8px rgba(0,0,0,0.45))' : undefined;

          if (ann.kind === 'arrow') {
            const x2 = (ann.x2 ?? ann.x) * 1000;
            const y2 = (ann.y2 ?? ann.y) * 1000;
            const cp = ann.curved ? curvedArrowControlPoint(x, y, x2, y2) : null;
            const angle = cp ? Math.atan2(y2 - cp.cy, x2 - cp.cx) : Math.atan2(y2 - y, x2 - x);
            const head = Math.max(18, strokeWidth * 3.4);
            const p1x = x2 - head * Math.cos(angle - Math.PI / 6);
            const p1y = y2 - head * Math.sin(angle - Math.PI / 6);
            const p2x = x2 - head * Math.cos(angle + Math.PI / 6);
            const p2y = y2 - head * Math.sin(angle + Math.PI / 6);
            return (
              <g
                key={ann.id}
                opacity={ann.opacity}
                style={{ filter, cursor: interactive && tool === 'select' ? 'move' : undefined }}
                className={isSelected ? 'is-selected' : undefined}
                onPointerDown={(e) => startMove(e, ann)}
              >
                {cp ? (
                  <path
                    d={`M ${x} ${y} Q ${cp.cx} ${cp.cy} ${x2} ${y2}`}
                    fill="none"
                    stroke={ann.color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : (
                  <line
                    x1={x}
                    y1={y}
                    x2={x2}
                    y2={y2}
                    stroke={ann.color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <polygon points={`${x2},${y2} ${p1x},${p1y} ${p2x},${p2y}`} fill={ann.color} />
              </g>
            );
          }

          if (ann.kind === 'shape' && ann.shape === 'ellipse') {
            return (
              <ellipse
                key={ann.id}
                cx={x + w / 2}
                cy={y + h / 2}
                rx={w / 2}
                ry={h / 2}
                stroke={ann.color}
                strokeWidth={strokeWidth}
                fill={ann.fill ? ann.color : 'none'}
                fillOpacity={ann.fill ? 0.16 : 0}
                opacity={ann.opacity}
                vectorEffect="non-scaling-stroke"
                style={{ filter, cursor: interactive && tool === 'select' ? 'move' : undefined }}
                className={isSelected ? 'is-selected' : undefined}
                onPointerDown={(e) => startMove(e, ann)}
              />
            );
          }

          return (
            <rect
              key={ann.id}
              x={x}
              y={y}
              width={w}
              height={h}
              rx={ann.rounded ? 14 : 0}
              stroke={ann.color}
              strokeWidth={strokeWidth}
              strokeDasharray={ann.kind === 'highlight' || ann.kind === 'ocr' ? '10 6' : undefined}
              fill={ann.fill ? ann.color : 'none'}
              fillOpacity={
                ann.fill ? (ann.kind === 'ocr' ? 0.12 : ann.kind === 'highlight' ? 0.2 : 0.14) : 0
              }
              opacity={ann.opacity}
              vectorEffect="non-scaling-stroke"
              style={{ filter, cursor: interactive && tool === 'select' ? 'move' : undefined }}
              className={isSelected ? 'is-selected' : undefined}
              onPointerDown={(e) => startMove(e, ann)}
            />
          );
        })}
      </svg>

      {list
        .filter((a) => a.kind === 'blur')
        .map((ann) => (
          <div
            key={ann.id}
            className="img-ann-blur"
            data-selected={(interactive && ann.id === selectedId) || undefined}
            style={{
              left: `${ann.x * 100}%`,
              top: `${ann.y * 100}%`,
              width: `${(ann.w ?? 0) * 100}%`,
              height: `${(ann.h ?? 0) * 100}%`,
              borderRadius: ann.rounded ? 8 : 2,
              opacity: ann.opacity,
            }}
            onPointerDown={(e) => startMove(e, ann)}
          />
        ))}

      {list
        .filter((a) => a.kind === 'ocr' && a.ocrText)
        .map((ann) => (
          <span
            key={`${ann.id}-tag`}
            className="img-ann-ocr-chip"
            style={{ left: `${ann.x * 100}%`, top: `${Math.max(0, ann.y * 100 - 4)}%` }}
          >
            OCR: {ann.ocrText!.slice(0, 32)}
          </span>
        ))}

      {list
        .filter((a) => a.kind === 'text')
        .map((ann) => {
          const isSelected = interactive && ann.id === selectedId;
          return (
            <div
              key={ann.id}
              className="img-ann-text"
              data-selected={isSelected || undefined}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                borderColor: ann.color,
                borderRadius: ann.rounded ? 999 : 6,
                opacity: ann.opacity,
                boxShadow: ann.shadow ? '0 4px 12px rgba(0,0,0,0.45)' : undefined,
              }}
              onPointerDown={(e) => startMove(e, ann)}
            >
              {isSelected && !disabled ? (
                <input
                  data-ann-interactive
                  className="img-ann-text-input"
                  aria-label={t('studio.props.calloutText')}
                  value={ann.text ?? ''}
                  onChange={(e) => onChange?.(ann.id, { text: e.target.value.slice(0, 500) })}
                />
              ) : (
                <span>{ann.text || t('studio.props.calloutPlaceholder')}</span>
              )}
            </div>
          );
        })}

      {interactive &&
        !disabled &&
        selectedAnn &&
        selectedAnn.kind !== 'text' &&
        (selectedAnn.kind === 'arrow' ? (
          <>
            <button
              type="button"
              data-ann-interactive
              className="img-ann-handle"
              aria-label={tr('tools.arrowStart')}
              style={{ left: `${selectedAnn.x * 100}%`, top: `${selectedAnn.y * 100}%` }}
              onPointerDown={(e) => startResize(e, selectedAnn, 'start')}
            />
            <button
              type="button"
              data-ann-interactive
              className="img-ann-handle"
              aria-label={tr('tools.arrowTip')}
              style={{
                left: `${(selectedAnn.x2 ?? selectedAnn.x) * 100}%`,
                top: `${(selectedAnn.y2 ?? selectedAnn.y) * 100}%`,
              }}
              onPointerDown={(e) => startResize(e, selectedAnn, 'end')}
            />
          </>
        ) : (
          RECT_HANDLES.map((handle) => {
            const left =
              handle === 'nw' || handle === 'sw'
                ? selectedAnn.x * 100
                : (selectedAnn.x + (selectedAnn.w ?? 0)) * 100;
            const top =
              handle === 'nw' || handle === 'ne'
                ? selectedAnn.y * 100
                : (selectedAnn.y + (selectedAnn.h ?? 0)) * 100;
            return (
              <button
                key={handle}
                type="button"
                data-ann-interactive
                className="img-ann-handle"
                data-handle={handle}
                aria-label={handle}
                style={{ left: `${left}%`, top: `${top}%` }}
                onPointerDown={(e) => startResize(e, selectedAnn, handle)}
              />
            );
          })
        ))}
    </div>
  );
}
