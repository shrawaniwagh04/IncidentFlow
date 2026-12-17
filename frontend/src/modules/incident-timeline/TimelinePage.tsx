import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../access-control/AuthContext";
import { api, ApiError, type TimelineEntry } from "./api";
import { NoteForm } from "./NoteForm";
import { TimelineList } from "./TimelineList";
import { UpdatesPanel } from "./UpdatesPanel";
import { useTimeline } from "./useTimeline";

/** Per-incident page: status updates for everyone; the internal timeline, notes and export only for Admin/Responder (REQ-7). */
export function TimelinePage() {
  const { publicId = "" } = useParams();
  const { me } = useAuth();
  const qc = useQueryClient();
  const canWrite = me?.role === "admin" || me?.role === "responder";
  const inc = useQuery({ queryKey: ["incident", publicId], queryFn: () => api<{ publicId: string; title: string; status: string; archivedAt: string | null }>(`/incidents/${publicId}`) });
  const { entries, loading, error, refresh } = useTimeline(publicId, canWrite);
  const [correcting, setCorrecting] = useState<TimelineEntry | null>(null);

  if (inc.isLoading) return <main style={{ padding: "1rem" }}><p>Loading…</p></main>;
  if (inc.error || !inc.data) {
    return <main style={{ padding: "1rem" }}><p role="alert">{(inc.error as ApiError | null)?.status === 404 ? "Incident not found." : "Could not load the incident."}</p></main>;
  }
  const archived = !!inc.data.archivedAt;
  const done = () => { setCorrecting(null); void refresh(); void qc.invalidateQueries({ queryKey: ["incident-updates", publicId] }); };

  return (
    <main style={{ padding: "1rem", maxWidth: 860 }}>
      <h1>{inc.data.publicId}: {inc.data.title}</h1>
      <p><Link to={`/incidents/${publicId}`}>← Back to incident</Link></p>
      {archived && <p role="status">🗄 This incident is archived. Notes and updates are read-only.</p>}

      <UpdatesPanel publicId={publicId} canPost={canWrite && !archived} currentStatus={inc.data.status} />

      {canWrite ? (
        <section aria-labelledby="tl-h">
          <h2 id="tl-h">Timeline</h2>
          <p><a href={`/api/incidents/${publicId}/export.md`} download>Export as Markdown</a></p>
          {!archived && <NoteForm key={correcting?.id ?? "new"} publicId={publicId} correcting={correcting} onDone={done} onCancel={correcting ? () => setCorrecting(null) : undefined} />}
          {loading && <p>Loading…</p>}
          {error && <p role="alert">Could not refresh the timeline: {error}</p>}
          <TimelineList entries={entries} onCorrect={archived ? undefined : (e) => setCorrecting(e)} />
        </section>
      ) : (
        <p>The internal timeline is visible to responders and admins only.</p>
      )}
    </main>
  );
}
