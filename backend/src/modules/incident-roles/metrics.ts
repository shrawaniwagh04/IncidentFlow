/** Minimal in-process metrics (T-24): handoffs, 409 conflicts, write latency p95. No metrics backend in v1 yet. */
export class RolesMetrics {
  private latencies: number[] = [];
  handoffs = 0;
  conflicts = 0;
  writes = 0;
  failures = 0;
  constructor(private maxSamples = 1000) {}

  recordWrite(ms: number) {
    this.writes++;
    this.latencies.push(ms);
    if (this.latencies.length > this.maxSamples) this.latencies.shift();
  }
  p95(): number {
    if (!this.latencies.length) return 0;
    const s = [...this.latencies].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]!;
  }
  snapshot() { return { writes: this.writes, handoffs: this.handoffs, conflicts: this.conflicts, failures: this.failures, writeLatencyP95Ms: this.p95() }; }
}
