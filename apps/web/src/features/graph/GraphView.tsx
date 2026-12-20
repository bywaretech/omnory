import { type BlockId, contentTitle } from '@omnory/domain';
import { Button, Switch } from '@omnory/ui';
import { Crosshair, Expand, Network, RotateCcw, Scan } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc } from '../../app/services';
import { useT } from '../../i18n';
import { facetsActive, useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';
import { FacetBar } from '../tags/FacetBar';
import { matchesFacets } from '../tags/facets';
import { bounds, createSimulation, type Simulation, tick } from './layout';

const MAX_NODES = 400;
const ORPHANS_KEY = 'omnory.graph.orphans';

interface Camera {
  x: number;
  y: number;
  k: number;
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; cam: Camera; moved: boolean }
  | { kind: 'node'; index: number; ox: number; oy: number; sx: number; sy: number; moved: boolean };

const MIN_K = 0.15;
const MAX_K = 4;
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

export default function GraphView() {
  const t = useT();
  const actions = useActions();
  const blocks = useDoc((s) => s.blocks);
  const connectors = useDoc((s) => s.connectors);
  const facets = useUi((s) => s.facets);
  const [showOrphans, setShowOrphans] = useState(() => {
    try {
      return localStorage.getItem(ORPHANS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [dragging, setDragging] = useState<'node' | 'pan' | null>(null);
  const [, setFrame] = useState(0);
  const [cam, setCamState] = useState<Camera>({ x: -400, y: -300, k: 1 });
  const camRef = useRef(cam);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const simRef = useRef<Simulation | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; k: number; mid: { x: number; y: number } } | null>(null);
  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const raf = useRef<number | null>(null);
  const autoFit = useRef(true);

  const setCam = useCallback((next: Camera) => {
    camRef.current = next;
    setCamState(next);
  }, []);

  const graph = useMemo(() => {
    const alive = new Map(
      [...blocks.values()]
        .filter((b) => b.deletedAt === null && b.content.kind !== 'frame')
        .filter((b) => !facetsActive(facets) || matchesFacets(b, facets))
        .map((b) => [b.id as string, b]),
    );
    const links: [string, string][] = [];
    for (const b of alive.values())
      for (const ref of b.references ?? []) if (alive.has(ref)) links.push([b.id, ref]);
    for (const c of connectors.values())
      if (alive.has(c.from) && alive.has(c.to)) links.push([c.from, c.to]);
    const linked = new Set(links.flat());
    const ids = [...alive.values()]
      .filter((b) => showOrphans || linked.has(b.id))
      .sort(
        (a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)) || b.updatedAt - a.updatedAt,
      )
      .slice(0, MAX_NODES)
      .map((b) => b.id as string);
    return { ids, links, alive };
  }, [blocks, connectors, showOrphans, facets]);

  const fitTarget = useCallback((): Camera | null => {
    const sim = simRef.current;
    if (!sim || !svg || sim.nodes.length === 0) return null;
    const box = bounds(sim.nodes);
    const { width, height } = svg.getBoundingClientRect();
    if (width < 10 || height < 10) return null;
    const k = clampK(Math.min(1.6, width / (box.w + 240), height / (box.h + 200)));
    return { k, x: box.x + box.w / 2 - width / 2 / k, y: box.y + box.h / 2 - height / 2 / k };
  }, [svg]);

  const fit = useCallback(() => {
    autoFit.current = true;
    const target = fitTarget();
    if (target) setCam(target);
  }, [fitTarget, setCam]);

  const follow = useCallback(() => {
    if (!autoFit.current) return;
    const target = fitTarget();
    if (!target) return;
    const c = camRef.current;
    const ease = 0.18;
    setCam({
      k: c.k + (target.k - c.k) * ease,
      x: c.x + (target.x - c.x) * ease,
      y: c.y + (target.y - c.y) * ease,
    });
  }, [fitTarget, setCam]);

  const run = useCallback(() => {
    if (raf.current !== null) return;
    const loop = () => {
      const sim = simRef.current;
      if (!sim) {
        raf.current = null;
        return;
      }
      let active = false;
      for (let i = 0; i < 2; i++) active = tick(sim) || active;
      follow();
      setFrame((f) => f + 1);
      raf.current = active || drag.current?.kind === 'node' ? requestAnimationFrame(loop) : null;
    };
    raf.current = requestAnimationFrame(loop);
  }, [follow]);

  useEffect(() => {
    const previous = new Map(
      simRef.current?.nodes.map((n) => [n.id, { x: n.x, y: n.y, fixed: n.fixed }]) ?? [],
    );
    simRef.current = createSimulation(graph.ids, graph.links, previous);
    run();
  }, [graph, run]);

  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    },
    [],
  );

  useEffect(() => {
    if (!svg) return;
    const target = fitTarget();
    if (target && autoFit.current) setCam(target);
    const observer = new ResizeObserver(() => {
      if (!autoFit.current) return;
      const next = fitTarget();
      if (next) setCam(next);
    });
    observer.observe(svg);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      autoFit.current = false;
      const rect = svg.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const c = camRef.current;
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey || e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50) {
        const k = clampK(c.k * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * 0.0045));
        setCam({ k, x: c.x + px / c.k - px / k, y: c.y + py / c.k - py / k });
        return;
      }
      setCam({ ...c, x: c.x + (e.deltaX * unit) / c.k, y: c.y + (e.deltaY * unit) / c.k });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      svg.removeEventListener('wheel', onWheel);
    };
  }, [svg, fitTarget, setCam]);

  const sim = simRef.current;
  const neighbors = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const [a, b] of graph.links) {
      if (!map.has(a)) map.set(a, new Set());
      if (!map.has(b)) map.set(b, new Set());
      map.get(a)!.add(b);
      map.get(b)!.add(a);
    }
    return map;
  }, [graph.links]);
  const focusId = dragging === 'pan' ? selected : (hover ?? selected);
  const focusSet = focusId ? (neighbors.get(focusId) ?? new Set<string>()) : null;

  const toWorld = (clientX: number, clientY: number) => {
    const rect = svg!.getBoundingClientRect();
    const c = camRef.current;
    return { x: c.x + (clientX - rect.left) / c.k, y: c.y + (clientY - rect.top) / c.k };
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()] as [
      { x: number; y: number },
      { x: number; y: number },
    ];
    const rect = svg!.getBoundingClientRect();
    pinch.current = {
      distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      k: camRef.current.k,
      mid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
    };
    const d = drag.current;
    if (d?.kind === 'node' && simRef.current) simRef.current.nodes[d.index]!.fixed = false;
    drag.current = null;
    setDragging(null);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      autoFit.current = false;
      startPinch();
      return;
    }
    const target = (e.target as Element).closest('[data-node]');
    const current = simRef.current;
    if (target && current) {
      const index = Number(target.getAttribute('data-node'));
      const node = current.nodes[index];
      if (!node) return;
      const w = toWorld(e.clientX, e.clientY);
      drag.current = {
        kind: 'node',
        index,
        ox: node.x - w.x,
        oy: node.y - w.y,
        sx: e.clientX,
        sy: e.clientY,
        moved: false,
      };
    } else {
      drag.current = {
        kind: 'pan',
        sx: e.clientX,
        sy: e.clientY,
        cam: camRef.current,
        moved: false,
      };
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(e.pointerId))
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const c = camRef.current;
      const k = clampK(p.k * (Math.hypot(a.x - b.x, a.y - b.y) / p.distance));
      setCam({ k, x: c.x + p.mid.x / c.k - p.mid.x / k, y: c.y + p.mid.y / c.k - p.mid.y / k });
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      autoFit.current = false;
      setDragging(d.kind);
    }
    if (d.kind === 'pan') {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      setCam({ ...d.cam, x: d.cam.x - dx / d.cam.k, y: d.cam.y - dy / d.cam.k });
      return;
    }
    const current = simRef.current;
    const node = current?.nodes[d.index];
    if (!current || !node) return;
    const w = toWorld(e.clientX, e.clientY);
    node.fixed = true;
    node.x = w.x + d.ox;
    node.y = w.y + d.oy;
    node.vx = 0;
    node.vy = 0;
    current.alpha = Math.max(current.alpha, 0.3);
    run();
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null;
      return;
    }
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    if (!d) return;
    if (d.kind === 'pan') {
      if (!d.moved) setSelected(null);
      return;
    }
    const node = simRef.current?.nodes[d.index];
    if (!node || d.moved) return;
    const now = performance.now();
    if (lastTap.current?.id === node.id && now - lastTap.current.at < 320) {
      lastTap.current = null;
      open(node.id);
      return;
    }
    lastTap.current = { id: node.id, at: now };
    setSelected(node.id);
  };

  const relayout = () => {
    const current = simRef.current;
    if (!current) return;
    for (const node of current.nodes) node.fixed = false;
    current.alpha = 1;
    autoFit.current = true;
    run();
  };

  const selectedBlock = selected ? graph.alive.get(selected) : undefined;
  const open = (id: string) => useUi.getState().openDialog({ type: 'focus', id: id as BlockId });
  const reveal = (id: string) => {
    useUi.getState().setView('canvas');
    actions.reveal(id as BlockId);
  };

  return (
    <div className="graph-view">
      <header className="view-header">
        <div>
          <h1>{t('daily.graph.title')}</h1>
          <span className="muted">{t('daily.graph.subtitle')}</span>
        </div>
        <div className="graph-tools">
          <label className="graph-toggle">
            <Switch
              checked={showOrphans}
              label={t('daily.graph.showOrphans')}
              onChange={(v) => {
                setShowOrphans(v);
                autoFit.current = true;
                try {
                  localStorage.setItem(ORPHANS_KEY, v ? '1' : '0');
                } catch {
                  /* storage unavailable */
                }
              }}
            />
            <span>{t('daily.graph.showOrphans')}</span>
          </label>
          <Button size="sm" icon={<RotateCcw size={14} aria-hidden="true" />} onClick={relayout}>
            {t('daily.graph.relayout')}
          </Button>
          <Button size="sm" icon={<Scan size={14} aria-hidden="true" />} onClick={fit}>
            {t('daily.graph.fit')}
          </Button>
        </div>
      </header>
      <FacetBar />
      <div className="graph-stage">
        {graph.ids.length === 0 ? (
          <div className="graph-empty" role="status">
            <Network size={28} aria-hidden="true" />
            <p>{t('daily.graph.empty')}</p>
          </div>
        ) : (
          <svg
            ref={setSvg}
            className="graph-svg"
            data-dragging={dragging ?? undefined}
            role="img"
            aria-label={t('daily.graph.title')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onLostPointerCapture={(e) => pointers.current.delete(e.pointerId)}
          >
            <g transform={`scale(${cam.k}) translate(${-cam.x} ${-cam.y})`}>
              <g className="graph-edges">
                {sim?.edges.map((edge, i) => {
                  const a = sim.nodes[edge.source]!;
                  const b = sim.nodes[edge.target]!;
                  const lit = focusId !== null && (a.id === focusId || b.id === focusId);
                  return (
                    <line
                      key={i}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      data-lit={lit || undefined}
                      data-dim={(focusId !== null && !lit) || undefined}
                      strokeWidth={(lit ? 1.6 : 1) / Math.sqrt(cam.k)}
                    />
                  );
                })}
              </g>
              <g className="graph-nodes">
                {sim?.nodes.map((node, i) => {
                  const block = graph.alive.get(node.id);
                  if (!block) return null;
                  const r = 5 + Math.min(10, Math.sqrt(node.degree) * 2.6);
                  const lit = focusId === node.id || focusSet?.has(node.id);
                  const title =
                    contentTitle(block.content).slice(0, 48) || t(`kinds.${block.content.kind}`);
                  const showLabel = cam.k > 0.55 || lit || node.degree >= 4;
                  return (
                    <g
                      key={node.id}
                      data-node={i}
                      className="graph-node"
                      data-color={block.color ?? undefined}
                      data-kind={block.content.kind}
                      data-selected={selected === node.id || undefined}
                      data-pinned={node.fixed || undefined}
                      data-dim={(focusId !== null && !lit) || undefined}
                      transform={`translate(${node.x} ${node.y})`}
                      onPointerEnter={() => !dragging && setHover(node.id)}
                      onPointerLeave={() => setHover((h) => (h === node.id ? null : h))}
                    >
                      <circle className="graph-hit" r={r + 8} />
                      <circle r={r} />
                      {showLabel && (
                        <text y={r + 13 / cam.k} fontSize={12 / cam.k} textAnchor="middle">
                          {title}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </g>
          </svg>
        )}
        {graph.ids.length > 0 && !selectedBlock && (
          <p className="graph-hint" aria-hidden="true">
            {t('daily.graph.hint')}
          </p>
        )}
        {selectedBlock && (
          <aside className="graph-card" aria-live="polite">
            <div className="graph-card-head">
              <KindIcon kind={selectedBlock.content.kind} size={15} />
              <strong>
                {contentTitle(selectedBlock.content) || t(`kinds.${selectedBlock.content.kind}`)}
              </strong>
            </div>
            <span className="muted small">
              {t('daily.graph.links', { count: neighbors.get(selectedBlock.id)?.size ?? 0 })}
            </span>
            <div className="graph-card-actions">
              <Button
                size="sm"
                variant="primary"
                icon={<Expand size={13} aria-hidden="true" />}
                onClick={() => open(selectedBlock.id)}
              >
                {t('timeline.open')}
              </Button>
              <Button
                size="sm"
                icon={<Crosshair size={13} aria-hidden="true" />}
                onClick={() => reveal(selectedBlock.id)}
              >
                {t('timeline.reveal')}
              </Button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
