export class Metrics {
  private readonly counters = new Map<string, number>();
  private readonly durations = new Map<string, { sum: number; count: number }>();

  inc(name: string, labels: Record<string, string | number> = {}, by = 1): void {
    const key = `${name}${format(labels)}`;
    this.counters.set(key, (this.counters.get(key) ?? 0) + by);
  }

  observe(route: string, ms: number): void {
    const entry = this.durations.get(route) ?? { sum: 0, count: 0 };
    entry.sum += ms / 1000;
    entry.count += 1;
    this.durations.set(route, entry);
  }

  render(gauges: Record<string, number>): string {
    const lines: string[] = [];
    for (const [name, value] of Object.entries(gauges))
      lines.push(`omnory_${name} ${Number(value)}`);
    for (const [key, value] of this.counters) lines.push(`omnory_${key} ${value}`);
    for (const [route, { sum, count }] of this.durations) {
      lines.push(`omnory_http_duration_seconds_sum{route="${route}"} ${sum.toFixed(6)}`);
      lines.push(`omnory_http_duration_seconds_count{route="${route}"} ${count}`);
    }
    return `${lines.join('\n')}\n`;
  }
}

function format(labels: Record<string, string | number>): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) return '';
  return `{${entries.map(([k, v]) => `${k}="${String(v).replace(/["\\\n]/g, '')}"`).join(',')}}`;
}
