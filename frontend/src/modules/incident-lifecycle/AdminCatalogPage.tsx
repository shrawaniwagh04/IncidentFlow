import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ApiError, type Service, type Severity } from "./api";

const touch = { minHeight: 44, minWidth: 44 } as const;

function SeverityRow({ s, onSaved }: { s: Severity; onSaved: (m: string) => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(s.description);
  const save = useMutation({
    mutationFn: () => api(`/severities/${s.key}`, { method: "PUT", body: { description: text } }),
    onSuccess: () => { onSaved(`Saved ${s.key}.`); void qc.invalidateQueries({ queryKey: ["severities"] }); },
  });
  const err = save.error as ApiError | null;
  return (
    <li style={{ marginBottom: "0.75rem" }}>
      <label htmlFor={`sev-${s.key}`}><strong>{s.key}</strong> description</label>{" "}
      <input id={`sev-${s.key}`} value={text} maxLength={500} onChange={(e) => setText(e.target.value)} style={{ ...touch, width: "28rem", maxWidth: "100%" }} aria-invalid={!!err} />{" "}
      <button style={touch} disabled={save.isPending || !text.trim() || text === s.description} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save"}</button>
      {err && <span role="alert"> {err.fields?.description ?? err.message}</span>}
    </li>
  );
}

export function AdminCatalogPage() {
  const qc = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [name, setName] = useState("");
  const sev = useQuery({ queryKey: ["severities"], staleTime: 60_000, queryFn: () => api<{ items: Severity[] }>("/severities") });
  const svc = useQuery({ queryKey: ["services"], queryFn: () => api<{ items: Service[] }>("/services") });
  const done = (m: string) => { setMessage(m); void qc.invalidateQueries({ queryKey: ["services"] }); };

  const add = useMutation({
    mutationFn: () => api<Service>("/services", { method: "POST", body: { name } }),
    onSuccess: (s) => { setName(""); done(`Added ${s.name}.`); },
  });
  const patch = useMutation({
    mutationFn: ({ s, body }: { s: Service; body: object }) => api<Service>(`/services/${s.id}`, { method: "PATCH", body }),
    onSuccess: (s) => done(`Updated ${s.name}.`),
    onError: (e) => setMessage((e as ApiError).message),
  });
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const addErr = add.error as ApiError | null;
  const onAdd = (e: FormEvent) => { e.preventDefault(); add.mutate(); };

  return (
    <main style={{ padding: "1rem", maxWidth: 900 }}>
      <h1>Severities and services</h1>
      <p role="status" aria-live="polite">{message}</p>

      <section aria-labelledby="sev-h">
        <h2 id="sev-h">Severity descriptions</h2>
        <p>Edits apply to every incident, past and present. The keys SEV1–SEV4 cannot be changed.</p>
        {sev.isLoading && <p>Loading…</p>}
        {sev.error && <p role="alert">Could not load severities.</p>}
        <ul style={{ listStyle: "none", padding: 0 }}>{sev.data?.items.map((s) => <SeverityRow key={s.key + s.description} s={s} onSaved={setMessage} />)}</ul>
      </section>

      <section aria-labelledby="svc-h">
        <h2 id="svc-h">Service catalog</h2>
        <form onSubmit={onAdd}>
          <label htmlFor="svc-name">New service name</label>{" "}
          <input id="svc-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} aria-invalid={!!addErr} aria-describedby={addErr ? "svc-err" : undefined} style={touch} />{" "}
          <button type="submit" style={touch} disabled={add.isPending || !name.trim()}>{add.isPending ? "Adding…" : "Add service"}</button>
          {addErr && <p id="svc-err" role="alert">{addErr.code === "duplicate_name" ? "A service with this name already exists." : addErr.fields?.name ?? addErr.message}</p>}
        </form>
        {svc.isLoading && <p>Loading…</p>}
        {svc.error && <p role="alert">Could not load services.</p>}
        {svc.data && svc.data.items.length === 0 && <p>No services yet. Add the first one above; incidents need at least one service.</p>}
        <ul style={{ paddingLeft: 0, listStyle: "none" }}>
          {svc.data?.items.map((s) => (
            <li key={s.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.5rem" }}>
              {renaming?.id === s.id ? (
                <>
                  <label htmlFor={`rn-${s.id}`} className="sr-only" style={{ position: "absolute", left: -9999 }}>Rename {s.name}</label>
                  <input id={`rn-${s.id}`} value={renaming.name} maxLength={100} onChange={(e) => setRenaming({ id: s.id, name: e.target.value })} style={touch} />
                  <button style={touch} onClick={() => { patch.mutate({ s, body: { name: renaming.name } }); setRenaming(null); }}>Save name</button>
                  <button style={touch} onClick={() => setRenaming(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <span>{s.name}</span>
                  <span>{s.active ? "✔ active" : "⊘ inactive"}</span>
                  <button style={touch} onClick={() => setRenaming({ id: s.id, name: s.name })} aria-label={`Rename ${s.name}`}>Rename</button>
                  <button style={touch} onClick={() => patch.mutate({ s, body: { active: !s.active } })} aria-label={`${s.active ? "Deactivate" : "Reactivate"} ${s.name}`}>{s.active ? "Deactivate" : "Reactivate"}</button>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
