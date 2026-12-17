import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api, ApiError, type TimelineEntry } from "./api";

const touch = { minHeight: 44 } as const;

/** Add a note, or (with `correcting`) a correction of an existing entry (REQ-4, REQ-5). */
export function NoteForm({ publicId, correcting, onDone, onCancel }: {
  publicId: string; correcting?: TimelineEntry | null; onDone: () => void; onCancel?: () => void;
}) {
  const [body, setBody] = useState("");
  const [when, setWhen] = useState(""); // datetime-local, viewer's local time
  const save = useMutation({
    mutationFn: () => api(`/incidents/${publicId}/timeline/${correcting ? `${correcting.id}/corrections` : "notes"}`, {
      method: "POST", body: { body, ...(when ? { occurredAt: new Date(when).toISOString() } : {}) },
    }),
    onSuccess: () => { setBody(""); setWhen(""); onDone(); },
  });
  const err = save.error as ApiError | null;
  const label = correcting ? "Correction" : "New note";
  return (
    <form aria-label={correcting ? "Add correction" : "Add note"} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {correcting && <p>Correcting: “{correcting.body.slice(0, 120)}”</p>}
      <p>
        <label htmlFor="note-body">{label}</label><br />
        <textarea id="note-body" rows={3} maxLength={4000} required value={body} onChange={(e) => setBody(e.target.value)}
          autoFocus={!!correcting} aria-invalid={!!err?.fields?.body} style={{ width: "100%" }} />
        <small>{body.length}/4000 · plain text</small>
      </p>
      <p>
        <label htmlFor="note-when">Happened at (optional, your local time)</label><br />
        <input id="note-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-describedby="note-when-help" style={touch} />
        <br /><small id="note-when-help">Leave empty for now. Cannot be in the future or before the incident was declared.</small>
      </p>
      {err && <p role="alert">⚠ {err.fields?.occurredAt ?? err.fields?.body ?? err.message}</p>}
      <button type="submit" style={touch} disabled={save.isPending || !body.trim()}>{save.isPending ? "Saving…" : correcting ? "Add correction" : "Add note"}</button>{" "}
      {onCancel && <button type="button" style={touch} onClick={onCancel}>Cancel</button>}
    </form>
  );
}
