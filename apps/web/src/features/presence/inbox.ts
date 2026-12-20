export function latestPerFrame<T>(apply: (latest: ReadonlyMap<string, T>) => void, frame = 16) {
  let pending = new Map<string, T>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let applied = -Infinity;

  const flush = () => {
    timer = null;
    applied = Date.now();
    const latest = pending;
    pending = new Map();
    apply(latest);
  };

  return {
    push(key: string, value: T): void {
      pending.set(key, value);
      if (timer) return;
      const wait = frame - (Date.now() - applied);
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    },
    clear(): void {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = new Map();
    },
  };
}
