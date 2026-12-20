import { useUi } from '../../state/ui';

export function GuidesLayer() {
  const guides = useUi((s) => s.guides);
  if (guides.length === 0) return null;
  return (
    <svg className="guides" aria-hidden="true">
      {guides.map((g, i) =>
        g.axis === 'x' ? (
          <line key={i} x1={g.position} x2={g.position} y1={g.from - 12} y2={g.to + 12} />
        ) : (
          <line key={i} y1={g.position} y2={g.position} x1={g.from - 12} x2={g.to + 12} />
        ),
      )}
    </svg>
  );
}

export function MarqueeLayer() {
  const marquee = useUi((s) => s.marquee);
  if (!marquee) return null;
  return (
    <div
      className="marquee"
      aria-hidden="true"
      style={{
        transform: `translate(${marquee.x}px, ${marquee.y}px)`,
        width: marquee.w,
        height: marquee.h,
      }}
    />
  );
}
