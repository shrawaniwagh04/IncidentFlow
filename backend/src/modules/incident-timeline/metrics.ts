/** Minimal in-process metrics (T-25): consumer lag, dead letters, duplicates, write latency p95. Logged via `snapshot()`; no backend yet. */
export class Metrics {
  private latencies: number[] = [];
  writes = 0;
  failures = 0;
  consumed = 0;
  duplicates = 0;
  deadLetters = 0;
  lastLagMs = 0;
  maxLagMs = 0;
  constructor(private maxSamples = 1000) {}

  recordWrite(ms: number) {
    this.writes++;
    this.latencies.push(ms);
    if (this.latencies.length > this.maxSamples) this.latencies.shift();
  }
  recordLag(ms: number) {
    this.lastLagMs = Math.max(0, ms);
    this.maxLagMs = Math.max(this.maxLagMs, this.lastLagMs);
  }
  p95(): number {
    if (!this.latencies.length) return 0;
    const s = [...this.latencies].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]!;
  }
  snapshot() {
    return {
      writes: this.writes, failures: this.failures, consumed: this.consumed, duplicates: this.duplicates,
      deadLetters: this.deadLetters, lastLagMs: this.lastLagMs, maxLagMs: this.maxLagMs, writeLatencyP95Ms: this.p95(),
    };
  }
}
