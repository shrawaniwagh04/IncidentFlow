import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../access-control/api";
import { useAuth } from "../access-control/AuthContext";
import { SEVERITY_KEYS, STATUS_LABEL, STATUSES, type Service } from "../incident-lifecycle/api";
import { emptyQuery, filterCount, type ListQuery } from "./listQuery";

const SEARCH_DEBOUNCE_MS = 300;
interface Hit { id: string; displayName: string; email: string }

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Text changes wait 300 ms before they reach the URL; selects apply at once (design "List query"). */
function useDebouncedCallback(value: string, ms: number, commit: (v: string) => void) {
  useEffect(() => { const t = setTimeout(() => commit(value), ms); return () => clearTimeout(t); }, [value, ms]);
}

export function FilterBar({ query, onChange, icNames }: { query: ListQuery; onChange: (q: ListQuery) => void; icNames: Record<string, string> }) {
  const { me } = useAuth();
  const services = useQuery({ queryKey: ["services", "all"], staleTime: 60_000, queryFn: () => api<{ items: Service[] }>("/services") });
  const [text, setText] = useState(query.q);
  const [icSearch, setIcSearch] = useState("");
  const [open, setOpen] = useState(() => typeof window === "undefined" || window.innerWidth > 640);
  const hits = useQuery({
    queryKey: ["user-lookup", icSearch.trim()], enabled: icSearch.trim().length > 0, staleTime: 30_000,
    queryFn: () => api<{ items: Hit[] }>(`/users/lookup?q=${encodeURIComponent(icSearch.trim())}`),
  });

  useEffect(() => { setText(query.q); }, [query.q]); // back/forward or "Clear all" resets the box
  useDebouncedCallback(text, SEARCH_DEBOUNCE_MS, (v) => { if (v.trim() !== query.q.trim()) onChange({ ...query, q: v, page: 1 }); });
  const set = (patch: Partial<ListQuery>) => onChange({ ...query, ...patch, page: 1 });
  const n = filterCount(query);

  return (
    <section aria-label="Filters">
      <p>
        <label htmlFor="f-q">Search by ID, title or description</label><br />
        <input id="f-q" type="search" className="vis-touch" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} style={{ width: "min(28rem, 100%)" }} />
      </p>
      <p>
        <button className="vis-touch" aria-expanded={open} aria-controls="f-panel" onClick={() => setOpen(!open)}>Filters ({n})</button>{" "}
        <button className="vis-touch" aria-pressed={query.ic === "me"} onClick={() => set({ ic: query.ic === "me" ? "" : "me" })}>Commanded by me</button>
        {n > 0 && <>{" "}<button className="vis-touch" onClick={() => onChange(emptyQuery())}>Clear all</button></>}
      </p>
      <div id="f-panel" hidden={!open}>
        <fieldset><legend>Status</legend>
          {STATUSES.map((s) => (
            <label key={s} className="vis-touch" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", marginRight: "1rem" }}>
              <input type="checkbox" checked={query.status.includes(s)} onChange={() => set({ status: toggle(query.status, s) })} />{STATUS_LABEL[s]}
            </label>
          ))}
        </fieldset>
        <fieldset><legend>Severity</legend>
          {SEVERITY_KEYS.map((s) => (
            <label key={s} className="vis-touch" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", marginRight: "1rem" }}>
              <input type="checkbox" checked={query.severity.includes(s)} onChange={() => set({ severity: toggle(query.severity, s) })} />{s}
            </label>
          ))}
        </fieldset>
        <fieldset><legend>Service</legend>
          {services.isLoading && <span>Loading services…</span>}
          {services.isError && <span role="alert">Couldn't load the services.</span>}
          {services.data?.items.map((s) => (
            <label key={s.id} className="vis-touch" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", marginRight: "1rem" }}>
              <input type="checkbox" checked={query.service.includes(s.id)} onChange={() => set({ service: toggle(query.service, s.id) })} />{s.name}{s.active ? "" : " (inactive)"}
            </label>
          ))}
        </fieldset>
        <fieldset><legend>Incident Commander</legend>
          <label htmlFor="f-ic-q">Search people</label>{" "}
          <input id="f-ic-q" className="vis-touch" maxLength={100} value={icSearch} onChange={(e) => setIcSearch(e.target.value)} />{" "}
          <label htmlFor="f-ic">Person</label>{" "}
          <select id="f-ic" className="vis-touch" value={query.ic} onChange={(e) => {
            const hit = hits.data?.items.find((h) => h.id === e.target.value);
            if (hit) icNames[hit.id] = hit.displayName; // remembered so the chip can show a name
            set({ ic: e.target.value });
          }}>
            <option value="">Anyone</option>
            {me && <option value="me">Me</option>}
            {query.ic && query.ic !== "me" && !hits.data?.items.some((h) => h.id === query.ic) && <option value={query.ic}>{icNames[query.ic] ?? "Selected person"}</option>}
            {hits.data?.items.map((h) => <option key={h.id} value={h.id}>{h.displayName} ({h.email})</option>)}
          </select>
        </fieldset>
        <fieldset><legend>Declared</legend>
          <label htmlFor="f-from">From</label>{" "}<input id="f-from" type="date" className="vis-touch" value={query.from} max={query.to || undefined} onChange={(e) => set({ from: e.target.value })} />{" "}
          <label htmlFor="f-to">To</label>{" "}<input id="f-to" type="date" className="vis-touch" value={query.to} min={query.from || undefined} onChange={(e) => set({ to: e.target.value })} />
        </fieldset>
        {me?.role === "admin" && (
          <label className="vis-touch" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
            <input type="checkbox" checked={query.includeArchived} onChange={() => set({ includeArchived: !query.includeArchived })} />Include archived incidents
          </label>
        )}
      </div>
    </section>
  );
}

/** Removable chips for every active filter (REQ-3, UI "List"). */
export function FilterChips({ query, onChange, serviceNames, icNames }: {
  query: ListQuery; onChange: (q: ListQuery) => void; serviceNames: Record<number, string>; icNames: Record<string, string>;
}) {
  const chips: { key: string; label: string; remove: Partial<ListQuery> }[] = [
    ...query.status.map((s) => ({ key: `s-${s}`, label: `Status: ${STATUS_LABEL[s]}`, remove: { status: query.status.filter((x) => x !== s) } })),
    ...query.severity.map((s) => ({ key: `v-${s}`, label: `Severity: ${s}`, remove: { severity: query.severity.filter((x) => x !== s) } })),
    ...query.service.map((s) => ({ key: `sv-${s}`, label: `Service: ${serviceNames[s] ?? s}`, remove: { service: query.service.filter((x) => x !== s) } })),
    ...(query.ic ? [{ key: "ic", label: `IC: ${query.ic === "me" ? "me" : icNames[query.ic] ?? "selected person"}`, remove: { ic: "" } }] : []),
    ...(query.from ? [{ key: "from", label: `From: ${query.from}`, remove: { from: "" } }] : []),
    ...(query.to ? [{ key: "to", label: `To: ${query.to}`, remove: { to: "" } }] : []),
    ...(query.q.trim() ? [{ key: "q", label: `Search: “${query.q.trim()}”`, remove: { q: "" } }] : []),
    ...(query.includeArchived ? [{ key: "arch", label: "Including archived", remove: { includeArchived: false } }] : []),
  ];
  if (!chips.length) return null;
  return (
    <ul aria-label="Active filters" style={{ listStyle: "none", padding: 0, margin: "0.25rem 0" }}>
      {chips.map((c) => (
        <li key={c.key} style={{ display: "inline" }}>
          <span className="vis-chip">{c.label}<button aria-label={`Remove filter ${c.label}`} onClick={() => onChange({ ...query, ...c.remove, page: 1 })}>×</button></span>
        </li>
      ))}
    </ul>
  );
}
