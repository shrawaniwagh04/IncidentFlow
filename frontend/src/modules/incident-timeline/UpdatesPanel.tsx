import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Time } from "../incident-lifecycle/format";
import { api, ApiError, POLL_MS, STATUS_LABEL, type UpdatesPage } from "./api";

const touch = { minHeight: 44 } as const;

/** Status updates feed: readable by every role; the form only for Admin/Responder (REQ-6, REQ-7). */
export function UpdatesPanel({ publicId, canPost, currentStatus }: { publicId: string; canPost: boolean; currentStatus?: string }) {
  const qc = useQueryClient();
  const key = ["incident-updates", publicId];
  const q = useQuery({ queryKey: key, refetchInterval: POLL_MS, queryFn: () => api<UpdatesPage>(`/incidents/${publicId}/updates`) });
  const [message, setMessage] = useState("");
  const post = useMutation({
    mutationFn: () => api(`/incidents/${publicId}/updates`, { method: "POST", body: { message } }),
    onSuccess: () => { setMessage(""); void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["incident-timeline", publicId] }); },
  });
  const err = post.error as ApiError | null;
  return (
    <section aria-labelledby="upd-h">
      <h2 id="upd-h">Status updates</h2>
      {canPost && (
        <form aria-label="Post status update" onSubmit={(e) => { e.preventDefault(); post.mutate(); }}>
          <p>
            <label htmlFor="upd-msg">Message for stakeholders</label><br />
            <textarea id="upd-msg" rows={3} maxLength={2000} required value={message} onChange={(e) => setMessage(e.target.value)} style={{ width: "100%" }} />
            <small>{message.length}/2000</small>
          </p>
          {currentStatus && <p><small>Will show the current status: <strong>{STATUS_LABEL[currentStatus] ?? currentStatus}</strong>. Posting an update does not change the incident status.</small></p>}
          {err && <p role="alert">⚠ {err.fields?.message ?? err.message}</p>}
          <button type="submit" style={touch} disabled={post.isPending || !message.trim()}>{post.isPending ? "Posting…" : "Post update"}</button>
        </form>
      )}
      {q.isLoading && <p>Loading…</p>}
      {q.isError && <p role="alert">Could not load status updates.</p>}
      {q.data && !q.data.items.length && <p>No status updates yet.</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {q.data?.items.map((u) => (
          <li key={u.id} style={{ padding: "0.4rem 0", borderBottom: "1px solid #ccc" }}>
            <div><Time iso={u.postedAt} /> · {u.author.displayName} · <strong>{STATUS_LABEL[u.status] ?? u.status}</strong></div>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{u.message}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
