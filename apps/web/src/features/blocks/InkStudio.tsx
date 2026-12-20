import {
  type Block,
  type InkBackground,
  type InkColor,
  type InkContent,
  type InkStroke,
  type InkText,
  uuidv7,
} from '@omnory/domain';
import { MenuButton } from '@omnory/ui';
import { simplifyPoints, smoothPath } from '@omnory/workspace';
import {
  ArrowUpRight,
  BoxSelect,
  Circle,
  Download,
  Eraser,
  Grid3x3,
  ImageDown,
  Maximize,
  Minus,
  MousePointer2,
  PenLine,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { AppStatusBar } from '../miniapps/shell/app-status-bar';
import { AppToolbar, ToolbarButton, ToolbarGroup } from '../miniapps/shell/app-toolbar';
import {
  arrowStrokes,
  type Box,
  boxesIntersect,
  clientToSvgPoint,
  computeStudioViewBox,
  ellipsePoints,
  hitTestStroke,
  INK_COLORS,
  INK_WIDTHS,
  inkContentBounds,
  type InkTool,
  type InkViewBox,
  normalizeBox,
  rectPoints,
  strokeBox,
  strokeTouchesBox,
  textBox,
  translateStroke,
} from './ink-helpers';

const FALLBACK_W = 1040;
const FALLBACK_H = 600;
const BACKGROUNDS: readonly InkBackground[] = ['plain', 'dots', 'grid', 'lines'];
const MIN_SCALE = 0.1;
const MAX_SCALE = 8;

function colorHexFor(color: InkColor, styles: CSSStyleDeclaration): string {
  switch (color) {
    case 'accent':
      return styles.getPropertyValue('--accent').trim() || '#8b5cf6';
    case 'red':
      return styles.getPropertyValue('--tag-red').trim() || '#ef4444';
    case 'green':
      return styles.getPropertyValue('--tag-green').trim() || '#22c55e';
    case 'amber':
      return styles.getPropertyValue('--tag-amber').trim() || '#eab308';
    default:
      return styles.getPropertyValue('--text').trim() || '#f1f2f6';
  }
}

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Gesture =
  | { mode: 'draw'; startX: number; startY: number; pts: number[]; draft: InkStroke[] }
  | { mode: 'erase' }
  | { mode: 'area' | 'marquee'; startX: number; startY: number; additive: boolean }
  | { mode: 'move'; startX: number; startY: number }
  | { mode: 'pan'; clientX: number; clientY: number; vb: InkViewBox };

interface Selection {
  strokes: ReadonlySet<number>;
  texts: ReadonlySet<string>;
}

const EMPTY_SELECTION: Selection = { strokes: new Set(), texts: new Set() };

interface TextDraft {
  id: string | null;
  x: number;
  y: number;
  value: string;
  size: number;
  color: InkColor;
}

export function InkStudio({ block }: { block: Block & { content: InkContent } }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const draftPath0Ref = useRef<SVGPathElement>(null);
  const draftPath1Ref = useRef<SVGPathElement>(null);
  const draftRectRef = useRef<SVGRectElement>(null);

  const [tool, setTool] = useState<InkTool>('pen');
  const [color, setColor] = useState<InkColor>('ink');
  const [width, setWidth] = useState<number>(4);
  const [isDrawing, setIsDrawing] = useState(false);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const [offset, setOffset] = useState<{ dx: number; dy: number } | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const space = useRef(false);

  const content = block.content;
  const strokes = content.strokes;
  const texts = useMemo(() => content.texts ?? [], [content.texts]);
  const background = content.background ?? 'grid';
  const locked = block.locked;
  const contentRef = useRef(content);
  contentRef.current = content;

  const [viewBox, setViewBox] = useState<InkViewBox>(() =>
    computeStudioViewBox(strokes, FALLBACK_W, FALLBACK_H),
  );
  const viewBoxRef = useRef(viewBox);
  viewBoxRef.current = viewBox;
  const initializedForBlock = useRef<string | null>(null);
  const gesture = useRef<Gesture | null>(null);

  const fitView = (w: number, h: number) => {
    const bounds = inkContentBounds(contentRef.current);
    if (!bounds) return { x: 0, y: 0, w, h };
    const pad = 48;
    const scale = Math.max(1, (bounds.w + pad * 2) / w, (bounds.h + pad * 2) / h);
    return {
      x: bounds.x + bounds.w / 2 - (w * scale) / 2,
      y: bounds.y + bounds.h / 2 - (h * scale) / 2,
      w: w * scale,
      h: h * scale,
    };
  };

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const sync = (w: number, h: number) => {
      if (w < 4 || h < 4) return;
      if (initializedForBlock.current !== block.id) {
        initializedForBlock.current = block.id;
        setViewBox(fitView(w, h));
        return;
      }
      const oldW = Number(stage.dataset['lastW'] || w);
      stage.dataset['lastW'] = String(w);
      setViewBox((prev) => {
        const ratio = prev.w / Math.max(1, oldW);
        const nextW = w * ratio;
        const nextH = h * ratio;
        if (Math.abs(nextW - prev.w) < 0.5 && Math.abs(nextH - prev.h) < 0.5) return prev;
        const cx = prev.x + prev.w / 2;
        const cy = prev.y + prev.h / 2;
        return { x: cx - nextW / 2, y: cy - nextH / 2, w: nextW, h: nextH };
      });
    };
    sync(stage.clientWidth, stage.clientHeight);
    stage.dataset['lastW'] = String(stage.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) sync(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [block.id]);

  const scaleNow = () => {
    const rect = svgRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? viewBoxRef.current.w / rect.width : 1;
  };

  const zoomBy = (factor: number, clientX?: number, clientY?: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    setViewBox((vb) => {
      const current = rect.width / vb.w;
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current * factor));
      const f = current / next;
      const px = clientX ?? rect.left + rect.width / 2;
      const py = clientY ?? rect.top + rect.height / 2;
      const anchor = clientToSvgPoint(px, py, rect, vb);
      const w = vb.w * f;
      const h = vb.h * f;
      return {
        x: anchor.x - (anchor.x - vb.x) * f,
        y: anchor.y - (anchor.y - vb.y) * f,
        w,
        h,
      };
    });
  };

  const fitAll = () => {
    const stage = stageRef.current;
    if (stage) setViewBox(fitView(stage.clientWidth, stage.clientHeight));
  };

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01), e.clientX, e.clientY);
        return;
      }
      const s = scaleNow();
      setViewBox((vb) => ({ ...vb, x: vb.x + e.deltaX * s, y: vb.y + e.deltaY * s }));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  const commit = (patch: Partial<InkContent>) => {
    if (locked) return;
    const next: InkContent = { ...contentRef.current, ...patch, kind: 'ink' };
    if (next.texts && next.texts.length === 0) delete next.texts;
    contentRef.current = next;
    actions.updateContent(block.id, next, `ink:${block.id}`);
  };

  const paintDraft = (items: readonly InkStroke[]) => {
    const refs = [draftPath0Ref.current, draftPath1Ref.current];
    for (let i = 0; i < refs.length; i++) {
      const el = refs[i];
      if (!el) continue;
      const stroke = items[i];
      if (!stroke || stroke.points.length < 2) {
        el.setAttribute('d', '');
        el.removeAttribute('data-color');
        continue;
      }
      el.setAttribute('d', smoothPath(stroke.points));
      el.setAttribute('stroke-width', String(stroke.width));
      el.setAttribute('data-color', stroke.color);
    }
  };

  const paintRect = (box: Box | null) => {
    const el = draftRectRef.current;
    if (!el) return;
    if (!box) {
      el.setAttribute('width', '0');
      el.setAttribute('height', '0');
      return;
    }
    el.setAttribute('x', String(box.x));
    el.setAttribute('y', String(box.y));
    el.setAttribute('width', String(box.w));
    el.setAttribute('height', String(box.h));
    el.setAttribute('stroke-width', String(1.5 * scaleNow()));
  };

  const textAt = (x: number, y: number): InkText | null => {
    for (let i = texts.length - 1; i >= 0; i--) {
      const label = texts[i]!;
      const b = textBox(label);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return label;
    }
    return null;
  };

  const strokeAt = (x: number, y: number): number => {
    const radius = Math.max(8 * scaleNow(), 4);
    for (let i = strokes.length - 1; i >= 0; i--)
      if (hitTestStroke(strokes[i]!, x, y, radius)) return i;
    return -1;
  };

  const eraseAt = (x: number, y: number) => {
    const current = contentRef.current;
    const radius = Math.max(12, width * 2) * Math.max(1, scaleNow());
    const remaining = current.strokes.filter((s) => !hitTestStroke(s, x, y, radius));
    const hitText = textAt(x, y);
    if (remaining.length !== current.strokes.length || hitText)
      commit({
        strokes: remaining,
        texts: (current.texts ?? []).filter((l) => l.id !== hitText?.id),
      });
  };

  const selectionBox = useMemo((): Box | null => {
    const boxes: Box[] = [];
    for (const i of selection.strokes) if (strokes[i]) boxes.push(strokeBox(strokes[i]!));
    for (const label of texts) if (selection.texts.has(label.id)) boxes.push(textBox(label));
    if (boxes.length === 0) return null;
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return {
      x,
      y,
      w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
      h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
    };
  }, [selection, strokes, texts]);

  const deleteSelection = () => {
    if (selection.strokes.size === 0 && selection.texts.size === 0) return;
    commit({
      strokes: strokes.filter((_, i) => !selection.strokes.has(i)),
      texts: texts.filter((l) => !selection.texts.has(l.id)),
    });
    setSelection(EMPTY_SELECTION);
  };

  const commitText = (draft: TextDraft | null) => {
    setTextDraft(null);
    if (!draft) return;
    const value = draft.value.replace(/\s+$/, '').slice(0, 2000);
    const others = texts.filter((l) => l.id !== draft.id);
    if (!value) {
      if (draft.id) commit({ texts: others });
      return;
    }
    const label: InkText = {
      id: draft.id ?? uuidv7(),
      x: draft.x,
      y: draft.y,
      text: value,
      size: draft.size,
      color: draft.color,
    };
    commit({ texts: [...others, label] });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const pt = clientToSvgPoint(e.clientX, e.clientY, rect, viewBoxRef.current);
    if (
      e.button === 1 ||
      space.current ||
      (e.button === 0 && e.pointerType === 'touch' && e.isPrimary === false)
    ) {
      e.preventDefault();
      svg.setPointerCapture(e.pointerId);
      gesture.current = {
        mode: 'pan',
        clientX: e.clientX,
        clientY: e.clientY,
        vb: viewBoxRef.current,
      };
      return;
    }
    if (locked || e.button !== 0) return;
    e.preventDefault();
    if (textDraft) {
      commitText(textDraft);
      return;
    }
    svg.setPointerCapture(e.pointerId);

    if (tool === 'select') {
      const label = textAt(pt.x, pt.y);
      const index = label ? -1 : strokeAt(pt.x, pt.y);
      if (label || index >= 0) {
        const hitSelected = label ? selection.texts.has(label.id) : selection.strokes.has(index);
        if (!hitSelected) {
          const base = e.shiftKey ? selection : EMPTY_SELECTION;
          setSelection({
            strokes: index >= 0 ? new Set([...base.strokes, index]) : base.strokes,
            texts: label ? new Set([...base.texts, label.id]) : base.texts,
          });
        }
        gesture.current = { mode: 'move', startX: pt.x, startY: pt.y };
        return;
      }
      if (!e.shiftKey) setSelection(EMPTY_SELECTION);
      gesture.current = { mode: 'marquee', startX: pt.x, startY: pt.y, additive: e.shiftKey };
      return;
    }
    if (tool === 'text') {
      svg.releasePointerCapture(e.pointerId);
      const label = textAt(pt.x, pt.y);
      const size = Math.round(14 + width * 2.5) * Math.max(1, Math.round(scaleNow()));
      setTextDraft(
        label
          ? {
              id: label.id,
              x: label.x,
              y: label.y,
              value: label.text,
              size: label.size,
              color: label.color,
            }
          : { id: null, x: pt.x, y: pt.y + size * 0.4, value: '', size, color },
      );
      return;
    }
    if (tool === 'area') {
      gesture.current = { mode: 'area', startX: pt.x, startY: pt.y, additive: false };
      return;
    }
    if (tool === 'eraser') {
      gesture.current = { mode: 'erase' };
      eraseAt(pt.x, pt.y);
      return;
    }
    const pts = [pt.x, pt.y];
    const initial: InkStroke[] = [{ points: pts, width, color }];
    gesture.current = { mode: 'draw', startX: pt.x, startY: pt.y, pts, draft: initial };
    setIsDrawing(true);
    paintDraft(initial);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    const svg = svgRef.current;
    if (!active || !svg) return;
    const rect = svg.getBoundingClientRect();
    const vb = viewBoxRef.current;

    if (active.mode === 'pan') {
      const s = active.vb.w / rect.width;
      setViewBox({
        ...active.vb,
        x: active.vb.x - (e.clientX - active.clientX) * s,
        y: active.vb.y - (e.clientY - active.clientY) * s,
      });
      return;
    }
    if (locked) return;
    const samples = e.nativeEvent.getCoalescedEvents?.();
    const events = samples && samples.length > 0 ? samples : [e.nativeEvent];
    const pt = clientToSvgPoint(e.clientX, e.clientY, rect, vb);

    switch (active.mode) {
      case 'erase':
        for (const ev of events) {
          const p = clientToSvgPoint(ev.clientX, ev.clientY, rect, vb);
          eraseAt(p.x, p.y);
        }
        return;
      case 'area':
      case 'marquee':
        paintRect(normalizeBox(active.startX, active.startY, pt.x, pt.y));
        return;
      case 'move':
        setOffset({ dx: pt.x - active.startX, dy: pt.y - active.startY });
        return;
      case 'draw':
        break;
    }

    if (tool === 'pen') {
      const { pts } = active;
      let added = false;
      for (const ev of events) {
        const p = clientToSvgPoint(ev.clientX, ev.clientY, rect, vb);
        const lastX = pts[pts.length - 2] ?? active.startX;
        const lastY = pts[pts.length - 1] ?? active.startY;
        if (Math.hypot(p.x - lastX, p.y - lastY) < 1.5 * scaleNow()) continue;
        pts.push(p.x, p.y);
        added = true;
      }
      if (!added) return;
      active.draft = [{ points: pts, width, color }];
      paintDraft(active.draft);
      return;
    }
    const { startX, startY } = active;
    if (tool === 'line') active.draft = [{ points: [startX, startY, pt.x, pt.y], width, color }];
    else if (tool === 'arrow')
      active.draft = arrowStrokes(startX, startY, pt.x, pt.y, width, color);
    else if (tool === 'rect')
      active.draft = [{ points: rectPoints(startX, startY, pt.x, pt.y), width, color }];
    else if (tool === 'ellipse')
      active.draft = [{ points: ellipsePoints(startX, startY, pt.x, pt.y), width, color }];
    paintDraft(active.draft);
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!active) return;
    const svg = svgRef.current;
    if (svg?.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    gesture.current = null;
    const pt = svg
      ? clientToSvgPoint(e.clientX, e.clientY, svg.getBoundingClientRect(), viewBoxRef.current)
      : { x: 0, y: 0 };

    if (active.mode === 'pan' || active.mode === 'erase') return;
    if (active.mode === 'move') {
      const move = offset;
      setOffset(null);
      if (!move || (Math.abs(move.dx) < 0.5 && Math.abs(move.dy) < 0.5)) return;
      commit({
        strokes: strokes.map((s, i) =>
          selection.strokes.has(i) ? translateStroke(s, move.dx, move.dy) : s,
        ),
        texts: texts.map((l) =>
          selection.texts.has(l.id) ? { ...l, x: l.x + move.dx, y: l.y + move.dy } : l,
        ),
      });
      return;
    }
    if (active.mode === 'area' || active.mode === 'marquee') {
      paintRect(null);
      const box = normalizeBox(active.startX, active.startY, pt.x, pt.y);
      if (box.w < 2 && box.h < 2) return;
      if (active.mode === 'area') {
        commit({
          strokes: strokes.filter((s) => !strokeTouchesBox(s, box)),
          texts: texts.filter((l) => !boxesIntersect(textBox(l), box)),
        });
        return;
      }
      const hitStrokes = new Set<number>(active.additive ? selection.strokes : []);
      strokes.forEach((s, i) => strokeTouchesBox(s, box) && hitStrokes.add(i));
      const hitTexts = new Set<string>(active.additive ? selection.texts : []);
      texts.forEach((l) => boxesIntersect(textBox(l), box) && hitTexts.add(l.id));
      setSelection({ strokes: hitStrokes, texts: hitTexts });
      return;
    }
    if (active.mode !== 'draw') return;
    const finalized = active.draft;
    paintDraft([]);
    setIsDrawing(false);
    if (!finalized.length || locked) return;
    const cleaned = finalized
      .map((s) => ({
        ...s,
        points: tool === 'pen' ? simplifyPoints(s.points, 1.2 * scaleNow()) : s.points,
      }))
      .filter((s) => s.points.length >= 4);
    if (cleaned.length > 0) commit({ strokes: [...contentRef.current.strokes, ...cleaned] });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === ' ' && !e.repeat) {
        space.current = true;
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          zoomBy(1.25);
        } else if (e.key === '-') {
          e.preventDefault();
          zoomBy(0.8);
        } else if (e.key === '0') {
          e.preventDefault();
          fitAll();
        }
        return;
      }
      if (e.altKey) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && tool === 'select') {
        e.preventDefault();
        e.stopPropagation();
        deleteSelection();
        return;
      }
      if (e.key === 'Escape' && (selection.strokes.size > 0 || selection.texts.size > 0)) {
        e.preventDefault();
        e.stopPropagation();
        setSelection(EMPTY_SELECTION);
        return;
      }
      const k = e.key.toLowerCase();
      const map: Record<string, InkTool> = {
        v: 'select',
        p: 'pen',
        e: 'eraser',
        x: 'area',
        l: 'line',
        a: 'arrow',
        r: 'rect',
        o: 'ellipse',
        t: 'text',
      };
      if (map[k]) setTool(map[k]!);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') space.current = false;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  useEffect(() => {
    if (tool !== 'select') setSelection(EMPTY_SELECTION);
  }, [tool]);

  const exportBox = (): InkViewBox => {
    const bounds = inkContentBounds(content);
    if (!bounds) return viewBox;
    const pad = 24;
    return {
      x: Math.floor(bounds.x - pad),
      y: Math.floor(bounds.y - pad),
      w: Math.max(120, Math.ceil(bounds.w + pad * 2)),
      h: Math.max(120, Math.ceil(bounds.h + pad * 2)),
    };
  };

  const renderSvgMarkup = () => {
    const box = exportBox();
    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue('--surface').trim() || '#181a22';
    const font = styles.getPropertyValue('--font-sans').trim().replace(/"/g, "'") || 'sans-serif';
    const paths = strokes
      .map(
        (s) =>
          `<path d="${smoothPath(s.points)}" fill="none" stroke="${colorHexFor(s.color, styles)}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" />`,
      )
      .join('');
    const labels = texts
      .map((l) =>
        l.text
          .split('\n')
          .map(
            (line, i) =>
              `<text x="${l.x}" y="${l.y + i * l.size * 1.25}" font-size="${l.size}" font-family="${escapeXml(font)}" font-weight="500" fill="${colorHexFor(l.color, styles)}">${escapeXml(line)}</text>`,
          )
          .join(''),
      )
      .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}"><rect x="${box.x}" y="${box.y}" width="100%" height="100%" fill="${bg}" />${paths}${labels}</svg>`;
  };

  const renderPngBlob = async (): Promise<Blob | null> => {
    const box = exportBox();
    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue('--surface').trim() || '#181a22';
    const font = styles.getPropertyValue('--font-sans').trim() || 'sans-serif';
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(box.w * ratio);
    canvas.height = Math.round(box.h * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, box.w, box.h);
    ctx.translate(-box.x, -box.y);
    for (const s of strokes) {
      if (s.points.length < 4) continue;
      ctx.strokeStyle = colorHexFor(s.color, styles);
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(smoothPath(s.points)));
    }
    for (const l of texts) {
      ctx.fillStyle = colorHexFor(l.color, styles);
      ctx.font = `500 ${l.size}px ${font}`;
      l.text.split('\n').forEach((line, i) => ctx.fillText(line, l.x, l.y + i * l.size * 1.25));
    }
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  };

  const downloadSvg = async () => {
    await services.platform.saveFile({
      suggestedName: 'desenho.svg',
      mime: 'image/svg+xml',
      data: new TextEncoder().encode(renderSvgMarkup()),
    });
  };

  const downloadPng = async () => {
    const blob = await renderPngBlob();
    if (!blob) return;
    await services.platform.saveFile({
      suggestedName: 'desenho.png',
      mime: 'image/png',
      data: new Uint8Array(await blob.arrayBuffer()),
    });
  };

  const saveAsImageOnBoard = async () => {
    const blob = await renderPngBlob();
    if (!blob) return;
    await actions.importFiles([new File([blob], 'desenho.png', { type: 'image/png' })]);
    useUi.getState().toast({ message: t('inkStudio.imageCreated'), tone: 'success' });
  };

  const empty = strokes.length === 0 && texts.length === 0;
  const zoomPct = Math.round(
    ((svgRef.current?.getBoundingClientRect().width ?? viewBox.w) / viewBox.w) * 100,
  );
  const unit = Math.max(viewBox.w / Math.max(1, svgRef.current?.clientWidth ?? viewBox.w), 0.0001);

  const toolButtons: { id: InkTool; label: string; icon: React.ReactNode }[] = [
    {
      id: 'select',
      label: t('daily.ink.select'),
      icon: <MousePointer2 size={15} aria-hidden="true" />,
    },
    { id: 'pen', label: t('inkStudio.tools.pen'), icon: <PenLine size={15} aria-hidden="true" /> },
    { id: 'line', label: t('inkStudio.tools.line'), icon: <Minus size={15} aria-hidden="true" /> },
    {
      id: 'arrow',
      label: t('inkStudio.tools.arrow'),
      icon: <ArrowUpRight size={15} aria-hidden="true" />,
    },
    { id: 'rect', label: t('inkStudio.tools.rect'), icon: <Square size={15} aria-hidden="true" /> },
    {
      id: 'ellipse',
      label: t('inkStudio.tools.ellipse'),
      icon: <Circle size={15} aria-hidden="true" />,
    },
    { id: 'text', label: t('daily.ink.text'), icon: <Type size={15} aria-hidden="true" /> },
    {
      id: 'eraser',
      label: t('inkStudio.tools.eraser'),
      icon: <Eraser size={15} aria-hidden="true" />,
    },
    {
      id: 'area',
      label: t('daily.ink.areaEraser'),
      icon: <BoxSelect size={15} aria-hidden="true" />,
    },
  ];

  const bgLabel: Record<InkBackground, string> = {
    plain: t('daily.ink.bgPlain'),
    dots: t('daily.ink.bgDots'),
    grid: t('daily.ink.bgGrid'),
    lines: t('daily.ink.bgLines'),
  };

  const vb = viewBox;
  const draftScreen =
    textDraft && svgRef.current
      ? (() => {
          const rect = svgRef.current.getBoundingClientRect();
          const stage = stageRef.current!.getBoundingClientRect();
          const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
          const ox = rect.left - stage.left + (rect.width - vb.w * scale) / 2;
          const oy = rect.top - stage.top + (rect.height - vb.h * scale) / 2;
          return {
            left: ox + (textDraft.x - vb.x) * scale,
            top: oy + (textDraft.y - textDraft.size - vb.y) * scale,
            fontSize: textDraft.size * scale,
          };
        })()
      : null;

  return (
    <div className="ma-app ink-studio">
      <AppToolbar label={t('inkStudio.toolbarLabel')}>
        <ToolbarGroup>
          <div className="ink-tool-strip" role="group" aria-label={t('inkStudio.toolbarLabel')}>
            {toolButtons.map((item) => (
              <ToolbarButton
                key={item.id}
                icon={item.icon}
                label={item.label}
                pressed={tool === item.id}
                disabled={locked}
                onClick={() => setTool(item.id)}
              />
            ))}
          </div>
          <span className="dock-sep" aria-hidden="true" />
          <div className="ink-color-strip" role="group" aria-label={t('studio.props.color')}>
            {INK_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className="ink-color-dot"
                data-ink-color={c}
                aria-label={t(`inkStudio.colors.${c}`)}
                aria-pressed={color === c}
                disabled={locked}
                onClick={() => {
                  setColor(c);
                  if (selection.strokes.size > 0 || selection.texts.size > 0)
                    commit({
                      strokes: strokes.map((s, i) =>
                        selection.strokes.has(i) ? { ...s, color: c } : s,
                      ),
                      texts: texts.map((l) => (selection.texts.has(l.id) ? { ...l, color: c } : l)),
                    });
                }}
              />
            ))}
          </div>
          <span className="dock-sep" aria-hidden="true" />
          <div className="ink-width-strip" role="group" aria-label={t('inkStudio.width')}>
            {INK_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                className="ink-width-btn"
                aria-label={`${w}px`}
                aria-pressed={width === w}
                disabled={locked}
                onClick={() => setWidth(w)}
              >
                <span style={{ width: Math.min(14, w + 2), height: Math.min(14, w + 2) }} />
              </button>
            ))}
          </div>
        </ToolbarGroup>
        <ToolbarGroup end>
          <MenuButton
            label={`${t('daily.ink.background')}: ${bgLabel[background]}`}
            icon={<Grid3x3 size={15} />}
            entries={BACKGROUNDS.map((bg) => ({
              id: bg,
              label: bgLabel[bg],
              checked: background === bg,
              disabled: locked,
              onSelect: () => commit({ background: bg }),
            }))}
          />
          <ToolbarButton
            icon={<ZoomOut size={15} aria-hidden="true" />}
            label={t('daily.ink.zoomOut')}
            onClick={() => zoomBy(0.8)}
          />
          <button
            type="button"
            className="ink-zoom-label"
            onClick={fitAll}
            title={t('daily.ink.zoomReset')}
          >
            {zoomPct}%
          </button>
          <ToolbarButton
            icon={<ZoomIn size={15} aria-hidden="true" />}
            label={t('daily.ink.zoomIn')}
            onClick={() => zoomBy(1.25)}
          />
          <ToolbarButton
            icon={<Maximize size={15} aria-hidden="true" />}
            label={t('daily.ink.zoomReset')}
            onClick={fitAll}
          />
          <span className="dock-sep" aria-hidden="true" />
          <ToolbarButton
            icon={<Undo2 size={15} aria-hidden="true" />}
            label={t('common.undo')}
            disabled={locked}
            onClick={() => services.store.undo()}
          />
          <ToolbarButton
            icon={<Redo2 size={15} aria-hidden="true" />}
            label={t('common.redo')}
            disabled={locked}
            onClick={() => services.store.redo()}
          />
          <ToolbarButton
            icon={<Trash2 size={15} aria-hidden="true" />}
            label={t('inkStudio.clear')}
            disabled={locked || empty}
            onClick={() => {
              commit({ strokes: [], texts: [] });
              setSelection(EMPTY_SELECTION);
            }}
          />
          <span className="dock-sep" aria-hidden="true" />
          <ToolbarButton
            icon={<ImageDown size={15} aria-hidden="true" />}
            label={t('inkStudio.toImage')}
            disabled={empty}
            onClick={() => void saveAsImageOnBoard()}
          />
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={t('inkStudio.exportPng')}
            showLabel
            disabled={empty}
            onClick={() => void downloadPng()}
          />
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={t('inkStudio.exportSvg')}
            disabled={empty}
            onClick={() => void downloadSvg()}
          />
        </ToolbarGroup>
      </AppToolbar>

      <div ref={stageRef} className="ink-studio-stage">
        <svg
          ref={svgRef}
          className="ink-studio-svg"
          data-tool={tool}
          viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <defs>
            <pattern
              id={`ink-dots-${block.id}`}
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="12" cy="12" r="1.1" className="ink-bg-mark" />
            </pattern>
            <pattern
              id={`ink-grid-${block.id}`}
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <path d="M24 0H0V24" fill="none" className="ink-bg-line" strokeWidth={0.6} />
            </pattern>
            <pattern
              id={`ink-lines-${block.id}`}
              width="32"
              height="32"
              patternUnits="userSpaceOnUse"
            >
              <path d="M0 31.5H32" fill="none" className="ink-bg-line" strokeWidth={0.8} />
            </pattern>
          </defs>
          {background !== 'plain' && (
            <rect
              x={vb.x}
              y={vb.y}
              width={vb.w}
              height={vb.h}
              fill={`url(#ink-${background}-${block.id})`}
              pointerEvents="none"
            />
          )}
          {strokes.map((stroke, i) => {
            const selected = selection.strokes.has(i);
            return (
              <path
                key={i}
                d={smoothPath(stroke.points)}
                strokeWidth={stroke.width}
                data-color={stroke.color}
                data-selected={selected || undefined}
                transform={selected && offset ? `translate(${offset.dx} ${offset.dy})` : undefined}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}
          {texts.map((label) => {
            if (textDraft?.id === label.id) return null;
            const selected = selection.texts.has(label.id);
            return (
              <text
                key={label.id}
                className="ink-text"
                data-color={label.color}
                data-selected={selected || undefined}
                fontSize={label.size}
                transform={selected && offset ? `translate(${offset.dx} ${offset.dy})` : undefined}
              >
                {label.text.split('\n').map((line, i) => (
                  <tspan key={i} x={label.x} y={label.y + i * label.size * 1.25}>
                    {line || ' '}
                  </tspan>
                ))}
              </text>
            );
          })}
          {selectionBox && (
            <rect
              className="ink-selection"
              x={selectionBox.x - 6 * unit + (offset?.dx ?? 0)}
              y={selectionBox.y - 6 * unit + (offset?.dy ?? 0)}
              width={selectionBox.w + 12 * unit}
              height={selectionBox.h + 12 * unit}
              strokeWidth={1.5 * unit}
              strokeDasharray={`${4 * unit} ${3 * unit}`}
            />
          )}
          <rect
            ref={draftRectRef}
            className="ink-draft-rect"
            data-tool={tool}
            width={0}
            height={0}
          />
          <path ref={draftPath0Ref} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <path ref={draftPath1Ref} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {textDraft && draftScreen && (
          <textarea
            className="ink-text-input"
            data-color={textDraft.color}
            autoFocus
            rows={Math.max(1, textDraft.value.split('\n').length)}
            value={textDraft.value}
            placeholder={t('daily.ink.textPlaceholder')}
            style={{
              left: draftScreen.left,
              top: draftScreen.top,
              fontSize: draftScreen.fontSize,
            }}
            onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
            onBlur={() => commitText(textDraft)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                e.preventDefault();
                setTextDraft(null);
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitText(textDraft);
              }
            }}
          />
        )}
        {empty && !isDrawing && !textDraft && (
          <p className="ink-studio-empty">{t('inkStudio.emptyHint')}</p>
        )}
      </div>

      <AppStatusBar
        start={
          <span>
            {t('inkStudio.strokes', { count: strokes.length })}
            {selectionBox && ` · ${selection.strokes.size + selection.texts.size} ✓`}
          </span>
        }
        end={<span>{t('inkStudio.shortcuts')}</span>}
      />
    </div>
  );
}
