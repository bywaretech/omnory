import { useId, type ReactNode } from 'react';

export const AVATAR_PATTERNS = ['orbit', 'bloom', 'dunes', 'tiles', 'prism', 'initials'] as const;
export type AvatarPattern = (typeof AVATAR_PATTERNS)[number];

export const AVATAR_BACKGROUNDS = [
  ['#ff6b4a', '#ffb547'],
  ['#2563eb', '#22d3ee'],
  ['#15803d', '#a3e635'],
  ['#7c3aed', '#ec4899'],
  ['#334155', '#94a3b8'],
  ['#e11d48', '#fb923c'],
  ['#0f766e', '#5eead4'],
  ['#a16207', '#fde047'],
  ['#1e1b4b', '#6366f1'],
  ['#9d174d', '#f9a8d4'],
  ['#0369a1', '#bae6fd'],
  ['#18181b', '#71717a'],
] as const;

export const AVATAR_SEED_MAX = 9999;

export interface GeneratedAvatar {
  pattern: AvatarPattern;
  background: number;
  seed: number;
}

const FORMAT = /^avatar:v1:([a-z]+):(\d{1,2}):(\d{1,4})$/;

export function formatAvatar(spec: GeneratedAvatar): string {
  return `avatar:v1:${spec.pattern}:${spec.background}:${spec.seed}`;
}

export function parseAvatar(value: string | null | undefined): GeneratedAvatar | null {
  const match = value ? FORMAT.exec(value) : null;
  if (!match) return null;
  const pattern = match[1] as AvatarPattern;
  const background = Number(match[2]);
  if (!AVATAR_PATTERNS.includes(pattern) || background >= AVATAR_BACKGROUNDS.length) return null;
  return { pattern, background, seed: Number(match[3]) };
}

export const isPhoto = (value: string | null | undefined): value is string =>
  !!value && value.startsWith('data:image/');

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function random(seed: number) {
  let a = seed + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(next: () => number): GeneratedAvatar {
  return {
    pattern: AVATAR_PATTERNS[Math.floor(next() * (AVATAR_PATTERNS.length - 1))]!,
    background: Math.floor(next() * AVATAR_BACKGROUNDS.length),
    seed: Math.floor(next() * (AVATAR_SEED_MAX + 1)),
  };
}

export function defaultAvatar(key: string): GeneratedAvatar {
  return pick(random(hash(key.trim().toLowerCase())));
}

export function randomAvatar(current?: GeneratedAvatar): GeneratedAvatar {
  const bytes = crypto.getRandomValues(new Uint32Array(1));
  const next = random(bytes[0]!);
  let spec = pick(next);
  while (current && spec.pattern === current.pattern && spec.background === current.background)
    spec = pick(next);
  return spec;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  const first = Array.from(parts[0]!)[0] ?? '';
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1]!)[0] ?? '') : '';
  return (first + last).toUpperCase();
}

const INK = 'rgba(255,255,255,';

function art(spec: GeneratedAvatar, name: string): ReactNode {
  const next = random(spec.seed * 7919 + spec.background);
  const r = (min: number, max: number) => min + next() * (max - min);
  switch (spec.pattern) {
    case 'orbit': {
      const cx = r(36, 60),
        cy = r(36, 60);
      return (
        <>
          {[44, 32, 20].map((radius, i) => (
            <circle
              key={radius}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={`${INK}${0.22 + i * 0.12})`}
              strokeWidth={3}
            />
          ))}
          <circle cx={cx} cy={cy} r={9} fill={`${INK}0.92)`} />
          <circle
            cx={cx + 32 * Math.cos(r(0, 6.28))}
            cy={cy + 32 * Math.sin(r(0, 6.28))}
            r={5}
            fill={`${INK}0.85)`}
          />
        </>
      );
    }
    case 'bloom': {
      const petals = 5 + Math.floor(r(0, 4));
      const turn = r(0, 360);
      return (
        <g transform={`translate(48 48) rotate(${turn})`}>
          {Array.from({ length: petals }, (_, i) => (
            <ellipse
              key={i}
              cx={0}
              cy={-17}
              rx={9}
              ry={19}
              fill={`${INK}${i % 2 ? 0.42 : 0.62})`}
              transform={`rotate(${(360 / petals) * i})`}
            />
          ))}
          <circle r={8} fill={`${INK}0.95)`} />
        </g>
      );
    }
    case 'dunes':
      return [0, 1, 2].map((i) => {
        const y = 42 + i * 17 + r(-4, 4);
        const a = r(8, 16) * (i % 2 ? -1 : 1);
        return (
          <path
            key={i}
            d={`M0 ${y} C 24 ${y - a}, 56 ${y + a}, 96 ${y - a / 2} L96 96 L0 96 Z`}
            fill={`${INK}${0.2 + i * 0.16})`}
          />
        );
      });
    case 'tiles':
      return Array.from({ length: 9 }, (_, i) => {
        const x = (i % 3) * 32,
          y = Math.floor(i / 3) * 32;
        const kind = Math.floor(r(0, 4));
        const alpha = `${INK}${r(0.3, 0.85).toFixed(2)})`;
        if (kind === 0) return <circle key={i} cx={x + 16} cy={y + 16} r={11} fill={alpha} />;
        if (kind === 1)
          return <rect key={i} x={x + 6} y={y + 6} width={20} height={20} rx={4} fill={alpha} />;
        const corner = Math.floor(r(0, 4));
        const ox = corner % 2 ? x + 32 : x,
          oy = corner > 1 ? y + 32 : y;
        return (
          <path
            key={i}
            d={`M${ox} ${oy} L${ox + (corner % 2 ? -28 : 28)} ${oy} A28 28 0 0 ${corner === 1 || corner === 2 ? 0 : 1} ${ox} ${oy + (corner > 1 ? -28 : 28)} Z`}
            fill={alpha}
          />
        );
      });
    case 'prism': {
      const turn = r(-14, 14);
      return (
        <g transform={`rotate(${turn} 48 48)`}>
          <polygon points="48,14 82,72 14,72" fill={`${INK}0.3)`} />
          <polygon points="48,30 68,64 28,64" fill={`${INK}0.55)`} />
          <polygon points="48,44 56,58 40,58" fill={`${INK}0.92)`} />
        </g>
      );
    }
    case 'initials':
      return (
        <text
          x="48"
          y="50"
          textAnchor="middle"
          dominantBaseline="central"
          fill="#fff"
          fontSize={initials(name).length > 1 ? 36 : 42}
          fontWeight={650}
          fontFamily="inherit"
          letterSpacing="-0.02em"
        >
          {initials(name) || '?'}
        </text>
      );
  }
}

export function GeneratedArt({ spec, name = '' }: { spec: GeneratedAvatar; name?: string }) {
  const id = useId().replace(/:/g, '');
  const [from, to] = AVATAR_BACKGROUNDS[spec.background] ?? AVATAR_BACKGROUNDS[0];
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
      </defs>
      <rect width="96" height="96" fill={`url(#g${id})`} />
      {art(spec, name)}
    </svg>
  );
}

export function Avatar({
  value,
  name = '',
  fallbackKey,
  className,
}: {
  value: string | null | undefined;
  name?: string;
  fallbackKey: string;
  className?: string;
}) {
  return (
    <span className={`avatar${className ? ` ${className}` : ''}`} aria-hidden="true">
      {isPhoto(value) ? (
        <img src={value} alt="" />
      ) : (
        <GeneratedArt spec={parseAvatar(value) ?? defaultAvatar(fallbackKey)} name={name} />
      )}
    </span>
  );
}
