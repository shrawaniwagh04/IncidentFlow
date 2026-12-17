import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, SEVERITY_KEYS, type Incident, type Service, type Severity, type SeverityKey } from "./api";
import { useAuth } from "../access-control/AuthContext";

interface Picked { id: string; displayName: string; email: string }
const touch = { minHeight: 44 } as const;

function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** One screen, no defaults for severity or IC; inline errors next to each field (REQ-1, S1). */
export function DeclarePage() {
  const nav = useNavigate();
  const { me } = useAuth();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<SeverityKey | "">("");
  const [serviceIds, setServiceIds] = useState<number[]>([]);
  const [ic, setIc] = useState<Picked | null>(null);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);

  const sev = useQuery({ queryKey: ["severities"], staleTime: 60_000, queryFn: () => api<{ items: Severity[] }>("/severities") });
  const svc = useQuery({ queryKey: ["services", "active"], staleTime: 60_000, queryFn: () => api<{ items: Service[] }>("/services?active=true") });
  const people = useQuery({
    queryKey: ["lookup", dq], enabled: dq.length > 0 && !ic,
    queryFn: () => api<{ items: Picked[] }>(`/users/lookup?q=${encodeURIComponent(dq)}`),
  });

  const declare = useMutation({
    mutationFn: () => api<Incident>("/incidents", { method: "POST", body: { title, description, severity, serviceIds, commanderId: ic?.id } }),
    onSuccess: (i) => nav(`/incidents/${i.publicId}`),
  });
  const err = declare.error as ApiError | null;
  const f = (k: string) => err?.fields?.[k];
  const toggle = (id: number) => setServiceIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // Client-side checks mirror the server so errors appear inline before a round trip; the server stays the authority.
  const [touched, setTouched] = useState(false);
  const local: Record<string, string> = {};
  if (!title.trim()) local.title = "Enter a title.";
  if (!severity) local.severity = "Choose a severity.";
  if (!serviceIds.length) local.serviceIds = "Pick at least one affected service.";
  if (!ic) local.commanderId = "Pick an Incident Commander.";
  else if (ic.id === me?.id) local.commanderId = "Pick someone other than yourself.";
  const show = (k: string) => (touched ? local[k] : undefined) ?? f(k);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(local).length) return;
    declare.mutate();
  };
  if (me?.role === "stakeholder") return <main style={{ padding: "1rem" }}><h1>Declare an incident</h1><p>Stakeholders have read-only access and cannot declare incidents.</p></main>;

  const Err = ({ k }: { k: string }) => (show(k) ? <p id={`err-${k}`} role="alert" style={{ margin: "0.25rem 0" }}>⚠ {show(k)}</p> : null);

  return (
    <main style={{ padding: "1rem", maxWidth: 720 }}>
      <h1>Declare an incident</h1>
      <form onSubmit={onSubmit} noValidate>
        <p><label htmlFor="d-title">Title <span aria-hidden="true">*</span></label><br />
          <input id="d-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} aria-required="true" aria-invalid={!!show("title")} aria-describedby="err-title" style={{ ...touch, width: "100%" }} />
          <Err k="title" /></p>

        <fieldset aria-describedby="err-severity" style={{ marginBottom: "1rem" }}>
          <legend>Severity <span aria-hidden="true">*</span></legend>
          {sev.isLoading && <p>Loading…</p>}
          {SEVERITY_KEYS.map((k) => (
            <div key={k} style={{ ...touch, display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <input type="radio" id={`d-sev-${k}`} name="severity" value={k} checked={severity === k} onChange={() => setSeverity(k)} />
              <label htmlFor={`d-sev-${k}`}><strong>{k}</strong>: {sev.data?.items.find((s) => s.key === k)?.description}</label>
            </div>
          ))}
          <Err k="severity" />
        </fieldset>

        <fieldset aria-describedby="err-serviceIds" style={{ marginBottom: "1rem" }}>
          <legend>Affected services <span aria-hidden="true">*</span></legend>
          {svc.isLoading && <p>Loading…</p>}
          {svc.data && svc.data.items.length === 0 && <p>No services in the catalog yet. Ask an Admin to add one.</p>}
          {svc.data?.items.map((s) => (
            <div key={s.id} style={{ ...touch, display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <input type="checkbox" id={`d-svc-${s.id}`} checked={serviceIds.includes(s.id)} onChange={() => toggle(s.id)} />
              <label htmlFor={`d-svc-${s.id}`}>{s.name}</label>
            </div>
          ))}
          <Err k="serviceIds" />
        </fieldset>

        <p><label htmlFor="d-ic">Incident Commander (someone other than you) <span aria-hidden="true">*</span></label><br />
          {ic ? (
            <span>{ic.displayName} ({ic.email}) <button type="button" style={touch} onClick={() => { setIc(null); setQ(""); }}>Change</button></span>
          ) : (
            <>
              <input id="d-ic" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" aria-invalid={!!show("commanderId")} aria-describedby="err-commanderId" style={{ ...touch, width: "100%" }} />
              <ul aria-label="Matching users" style={{ listStyle: "none", padding: 0 }}>
                {people.data?.items.filter((p) => p.id !== me?.id).map((p) => (
                  <li key={p.id}><button type="button" style={{ ...touch, width: "100%", textAlign: "left" }} onClick={() => setIc(p)}>{p.displayName} ({p.email})</button></li>
                ))}
              </ul>
            </>
          )}
          <Err k="commanderId" /></p>

        <p><label htmlFor="d-desc">Description</label><br />
          <textarea id="d-desc" value={description} maxLength={10000} rows={4} onChange={(e) => setDescription(e.target.value)} style={{ width: "100%" }} /></p>

        {err && !err.fields && <p role="alert">⚠ {err.message}</p>}
        <button type="submit" style={touch} disabled={declare.isPending}>{declare.isPending ? "Declaring…" : "Declare incident"}</button>
      </form>
    </main>
  );
}
