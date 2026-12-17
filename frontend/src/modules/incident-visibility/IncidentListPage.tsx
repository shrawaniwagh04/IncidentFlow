import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../access-control/api";
import { useAuth } from "../access-control/AuthContext";
import type { Service } from "../incident-lifecycle/api";
import { describeError, type IncidentList } from "./api";
import { EmptyState, ErrorState, LocalTime, RefreshIndicator, SeverityBadge, Skeleton, StatusBadge } from "./components";
import { FilterBar, FilterChips } from "./FilterBar";
import { emptyQuery, filterCount, parseQuery, toParams, type ListQuery, type SortField } from "./listQuery";
import { LiveRegionProvider, useAnnounce } from "./LiveRegion";
import { useLiveResource } from "./useLiveResource";

function SortHeader({ field, label, sort, onSort }: { field: SortField; label: string; sort: string; onSort: (s: string) => void }) {
  const active = sort.replace(/^-/, "") === field;
  const desc = sort.startsWith("-");
  // Click cycles: ascending, descending, then back to ascending on a new field.
  const next = active && !desc ? `-${field}` : field;
  return (
    <th scope="col" aria-sort={active ? (desc ? "descending" : "ascending") : "none"}>
      <button className="vis-sort" onClick={() => onSort(next)}>{label}<span aria-hidden="true">{active ? (desc ? " ▼" : " ▲") : ""}</span></button>
    </th>
  );
}

function ListBody() {
  const { me } = useAuth();
  const announce = useAnnounce();
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => parseQuery(params), [params]);
  const apiParams = useMemo(() => { const p = toParams(query); p.set("pageSize", "25"); return p.toString(); }, [query]);
  const live = useLiveResource<IncidentList>(`/incidents?${apiParams}`);
  const services = useQuery({ queryKey: ["services", "all"], staleTime: 60_000, queryFn: () => api<{ items: Service[] }>("/services") });
  const serviceNames = useMemo(() => Object.fromEntries((services.data?.items ?? []).map((s) => [s.id, s.name])), [services.data]);
  const icNames = useRef<Record<string, string>>({}).current;

  const apply = (q: ListQuery) => setParams(toParams(q), { replace: false });
  const total = live.data?.total;
  const announcedFor = useRef("");
  useEffect(() => {
    // Announce the result count once per query, not on every poll.
    if (total === undefined || live.loading || announcedFor.current === apiParams) return;
    announcedFor.current = apiParams;
    announce(`${total} incident${total === 1 ? "" : "s"} found`);
  }, [total, live.loading, apiParams, announce]);

  const canDeclare = me?.role === "admin" || me?.role === "responder";
  const hasFilters = filterCount(query) > 0;
  const pages = live.data ? Math.max(1, Math.ceil(live.data.total / live.data.pageSize)) : 1;

  return (
    <main style={{ padding: "1rem" }}>
      <h1>Incidents</h1>
      <FilterBar query={query} onChange={apply} icNames={icNames} />
      <FilterChips query={query} onChange={apply} serviceNames={serviceNames} icNames={icNames} />
      <RefreshIndicator lastUpdated={live.lastUpdated} stale={live.stale} />

      <div aria-busy={live.loading}>
        {live.error ? (
          <ErrorState message={describeError(live.error, "incidents")} onRetry={() => void live.refresh()} />
        ) : !live.data ? (
          <Skeleton label="Loading incidents" rows={5} />
        ) : live.data.items.length === 0 ? (
          hasFilters ? (
            <EmptyState title="No incidents match these filters."><button className="vis-touch" onClick={() => apply(emptyQuery())}>Clear filters</button></EmptyState>
          ) : (
            <EmptyState title="No incidents yet.">{canDeclare && <p><Link className="vis-touch" to="/incidents/new">Declare incident</Link></p>}</EmptyState>
          )
        ) : (
          <>
            <p>{live.data.total} incident{live.data.total === 1 ? "" : "s"}</p>
            <table className="vis-table">
              <caption className="vis-sr-only">Incidents</caption>
              <thead>
                <tr>
                  <th scope="col">Incident</th>
                  <SortHeader field="severity" label="Severity" sort={query.sort} onSort={(sort) => apply({ ...query, sort, page: 1 })} />
                  <SortHeader field="status" label="Status" sort={query.sort} onSort={(sort) => apply({ ...query, sort, page: 1 })} />
                  <th scope="col">Services</th><th scope="col">IC</th>
                  <SortHeader field="declared_at" label="Declared" sort={query.sort} onSort={(sort) => apply({ ...query, sort, page: 1 })} />
                </tr>
              </thead>
              <tbody>
                {live.data.items.map((r) => (
                  <tr key={r.publicId}>
                    <td data-label="Incident"><Link className="vis-row-link" to={`/incidents/${r.publicId}`}>{r.publicId}: {r.title}</Link>{r.archived && <span> 🗄 Archived</span>}</td>
                    <td data-label="Severity"><SeverityBadge severity={r.severity} /></td>
                    <td data-label="Status"><StatusBadge status={r.status} /></td>
                    <td data-label="Services">{r.services.map((s) => s.name).join(", ")}</td>
                    <td data-label="IC">{r.commander.name}</td>
                    <td data-label="Declared"><LocalTime iso={r.declaredAt} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <nav aria-label="Pagination" style={{ display: "flex", gap: "1rem", alignItems: "center", marginTop: "0.5rem" }}>
              <button className="vis-touch" disabled={query.page <= 1} onClick={() => apply({ ...query, page: query.page - 1 })}>Previous</button>
              <span>Page {live.data.page} of {pages}</span>
              <button className="vis-touch" disabled={query.page >= pages} onClick={() => apply({ ...query, page: query.page + 1 })}>Next</button>
            </nav>
          </>
        )}
      </div>
    </main>
  );
}

export function IncidentListPage() {
  return <LiveRegionProvider><ListBody /></LiveRegionProvider>;
}
