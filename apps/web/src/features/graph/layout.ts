export interface GraphNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  degree: number;
  fixed: boolean;
}

export interface GraphEdge {
  source: number;
  target: number;
}

export interface Simulation {
  nodes: GraphNode[];
  edges: GraphEdge[];
  alpha: number;
}

export function createSimulation(
  ids: readonly string[],
  links: readonly (readonly [string, string])[],
  previous?: ReadonlyMap<string, { x: number; y: number; fixed?: boolean }>,
): Simulation {
  const index = new Map(ids.map((id, i) => [id, i]));
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const [a, b] of links) {
    const source = index.get(a);
    const target = index.get(b);
    if (source === undefined || target === undefined || source === target) continue;
    const key = source < target ? `${source}:${target}` : `${target}:${source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ source, target });
  }
  const degree = new Array<number>(ids.length).fill(0);
  for (const e of edges) {
    degree[e.source]!++;
    degree[e.target]!++;
  }
  const golden = Math.PI * (3 - Math.sqrt(5));
  const nodes = ids.map((id, i) => {
    const prev = previous?.get(id);
    const r = 14 * Math.sqrt(i + 1);
    return {
      id,
      x: prev?.x ?? Math.cos(i * golden) * r,
      y: prev?.y ?? Math.sin(i * golden) * r,
      vx: 0,
      vy: 0,
      degree: degree[i]!,
      fixed: prev?.fixed ?? false,
    };
  });
  return { nodes, edges, alpha: previous && previous.size > 0 ? 0.35 : 1 };
}

const REPULSION = 2600;
const SPRING = 0.04;
const LENGTH = 90;
const GRAVITY = 0.012;
const DAMPING = 0.82;

export function tick(sim: Simulation): boolean {
  const { nodes, edges } = sim;
  if (sim.alpha < 0.004) return false;
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    const a = nodes[i]!;
    for (let j = i + 1; j < n; j++) {
      const b = nodes[j]!;
      let dx = a.x - b.x;
      let dy = a.y - b.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) {
        dx = (Math.random() - 0.5) * 0.1;
        dy = (Math.random() - 0.5) * 0.1;
        d2 = 0.01;
      }
      if (d2 > 250_000) continue;
      const f = (REPULSION * sim.alpha) / d2;
      a.vx += dx * f;
      a.vy += dy * f;
      b.vx -= dx * f;
      b.vy -= dy * f;
    }
  }
  for (const e of edges) {
    const a = nodes[e.source]!;
    const b = nodes[e.target]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    const f = ((d - LENGTH) / d) * SPRING * sim.alpha * 10;
    a.vx += dx * f;
    a.vy += dy * f;
    b.vx -= dx * f;
    b.vy -= dy * f;
  }
  for (const node of nodes) {
    node.vx -= node.x * GRAVITY * sim.alpha;
    node.vy -= node.y * GRAVITY * sim.alpha;
    if (node.fixed) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    node.vx *= DAMPING;
    node.vy *= DAMPING;
    node.x += Math.max(-40, Math.min(40, node.vx));
    node.y += Math.max(-40, Math.min(40, node.vy));
  }
  sim.alpha *= 0.985;
  return true;
}

export function bounds(nodes: readonly GraphNode[]) {
  if (nodes.length === 0) return { x: -100, y: -100, w: 200, h: 200 };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x);
    maxY = Math.max(maxY, n.y);
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}
