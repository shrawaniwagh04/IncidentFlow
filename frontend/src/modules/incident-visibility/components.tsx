import { useEffect, useState, type ReactNode } from "react";
import "./visibility.css";

// Badges (text + icon + colour, never colour alone) are owned by incident-lifecycle; reused here, not copied.
export { SeverityBadge, StatusBadge } from "../incident-lifecycle/Badges";
export { Time as LocalTime } from "../incident-lifecycle/format";

export const AGE_TICK_MS = 30_000;

/** "<1m", "12m", "2h 15m", "3d 4h" (REQ-14). */
export function formatAge(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** A clock that re-renders its user every `ms` (default 30 s) while mounted. */
export function useNow(ms = AGE_TICK_MS): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** Relative age that keeps ticking; the exact UTC instant is on hover and the machine value is in `datetime`. */
export function RelativeTime({ iso, now }: { iso: string; now: number }) {
  return <time dateTime={iso} title={`${iso.replace(/\.\d+Z$/, "Z")} (UTC)`}>{formatAge(now - Date.parse(iso))}</time>;
}

export const Skeleton = ({ label = "Loading…", rows = 3 }: { label?: string; rows?: number }) => (
  <div role="status" aria-busy="true" aria-label={label}>
    {Array.from({ length: rows }, (_, i) => <div key={i} aria-hidden="true" style={{ height: 20, margin: "0.6rem 0", background: "#e6e6e6", borderRadius: 4, width: `${90 - i * 15}%` }} />)}
    <span className="vis-sr-only">{label}</span>
  </div>
);

export const EmptyState = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div style={{ padding: "1rem", border: "1px dashed #888", borderRadius: 6 }}><p><strong>{title}</strong></p>{children}</div>
);

export const ErrorState = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div role="alert" style={{ padding: "0.75rem", border: "2px solid #b00020", borderRadius: 6 }}>
    <p>⚠ {message}</p>
    {onRetry && <button className="vis-touch" onClick={onRetry}>Retry</button>}
  </div>
);

/** "Last updated 12:04" normally; "Offline — last updated 12:04" when a poll failed (REQ-10, S6). Local time, UTC on hover. */
export function RefreshIndicator({ lastUpdated, stale }: { lastUpdated: Date | null; stale: boolean }) {
  const at = lastUpdated ? new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(lastUpdated) : "—";
  return (
    <p role="status" style={{ margin: 0, color: stale ? "#b00020" : "inherit", fontWeight: stale ? 700 : 400 }}
      title={lastUpdated ? `${lastUpdated.toISOString()} (UTC)` : undefined}>
      {stale ? "⚠ Offline — " : ""}{stale ? "last updated" : "Last updated"} {at}
    </p>
  );
}

