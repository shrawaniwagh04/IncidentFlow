import type { TimelineEntry } from "./api";
import { Time } from "../incident-lifecycle/format";

// Never colour alone: each kind has a text label and an icon.
const KIND = {
  system: { label: "System", icon: "⚙" },
  note: { label: "Note", icon: "✎" },
  correction: { label: "Correction", icon: "↳" },
} as const;
const LATE_MS = 60_000;

/** Semantic list (REQ-1, a11y): React escapes all text, so notes containing HTML or Markdown render inertly (TC-41). */
export function TimelineList({ entries, onCorrect }: { entries: TimelineEntry[]; onCorrect?: (e: TimelineEntry) => void }) {
  if (!entries.length) return <p>No timeline entries yet.</p>;
  const byId = new Map(entries.map((e) => [e.id, e]));
  return (
    <ol aria-label="Incident timeline" style={{ listStyle: "none", padding: 0 }}>
      {entries.map((e) => {
        const k = KIND[e.kind];
        const late = Date.parse(e.recordedAt) - Date.parse(e.occurredAt) > LATE_MS;
        return (
          <li key={e.id} id={`entry-${e.id}`} style={{ borderLeft: e.kind === "system" ? "3px dotted #666" : "3px solid #333", padding: "0.4rem 0.75rem", margin: "0.4rem 0" }}>
            <div>
              <Time iso={e.occurredAt} /> · <strong><span aria-hidden="true">{k.icon}</span> {k.label}</strong> · {e.actor?.displayName ?? "System"}
              {late && <small> · recorded <Time iso={e.recordedAt} /></small>}
            </div>
            {e.correctsEntryId && (
              <div><small>Correction of {byId.get(e.correctsEntryId) ? <a href={`#entry-${e.correctsEntryId}`}>an earlier entry</a> : "an earlier entry"}</small></div>
            )}
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{e.body}</div>
            {e.correctedBy.length > 0 && (
              <div><small>⚠ Corrected by {e.correctedBy.map((id, i) => <span key={id}>{i > 0 && ", "}<a href={`#entry-${id}`}>a later entry</a></span>)}</small></div>
            )}
            {onCorrect && <button style={{ minHeight: 44 }} onClick={() => onCorrect(e)}>Correct this entry</button>}
          </li>
        );
      })}
    </ol>
  );
}
