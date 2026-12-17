/** Minimal in-process metrics (T-34): per-endpoint latency p95, 304 ratio. No metrics backend yet, same as the other modules. */
export class VisibilityMetrics {
  private samples = new Map<string, number[]>();
  private reads = new Map<string, { total: number; notModified: number }>();
  constructor(private maxSamples = 1000) {}

  record(endpoint: string, ms: number) {
    const s = this.samples.get(endpoint) ?? [];
    s.push(ms);
    if (s.length > this.maxSamples) s.shift();
    this.samples.set(endpoint, s);
    const r = this.reads.get(endpoint) ?? { total: 0, notModified: 0 };
    r.total++;
    this.reads.set(endpoint, r);
  }
  /** Called once for a read that was answered 304 (also counted by `record`). */
  markNotModified(endpoint: string) {
    const r = this.reads.get(endpoint);
    if (r) r.notModified++;
  }
  p95(endpoint: string): number {
    const s = [...(this.samples.get(endpoint) ?? [])].sort((a, b) => a - b);
    return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]! : 0;
  }
  ratio304(endpoint: string): number {
    const r = this.reads.get(endpoint);
    return r && r.total ? r.notModified / r.total : 0;
  }
  snapshot() {
    return Object.fromEntries([...this.reads.keys()].map((e) => [e, { reads: this.reads.get(e)!.total, p95Ms: this.p95(e), ratio304: this.ratio304(e) }]));
  }
}
