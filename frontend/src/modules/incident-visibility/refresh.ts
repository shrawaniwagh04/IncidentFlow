export const BASE_MS = 10_000;
export const JITTER_MS = 2_000;
export const MAX_BACKOFF_MS = 60_000;

export interface ControllerOptions {
  /** One poll. Resolve = success, reject = failure (drives backoff). */
  tick: () => Promise<void>;
  onFailure?: (e: unknown, failures: number) => void;
  random?: () => number;
  isHidden?: () => boolean;
}

/** Delay before the next poll: 10 s ± 2 s jitter normally; after n failures 20, 40, 60 s, capped (REQ-9, design "Failure path"). */
export function nextDelay(failures: number, random: () => number = Math.random): number {
  if (failures === 0) return BASE_MS + Math.round((random() * 2 - 1) * JITTER_MS);
  return Math.min(BASE_MS * 2 ** failures, MAX_BACKOFF_MS);
}

/**
 * One poller. It never overlaps two polls, pauses while the tab is hidden (no timer at all), polls at once when the
 * tab becomes visible or the browser comes back online, and backs off after failures. `refreshNow()` is for the
 * user's own mutations (REQ-9, REQ-10).
 */
export class RefreshController {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private stopped = true;
  failures = 0;
  constructor(private o: ControllerOptions) {}

  private hidden() { return (this.o.isHidden ?? (() => typeof document !== "undefined" && document.hidden))(); }

  start(runNow = false) {
    this.stopped = false;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibility);
      window.addEventListener("online", this.onOnline);
    }
    if (runNow) void this.refreshNow(); else this.schedule();
  }

  stop() {
    this.stopped = true;
    this.clear();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibility);
      window.removeEventListener("online", this.onOnline);
    }
  }

  private clear() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
  private onVisibility = () => { if (this.hidden()) this.clear(); else void this.refreshNow(); };
  private onOnline = () => { void this.refreshNow(); };

  private schedule() {
    this.clear();
    if (this.stopped || this.hidden()) return;
    this.timer = setTimeout(() => void this.refreshNow(), nextDelay(this.failures, this.o.random));
  }

  async refreshNow(): Promise<void> {
    if (this.stopped || this.running) return;
    this.clear();
    this.running = true;
    try {
      await this.o.tick();
      this.failures = 0;
    } catch (e) {
      this.failures++;
      this.o.onFailure?.(e, this.failures);
    } finally {
      this.running = false;
      this.schedule();
    }
  }
}
