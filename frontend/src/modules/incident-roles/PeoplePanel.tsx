import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../access-control/AuthContext";
import { api, ApiError, LABEL_SUGGESTIONS, MAX_LABEL, type People, type UserHit } from "./api";
import { HandoffDialog } from "./HandoffDialog";

const touch = { minHeight: 44 } as const;
const SEARCH_DEBOUNCE_MS = 250;

/** Delays a fast-changing value (typing) so the user lookup runs once the user pauses, not per keystroke. */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function useLookup(term: string, enabled: boolean) {
  return useQuery({
    queryKey: ["user-lookup", term.trim()], enabled, staleTime: 30_000,
    queryFn: () => api<{ items: UserHit[] }>(`/users/lookup?q=${encodeURIComponent(term.trim())}`),
  });
}

/** People summary and management for one incident (REQ-4..8). Written text (labels, names) is rendered as text by React, so it is escaped on output. */
export function PeoplePanel({ publicId }: { publicId: string }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const key = ["people", publicId];
  const people = useQuery({ queryKey: key, queryFn: () => api<People>(`/incidents/${publicId}/people`) });
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [handing, setHanding] = useState(false);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState("");
  const [label, setLabel] = useState("");
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [hq, setHq] = useState("");
  const opener = useRef<HTMLElement | null>(null);

  const addHits = useLookup(useDebounced(q, SEARCH_DEBOUNCE_MS), q.trim().length > 0);
  const handoffHits = useLookup(useDebounced(hq, SEARCH_DEBOUNCE_MS), handing);

  const p = people.data;
  const canManage = !!p && (me?.role === "admin" || (me?.role === "responder" && me.id === p.commander?.user?.id));
  const locked = !canManage || !!p?.archived;

  const done = (next: People | undefined, msg: string) => {
    if (next) qc.setQueryData(key, next); else void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["incident", publicId] }); // the incident page also shows the IC
    setNotice(msg); setConflict(null); setHanding(false); setEditing(null); setPicked(""); setLabel(""); setQ("");
    opener.current?.focus();
  };
  const failed = (e: unknown) => {
    const err = e as ApiError;
    if (err.status === 409 && err.code === "commander_changed") {
      setHanding(false);
      void qc.invalidateQueries({ queryKey: key });
      setConflict("The Incident Commander changed while you were working. The current team is shown; review it and try again.");
    } else setNotice(err.message);
  };

  const add = useMutation({
    mutationFn: () => api<People>(`/incidents/${publicId}/responders`, { method: "POST", body: { userId: picked, ...(label.trim() ? { label } : {}) } }),
    onSuccess: (n) => done(n, "Responder added."), onError: failed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/incidents/${publicId}/responders/${id}`, { method: "DELETE" }),
    onSuccess: () => done(undefined, "Responder removed."), onError: failed,
  });
  const relabel = useMutation({
    mutationFn: (v: { id: string; label: string }) => api<People>(`/incidents/${publicId}/responders/${v.id}`, { method: "PATCH", body: { label: v.label.trim() || null } }),
    onSuccess: (n) => done(n, "Label updated."), onError: failed,
  });
  const handoff = useMutation({
    mutationFn: (v: { to: string; note: string }) => api<People>(`/incidents/${publicId}/commander`, {
      method: "PUT", body: { toUserId: v.to, expectedCommanderId: p!.commander.user.id, ...(v.note.trim() ? { note: v.note } : {}) },
    }),
    onSuccess: (n) => done(n, "Command handed off."), onError: failed,
  });

  if (people.isLoading) return <section aria-labelledby="ppl-h"><h2 id="ppl-h">People</h2><p>Loading…</p></section>;
  if (people.error || !p?.commander?.user) return <section aria-labelledby="ppl-h"><h2 id="ppl-h">People</h2><p role="alert">Could not load the team. <button onClick={() => void people.refetch()} style={touch}>Retry</button></p></section>;

  const why = p.archived ? "This incident is archived." : "Only the IC or an Admin can change this.";
  const taken = new Set([p.commander.user.id, ...p.responders.map((r) => r.user.id)]);
  const addCandidates = (addHits.data?.items ?? []).filter((u) => !taken.has(u.id));
  const err = (m: { error: unknown }) => (m.error as ApiError | null)?.message;

  return (
    <section aria-labelledby="ppl-h">
      <h2 id="ppl-h">People</h2>
      <div role="status" aria-live="polite">{notice}</div>
      {conflict && <div role="alert" style={{ border: "2px solid #c25400", padding: "0.5rem" }}>⚠ {conflict}</div>}
      {!p.commander.active && (
        <div role="alert" style={{ border: "2px solid #b00020", padding: "0.5rem", margin: "0.5rem 0" }}>
          ⚠ IC inactive: {p.commander.user.displayName}'s account is deactivated, so nobody is in charge of this incident.{" "}
          {me?.role === "admin" && !p.archived
            ? <button style={touch} onClick={(e) => { opener.current = e.currentTarget; setHanding(true); }}>Reassign now</button>
            : "Ask an Admin to reassign command."}
        </div>
      )}

      <div style={{ border: "1px solid #888", padding: "0.5rem", margin: "0.5rem 0" }}>
        <span style={{ border: "1px solid currentColor", borderRadius: 4, padding: "0 0.4rem", marginRight: "0.5rem" }}>★ Incident Commander</span>
        <strong>{p.commander.user.displayName}</strong>{!p.commander.active && " (inactive)"}
        <div>
          <button style={touch} disabled={locked} aria-describedby={locked ? "ppl-why" : undefined}
            onClick={(e) => { opener.current = e.currentTarget; setHanding(true); }}>Hand off command…</button>
          {locked && <span id="ppl-why"> {why}</span>}
        </div>
      </div>

      <h3>Responders</h3>
      {p.responders.length === 0 && <p>No responders besides the Incident Commander.</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {p.responders.map((r) => (
          <li key={r.user.id} style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", margin: "0.25rem 0" }}>
            <span>{r.user.displayName}{!r.active && " (inactive)"}</span>
            {r.label && <span style={{ border: "1px solid #888", borderRadius: 12, padding: "0 0.5rem" }}>{r.label}</span>}
            {editing?.id === r.user.id ? (
              <form onSubmit={(e) => { e.preventDefault(); relabel.mutate({ id: r.user.id, label: editing.label }); }}>
                <label htmlFor={`lbl-${r.user.id}`}>Label for {r.user.displayName}</label>{" "}
                <input id={`lbl-${r.user.id}`} list="ppl-labels" value={editing.label} maxLength={MAX_LABEL} style={touch}
                  onChange={(e) => setEditing({ id: r.user.id, label: e.target.value })} />{" "}
                <button type="submit" style={touch} disabled={relabel.isPending}>Save label</button>{" "}
                <button type="button" style={touch} onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <button style={touch} disabled={locked} onClick={(e) => { opener.current = e.currentTarget; setEditing({ id: r.user.id, label: r.label ?? "" }); }}
                  aria-label={`Edit label for ${r.user.displayName}`}>Edit label</button>
                <button style={touch} disabled={locked || remove.isPending} onClick={(e) => { opener.current = e.currentTarget; remove.mutate(r.user.id); }}
                  aria-label={`Remove ${r.user.displayName}`}>Remove</button>
              </>
            )}
          </li>
        ))}
      </ul>
      <datalist id="ppl-labels">{LABEL_SUGGESTIONS.map((l) => <option key={l} value={l} />)}</datalist>

      <form aria-label="Add responder" onSubmit={(e) => { e.preventDefault(); if (picked) add.mutate(); }}>
        <h3>Add responder</h3>
        <p><label htmlFor="ppl-q">Search people</label>{" "}
          <input id="ppl-q" value={q} maxLength={100} disabled={locked} style={touch} onChange={(e) => { setQ(e.target.value); setPicked(""); }} /></p>
        <p><label htmlFor="ppl-pick">Person</label>{" "}
          <select id="ppl-pick" value={picked} disabled={locked} style={touch} onChange={(e) => setPicked(e.target.value)}>
            <option value="">Choose…</option>
            {addCandidates.map((u) => <option key={u.id} value={u.id}>{u.displayName} ({u.email})</option>)}
          </select></p>
        <p><label htmlFor="ppl-label">Role label (optional)</label>{" "}
          <input id="ppl-label" list="ppl-labels" value={label} maxLength={MAX_LABEL} disabled={locked} style={touch} onChange={(e) => setLabel(e.target.value)} /></p>
        {add.isError && <p role="alert">⚠ {err(add)}</p>}
        {remove.isError && <p role="alert">⚠ {err(remove)}</p>}
        {relabel.isError && <p role="alert">⚠ {err(relabel)}</p>}
        <button type="submit" style={touch} disabled={locked || !picked || add.isPending}>{add.isPending ? "Adding…" : "Add responder"}</button>
      </form>

      {handing && (
        <HandoffDialog from={p.commander} candidates={handoffHits.data?.items ?? []} busy={handoff.isPending} error={err(handoff)}
          onSearch={setHq} onSubmit={(to, note) => handoff.mutate({ to, note })}
          onCancel={() => { setHanding(false); handoff.reset(); opener.current?.focus(); }} />
      )}
    </section>
  );
}
