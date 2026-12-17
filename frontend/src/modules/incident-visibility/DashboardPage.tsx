import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../access-control/AuthContext";
import { describeError, type Dashboard, type IncidentRow } from "./api";
import { EmptyState, ErrorState, LocalTime, RefreshIndicator, RelativeTime, SeverityBadge, Skeleton, StatusBadge, useNow } from "./components";
import { LiveRegionProvider, useAnnounce } from "./LiveRegion";
import { STATUS_LABEL } from "../incident-lifecycle/api";
import { useLiveResource } from "./useLiveResource";

const CHANGED_MS = 8_000;

/** Which rows are new or changed between two payloads: drives the "Updated" cue and the announcement (REQ-10). */
export function diffRows(prev: IncidentRow[], next: IncidentRow[]): { changed: IncidentRow[]; statusChanged: IncidentRow[] } {
  const before = new Map(prev.map((r) => [r.publicId, r]));
  const changed = next.filter((r) => before.get(r.publicId)?.updatedAt !== r.updatedAt);
  const statusChanged = next.filter((r) => { const b = before.get(r.publicId); return b && b.status !== r.status; });
  return { changed, statusChanged };
}

export function IncidentTable({ rows, now, changedIds, caption, onFocusChange, onPointerChange }: {
  rows: IncidentRow[]; now: number; changedIds: Set<string>; caption: string;
  onFocusChange?: (inside: boolean) => void; onPointerChange?: (inside: boolean) => void;
}) {
  return (
    <table className="vis-table" onFocus={() => onFocusChange?.(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onFocusChange?.(false); }}
      onMouseEnter={() => onPointerChange?.(true)} onMouseLeave={() => onPointerChange?.(false)}>
      <caption className="vis-sr-only">{caption}</caption>
      <thead><tr><th scope="col">Incident</th><th scope="col">Severity</th><th scope="col">Status</th><th scope="col">Services</th><th scope="col">IC</th><th scope="col">Age</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.publicId} data-changed={changedIds.has(r.publicId)}>
            <td data-label="Incident">
              <Link className="vis-row-link" to={`/incidents/${r.publicId}`}>{r.publicId}: {r.title}</Link>
              {changedIds.has(r.publicId) && <span> <strong>Updated</strong></span>}
            </td>
            <td data-label="Severity"><SeverityBadge severity={r.severity} /></td>
            <td data-label="Status"><StatusBadge status={r.status} /></td>
            <td data-label="Services">{r.services.map((s) => s.name).join(", ")}</td>
            <td data-label="IC">{r.commander.name}</td>
            <td data-label="Age"><RelativeTime iso={r.updatedAt} now={now} /> <span className="vis-sr-only">since last update</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DashboardBody() {
  const { me } = useAuth();
  const announce = useAnnounce();
  const [changedIds, setChangedIds] = useState<Set<string>>(new Set());
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useLiveResource<Dashboard>("/dashboard", {
    onChange: (next, prev) => {
      const { changed, statusChanged } = diffRows([...prev.active, ...prev.resolvedRecent], [...next.active, ...next.resolvedRecent]);
      if (!changed.length) return;
      setChangedIds(new Set(changed.map((r) => r.publicId)));
      if (clearTimer.current) clearTimeout(clearTimer.current);
      clearTimer.current = setTimeout(() => setChangedIds(new Set()), CHANGED_MS);
      for (const r of statusChanged) announce(`${r.publicId} status is now ${STATUS_LABEL[r.status]}`);
      if (!statusChanged.length) announce(`${changed.length} incident${changed.length === 1 ? "" : "s"} changed`);
    },
  });
  useEffect(() => () => { if (clearTimer.current) clearTimeout(clearTimer.current); }, []);
  const now = useNow();

  // Order lock (REQ-10, TC-26): while focus or the pointer is inside the active list, rows keep their on-screen order
  // (their contents still update). "Apply new order" releases the lock.
  const [held, setHeld] = useState({ focus: false, pointer: false });
  const shown = useRef<string[]>([]);
  const locked = held.focus || held.pointer;
  const { rows, reorderPending } = useMemo(() => {
    const active = live.data?.active ?? [];
    const newOrder = active.map((r) => r.publicId);
    if (!locked || !shown.current.length) { shown.current = newOrder; return { rows: active, reorderPending: false }; }
    const pos = new Map(shown.current.map((id, i) => [id, i]));
    const kept = active.filter((r) => pos.has(r.publicId)).sort((a, b) => pos.get(a.publicId)! - pos.get(b.publicId)!);
    const added = active.filter((r) => !pos.has(r.publicId));
    const out = [...kept, ...added];
    return { rows: out, reorderPending: out.some((r, i) => r.publicId !== newOrder[i]) };
  }, [live.data, locked]);
  const applyOrder = () => { shown.current = []; setHeld({ focus: false, pointer: false }); };

  if (live.error && !live.data) return <main style={{ padding: "1rem" }}><h1>Dashboard</h1><ErrorState message={describeError(live.error, "the dashboard")} onRetry={() => void live.refresh()} /></main>;
  if (!live.data) return <main style={{ padding: "1rem" }} aria-busy="true"><h1>Dashboard</h1><Skeleton label="Loading the dashboard" rows={4} /></main>;
  const d = live.data;
  const canDeclare = me?.role === "admin" || me?.role === "responder";

  return (
    <main style={{ padding: "1rem" }}>
      <h1>Dashboard</h1>
      <RefreshIndicator lastUpdated={live.lastUpdated} stale={live.stale} />
      <ul aria-label="Active incidents by severity" style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", listStyle: "none", padding: 0 }}>
        {(["SEV1", "SEV2", "SEV3", "SEV4"] as const).map((k) => (
          <li key={k} style={{ border: "1px solid #888", borderRadius: 6, padding: "0.4rem 0.75rem" }}><SeverityBadge severity={k} /> <strong>{d.counts[k]}</strong> active</li>
        ))}
      </ul>

      <section aria-labelledby="act-h">
        <h2 id="act-h">Active incidents ({d.active.length})</h2>
        {reorderPending && <p role="status">The order has changed. <button className="vis-touch" onClick={applyOrder}>Apply new order</button></p>}
        {d.active.length === 0 ? (
          <EmptyState title="No active incidents.">{canDeclare && <p><Link className="vis-touch" to="/incidents/new">Declare incident</Link></p>}</EmptyState>
        ) : (
          <IncidentTable rows={rows} now={now} changedIds={changedIds} caption="Active incidents, most severe first, then oldest declared first"
            onFocusChange={(focus) => setHeld((h) => ({ ...h, focus }))} onPointerChange={(pointer) => setHeld((h) => ({ ...h, pointer }))} />
        )}
      </section>

      <section aria-labelledby="res-h">
        <h2 id="res-h">Recently resolved (last 7 days)</h2>
        {d.resolvedRecent.length === 0 ? <p>Nothing was resolved in the last 7 days.</p> : (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {d.resolvedRecent.map((r) => (
              <li key={r.publicId} style={{ padding: "0.4rem 0", borderBottom: "1px solid #ccc" }}>
                <Link className="vis-touch" to={`/incidents/${r.publicId}`}>{r.publicId}: {r.title}</Link> · <SeverityBadge severity={r.severity} /> · resolved {r.resolvedAt && <LocalTime iso={r.resolvedAt} />}
              </li>
            ))}
          </ul>
        )}
        <p><Link className="vis-touch" to="/incidents?status=resolved">View all resolved incidents</Link></p>
      </section>
    </main>
  );
}

export function DashboardPage() {
  return <LiveRegionProvider><DashboardBody /></LiveRegionProvider>;
}
