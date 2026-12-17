import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../access-control/AuthContext";
import { STATUS_LABEL, type Incident } from "../incident-lifecycle/api";
import type { People } from "../incident-roles/api";
import type { UpdatesPage } from "../incident-timeline/api";
import { ApiError, describeError } from "./api";
import { EmptyState, ErrorState, LocalTime, RefreshIndicator, RelativeTime, SeverityBadge, Skeleton, StatusBadge, useNow } from "./components";
import { LiveRegionProvider, useAnnounce } from "./LiveRegion";
import { LiveTimeline } from "./LiveTimeline";
import { useLiveResource, type Live } from "./useLiveResource";

/** Assumed shape of action-item's list (its design.md says only "list"); recorded in contracts.md. */
export interface ActionItemRow { publicId: string; title: string; status: string; dueDate?: string; owner?: { displayName: string } }
const ACTION_STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", done: "Done", wont_do: "Won't do" };

/** One independent section: its own loading, error with Retry, and body (REQ-8, REQ-15). */
function Section<T>({ id, title, live, what, children, extra }: {
  id: string; title: string; live: Live<T>; what: string; children: (data: T) => ReactNode; extra?: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-h`} aria-busy={live.loading && !live.data}>
      <h2 id={`${id}-h`}>{title}</h2>
      {extra}
      {live.error && !live.data ? <ErrorState message={describeError(live.error, what)} onRetry={() => void live.refresh()} />
        : !live.data ? <Skeleton label={`Loading ${what}`} />
        : children(live.data)}
    </section>
  );
}

function Summary({ i }: { i: Incident }) {
  return (
    <section aria-labelledby="sum-h">
      <h2 id="sum-h">Summary</h2>
      <p>{i.severity.description}</p>
      <dl>
        <dt>Description</dt><dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{i.description || "No description."}</dd>
        <dt>Affected services</dt><dd>{i.services.map((s) => s.name + (s.active ? "" : " (inactive)")).join(", ")}</dd>
        <dt>Declared</dt><dd><LocalTime iso={i.declaredAt} /> by {i.declaredBy.displayName}</dd>
        {i.resolvedAt && <><dt>Resolved</dt><dd><LocalTime iso={i.resolvedAt} /></dd></>}
        {i.resolutionSummary && <><dt>Resolution summary</dt><dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{i.resolutionSummary}</dd></>}
      </dl>
    </section>
  );
}

function PeopleList({ p }: { p: People }) {
  return (
    <>
      {!p.commander.active && <p role="alert">⚠ IC inactive: {p.commander.user.displayName}'s account is deactivated. An Admin must reassign command.</p>}
      <p><span style={{ border: "1px solid currentColor", borderRadius: 4, padding: "0 0.4rem", marginRight: "0.5rem" }}>★ Incident Commander</span><strong>{p.commander.user.displayName}</strong>{!p.commander.active && " (inactive)"}</p>
      {p.responders.length === 0 ? <p>No responders besides the Incident Commander.</p> : (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {p.responders.map((r) => (
            <li key={r.user.id}>{r.user.displayName}{!r.active && " (inactive)"}{r.label && <span style={{ border: "1px solid #888", borderRadius: 12, padding: "0 0.5rem", marginLeft: "0.5rem" }}>{r.label}</span>}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function Updates({ data, canPost, publicId, stakeholder }: { data: UpdatesPage; canPost: boolean; publicId: string; stakeholder: boolean }) {
  const items = [...data.items].sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt) || b.seq - a.seq);
  const [latest, ...older] = items;
  return (
    <>
      {canPost && <p><Link className="vis-touch" to={`/incidents/${publicId}/timeline`}>Post an update or add a correction</Link></p>}
      {!latest ? <p>No status updates yet.</p> : (
        <>
          <div style={{ border: stakeholder ? "3px solid #1f5f8b" : "1px solid #888", borderRadius: 6, padding: "0.5rem", margin: "0.5rem 0" }}>
            <div><strong>Latest update</strong> · <LocalTime iso={latest.postedAt} /> · {latest.author.displayName} · <strong>{STATUS_LABEL[latest.status as keyof typeof STATUS_LABEL] ?? latest.status}</strong></div>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{latest.message}</div>
          </div>
          <ul style={{ listStyle: "none", padding: 0 }}>
            {older.map((u) => (
              <li key={u.id} style={{ padding: "0.4rem 0", borderBottom: "1px solid #ccc" }}>
                <div><LocalTime iso={u.postedAt} /> · {u.author.displayName} · <strong>{STATUS_LABEL[u.status as keyof typeof STATUS_LABEL] ?? u.status}</strong></div>
                <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{u.message}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

type Tab = "timeline" | "updates" | "actions";

function DetailBody() {
  const { publicId = "" } = useParams();
  const { me } = useAuth();
  const announce = useAnnounce();
  const now = useNow();
  const canWrite = me?.role === "admin" || me?.role === "responder";
  const [tab, setTab] = useState<Tab>(canWrite ? "timeline" : "updates");
  const base = `/incidents/${publicId}`;

  // The incident header polls the tiny /version token and refetches the summary only when it changes (design "Detail refresh").
  const summary = useLiveResource<Incident>(base, {
    gatePath: `${base}/version`,
    onChange: (next, prev) => {
      if (next.status !== prev.status) announce(`${next.publicId} status is now ${STATUS_LABEL[next.status]}`);
      if (next.severity.key !== prev.severity.key) announce(`${next.publicId} severity is now ${next.severity.key}`);
      if (next.commander.id !== prev.commander.id) announce(`${next.publicId} Incident Commander is now ${next.commander.displayName}`);
    },
  });
  const people = useLiveResource<People>(`${base}/people`);
  const updates = useLiveResource<UpdatesPage>(`${base}/updates`, {
    onChange: (next, prev) => { if (next.items.length > prev.items.length) announce(`New status update on ${publicId}`); },
  });
  const actions = useLiveResource<{ items: ActionItemRow[] }>(`${base}/action-items`);

  const missing = summary.error instanceof ApiError && summary.error.status === 404;
  if (missing) {
    return <main style={{ padding: "1rem" }}><h1>Incident not found</h1><p>There is no incident {publicId}.</p><p><Link className="vis-touch" to="/">Back to the dashboard</Link></p></main>;
  }
  const i = summary.data;
  const tabs: { id: Tab; label: string }[] = [...(canWrite ? [{ id: "timeline" as const, label: "Timeline" }] : []), { id: "updates", label: "Updates" }, { id: "actions", label: "Actions" }];

  return (
    <main style={{ padding: "0 1rem 1rem" }}>
      <header className="vis-header">
        <p style={{ margin: 0 }}><Link to="/">← Dashboard</Link> · <Link to="/incidents">All incidents</Link></p>
        {i ? (
          <>
            <h1 style={{ margin: "0.25rem 0" }}>{i.publicId}: {i.title}</h1>
            <p style={{ margin: 0 }}>
              <SeverityBadge severity={i.severity.key} /> <StatusBadge status={i.status} /> {i.archivedAt && <span>🗄 Archived</span>} · IC <strong>{i.commander.displayName}</strong> · updated <RelativeTime iso={i.updatedAt} now={now} /> ago
              {canWrite && <> · <Link to={`${base}/manage`}>Manage incident</Link></>}
            </p>
          </>
        ) : summary.error ? (
          <ErrorState message={describeError(summary.error, "the incident")} onRetry={() => void summary.refresh()} />
        ) : <Skeleton label="Loading the incident" rows={2} />}
        <RefreshIndicator lastUpdated={summary.lastUpdated} stale={summary.stale || updates.stale || people.stale} />
      </header>

      {i && <Summary i={i} />}
      <Section id="ppl" title="People" live={people} what="the team">{(p) => <PeopleList p={p} />}</Section>

      <div className="vis-tabs" role="tablist" aria-label="Incident sections">
        {tabs.map((t) => (
          <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`pane-${t.id}`} className="vis-touch" onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <div className="vis-detail-cols">
        {canWrite ? (
          <div className="vis-pane" id="pane-timeline" role="tabpanel" aria-labelledby="tab-timeline" data-active={tab === "timeline"}>
            <section aria-labelledby="tl-h"><h2 id="tl-h">Timeline</h2><LiveTimeline publicId={publicId} canAddNote={!i?.archivedAt} onEntries={(n) => announce(`${n} new timeline ${n === 1 ? "entry" : "entries"}`)} /></section>
          </div>
        ) : (
          <div className="vis-pane" data-active="false"><p>The internal timeline is visible to responders and admins only.</p></div>
        )}
        <div className="vis-pane" id="pane-updates" role="tabpanel" aria-labelledby="tab-updates" data-active={tab === "updates"}>
          <Section id="upd" title="Status updates" live={updates} what="status updates">
            {(u) => <Updates data={u} canPost={canWrite && !i?.archivedAt} publicId={publicId} stakeholder={!canWrite} />}
          </Section>
        </div>
      </div>
      <div className="vis-pane" id="pane-actions" role="tabpanel" aria-labelledby="tab-actions" data-active={tab === "actions"}>
        <section aria-labelledby="act-h" aria-busy={actions.loading && !actions.data}>
          <h2 id="act-h">Action items</h2>
          {actions.error && !actions.data ? (
            actions.error instanceof ApiError && actions.error.status === 404
              ? <EmptyState title="Action items are not available yet." />
              : <ErrorState message={describeError(actions.error, "action items")} onRetry={() => void actions.refresh()} />
          ) : !actions.data ? <Skeleton label="Loading action items" /> : actions.data.items.length === 0 ? <p>No action items yet.</p> : (
            <ul style={{ listStyle: "none", padding: 0 }}>
              {actions.data.items.map((a) => (
                <li key={a.publicId} style={{ padding: "0.4rem 0", borderBottom: "1px solid #ccc" }}>
                  <strong>{a.title}</strong> · {ACTION_STATUS[a.status] ?? a.status}{a.owner && <> · {a.owner.displayName}</>}{a.dueDate && <> · due {a.dueDate}</>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

export function IncidentDetailPage() {
  return <LiveRegionProvider><DetailBody /></LiveRegionProvider>;
}
