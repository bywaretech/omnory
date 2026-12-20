export function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <img
      className="logo-mark"
      src="/logo.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      decoding="async"
      draggable={false}
    />
  );
}
