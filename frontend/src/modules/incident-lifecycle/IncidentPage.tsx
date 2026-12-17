import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "../access-control/AuthContext";
import {
  api, ApiError, SEVERITY_KEYS, STATUS_LABEL, STATUSES, type Change, type Incident, type Service, type SeverityKey, type Status,
} from "./api";
import { SeverityBadge, StatusBadge } from "./Badges";
import { Time } from "./format";
import { ResolveDialog } from "./ResolveDialog";
import { PeoplePanel } from "../incident-roles/PeoplePanel";

const touch = { minHeight: 44 } as const;
const describeChange = (c: Change) => `${c.type}${c.reason ? ` (${c.reason})` : ""}`;

export function IncidentPage() {
  const { publicId = "" } = useParams();
  const { me } = useAuth();
  const qc = useQueryClient();
  const key = ["incident", publicId];
  const inc = useQuery({ queryKey: key, queryFn: () => api<Incident>(`/incidents/${publicId}`) });
  const canSeeHistory = me?.role === "admin" || me?.role === "responder";
  const history = useQuery({ queryKey: ["incident-changes", publicId], enabled: canSeeHistory, queryFn: () => api<{ items: Change[] }>(`/incidents/${publicId}/changes`) });
  const services = useQuery({ queryKey: ["services", "active"], staleTime: 60_000, queryFn: () => api<{ items: Service[] }>("/services?active=true") });

  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [sev, setSev] = useState<SeverityKey | "">("");
  const [status, setStatus] = useState<Status | "">("");
  const [reason, setReason] = useState("");
  const [resolving, setResolving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ title: string; description: string; serviceIds: number[] }>({ title: "", description: "", serviceIds: [] });
  const opener = useRef<HTMLElement | null>(null);

  const done = (i: Incident, msg: string) => {
    qc.setQueryData(key, i);
    void qc.invalidateQueries({ queryKey: ["incident-changes", publicId] });
    setConflict(false); setNotice(msg); setReason(""); setSev(""); setStatus(""); setResolving(false); setEditing(false);
    opener.current?.focus();
  };
  const failed = (e: unknown) => {
    const err = e as ApiError;
    if (err.status === 409 && err.code === "stale_version") { setConflict(true); setResolving(false); void qc.invalidateQueries({ queryKey: key }); }
    else setNotice(err.message);
  };
  const post = (path: string, body: object, msg: string, method = "POST") =>
    api<Incident>(`/incidents/${publicId}${path}`, { method, body: { version: inc.data!.version, ...body } }).then((i) => done(i, msg));
  const severity = useMutation({ mutationFn: () => post("/severity", { severity: sev, reason: reason || undefined }, "Severity updated."), onError: failed });
  const changeStatus = useMutation({
    mutationFn: (summary?: string) => post("/status", { status, reason: reason || undefined, resolutionSummary: summary }, status === "resolved" ? "Incident resolved." : "Status updated."),
    onError: failed,
  });
  const save = useMutation({ mutationFn: () => post("", draft, "Incident updated.", "PATCH"), onError: failed });
  const archive = useMutation({ mutationFn: (a: boolean) => post(a ? "/archive" : "/unarchive", {}, a ? "Archived." : "Unarchived."), onError: failed });

  if (inc.isLoading) return <main style={{ padding: "1rem" }}><p>Loading…</p></main>;
  if (inc.error || !inc.data) {
    const nf = (inc.error as ApiError | null)?.status === 404;
    return <main style={{ padding: "1rem" }}><p role="alert">{nf ? "Incident not found." : "Could not load the incident."}</p></main>;
  }
  const i = inc.data;
  const canChange = me?.role === "admin" || (me?.role === "responder" && me.id === i.commander.id);
  const why = `Only the IC (${i.commander.displayName}) or an Admin can change this.`;
  const locked = !canChange || !!i.archivedAt;
  const resolveErr = (changeStatus.error as ApiError | null)?.fields?.resolutionSummary ?? (changeStatus.error as ApiError | null)?.message;

  const startEdit = (el: HTMLElement) => {
    opener.current = el;
    setDraft({ title: i.title, description: i.description, serviceIds: i.services.map((s) => s.id) });
    setEditing(true);
  };
  const applyStatus = (el: HTMLElement) => {
    opener.current = el;
    if (status === "resolved") setResolving(true); else changeStatus.mutate(undefined);
  };
  const editable = [...(services.data?.items ?? []), ...i.services.filter((s) => !(services.data?.items ?? []).some((x) => x.id === s.id))];

  return (
    <main style={{ padding: "1rem", maxWidth: 860 }}>
      <h1>{i.publicId}: {i.title}</h1>
      <p><SeverityBadge severity={i.severity.key} /> <StatusBadge status={i.status} /> {i.archivedAt && <span>🗄 Archived</span>}</p>
      <p>{i.severity.description}</p>
      <div role="status" aria-live="polite">{notice}</div>
      {conflict && (
        <div role="alert" style={{ border: "2px solid #c25400", padding: "0.5rem", margin: "0.5rem 0" }}>
          ⚠ This incident was changed by {i.lastChange?.actor.displayName ?? "someone else"}
          {i.lastChange && <> at <Time iso={i.lastChange.at} /></>}. The current values are shown below; review them and apply your change again if it still applies.
        </div>
      )}

      <dl>
        <dt>Incident Commander</dt><dd>{i.commander.displayName}</dd>
        <dt>Declared</dt><dd><Time iso={i.declaredAt} /> by {i.declaredBy.displayName}</dd>
        {i.resolvedAt && <><dt>Resolved</dt><dd><Time iso={i.resolvedAt} /></dd></>}
        <dt>Affected services</dt><dd>{i.services.map((s) => s.name + (s.active ? "" : " (inactive)")).join(", ")}</dd>
        {i.resolutionSummary && <><dt>Resolution summary</dt><dd>{i.resolutionSummary}</dd></>}
        <dt>Description</dt><dd style={{ whiteSpace: "pre-wrap" }}>{i.description || "No description."}</dd>
      </dl>

      <PeoplePanel publicId={i.publicId} />

      <section aria-labelledby="ctl-h">
        <h2 id="ctl-h">Update</h2>
        {!canChange && <p id="why">{why}</p>}
        {i.archivedAt && <p>This incident is archived. Unarchive it to make changes.</p>}
        <p>
          <label htmlFor="c-sev">Severity</label>{" "}
          <select id="c-sev" value={sev} disabled={locked} aria-describedby={!canChange ? "why" : undefined} onChange={(e) => setSev(e.target.value as SeverityKey)} style={touch}>
            <option value="">Change severity…</option>
            {SEVERITY_KEYS.filter((k) => k !== i.severity.key).map((k) => <option key={k} value={k}>{k}</option>)}
          </select>{" "}
          <button style={touch} disabled={locked || !sev || severity.isPending} onClick={(e) => { opener.current = e.currentTarget; severity.mutate(); }}>Apply severity</button>
        </p>
        <p>
          <label htmlFor="c-status">Status</label>{" "}
          <select id="c-status" value={status} disabled={locked} aria-describedby={!canChange ? "why" : undefined} onChange={(e) => setStatus(e.target.value as Status)} style={touch}>
            <option value="">{i.status === "resolved" ? "Reopen as…" : "Change status…"}</option>
            {STATUSES.filter((s) => s !== i.status && (i.status !== "resolved" || s !== "resolved")).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>{" "}
          <button style={touch} disabled={locked || !status || changeStatus.isPending} onClick={(e) => applyStatus(e.currentTarget)}>
            {status === "resolved" ? "Resolve…" : i.status === "resolved" ? "Reopen" : "Apply status"}
          </button>
        </p>
        <p><label htmlFor="c-reason">Reason (optional)</label>{" "}
          <input id="c-reason" value={reason} maxLength={500} disabled={locked} onChange={(e) => setReason(e.target.value)} style={{ ...touch, width: "min(24rem, 100%)" }} /></p>
        <p>
          <button style={touch} disabled={locked || editing} onClick={(e) => startEdit(e.currentTarget)}>Edit details</button>{" "}
          {me?.role === "admin" && i.status === "resolved" && !i.archivedAt && <button style={touch} onClick={(e) => { opener.current = e.currentTarget; archive.mutate(true); }}>Archive</button>}
          {me?.role === "admin" && i.archivedAt && <button style={touch} onClick={(e) => { opener.current = e.currentTarget; archive.mutate(false); }}>Unarchive</button>}
        </p>
      </section>

      {editing && (
        <form aria-label="Edit incident" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <p><label htmlFor="e-title">Title</label><br /><input id="e-title" value={draft.title} maxLength={200} onChange={(e) => setDraft({ ...draft, title: e.target.value })} style={{ ...touch, width: "100%" }} /></p>
          <p><label htmlFor="e-desc">Description</label><br /><textarea id="e-desc" rows={4} maxLength={10000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} style={{ width: "100%" }} /></p>
          <fieldset><legend>Affected services</legend>
            {editable.map((s) => (
              <div key={s.id} style={{ ...touch, display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <input type="checkbox" id={`e-svc-${s.id}`} checked={draft.serviceIds.includes(s.id)}
                  onChange={() => setDraft((d) => ({ ...d, serviceIds: d.serviceIds.includes(s.id) ? d.serviceIds.filter((x) => x !== s.id) : [...d.serviceIds, s.id] }))} />
                <label htmlFor={`e-svc-${s.id}`}>{s.name}{s.active ? "" : " (inactive)"}</label>
              </div>
            ))}
          </fieldset>
          {save.isError && <p role="alert">⚠ {(save.error as ApiError).fields?.serviceIds ?? (save.error as ApiError).fields?.title ?? (save.error as ApiError).message}</p>}
          <button type="submit" style={touch} disabled={save.isPending || !draft.title.trim()}>{save.isPending ? "Saving…" : "Save changes"}</button>{" "}
          <button type="button" style={touch} onClick={() => { setEditing(false); opener.current?.focus(); }}>Cancel</button>
        </form>
      )}

      {resolving && <ResolveDialog busy={changeStatus.isPending} error={resolveErr} onSubmit={(s) => changeStatus.mutate(s)} onCancel={() => { setResolving(false); opener.current?.focus(); }} />}

      {canSeeHistory && (
        <section aria-labelledby="hist-h">
          <h2 id="hist-h">Change history</h2>
          {history.isLoading && <p>Loading…</p>}
          <ol>
            {history.data?.items.map((c) => (
              <li key={c.id}><Time iso={c.at} /> · {c.actor.displayName} · {describeChange(c)}</li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
