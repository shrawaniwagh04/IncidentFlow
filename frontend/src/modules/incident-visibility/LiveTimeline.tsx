import { useEffect, useRef, useState } from "react";
import { NoteForm } from "../incident-timeline/NoteForm";
import { TimelineList } from "../incident-timeline/TimelineList";
import { useTimeline } from "../incident-timeline/useTimeline";
import { ErrorState, Skeleton } from "./components";

const EDGE_PX = 40;

/**
 * Internal timeline for Admin/Responder (REQ-7, REQ-10). The data and list come from incident-timeline; this adds the
 * no-surprise rules: entries that arrive while the reader has scrolled away from the live edge wait behind a
 * "N new entries" button instead of moving the page, and the note form is outside the refreshed list so a draft survives.
 */
export function LiveTimeline({ publicId, canAddNote, onEntries }: { publicId: string; canAddNote: boolean; onEntries?: (added: number) => void }) {
  const { entries, loading, error, refresh } = useTimeline(publicId, true);
  const scroller = useRef<HTMLDivElement>(null);
  const atEdge = useRef(true);
  const [seen, setSeen] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (loading && seen === null) return;
    const fresh = entries.filter((e) => !seen?.has(e.id));
    if (!fresh.length && seen !== null) return;
    if (seen === null || atEdge.current) {
      setSeen(new Set(entries.map((e) => e.id)));
      if (seen !== null) onEntries?.(fresh.length);
    }
  }, [entries, loading, seen]);

  // Staying pinned to the newest entry is only done when the reader was already there.
  useEffect(() => {
    const el = scroller.current;
    if (el && atEdge.current) el.scrollTop = el.scrollHeight;
  }, [seen]);

  const visible = seen ? entries.filter((e) => seen.has(e.id)) : [];
  const pending = seen ? entries.filter((e) => !seen.has(e.id)) : [];
  const onScroll = () => {
    const el = scroller.current;
    if (el) atEdge.current = el.scrollHeight - el.scrollTop - el.clientHeight < EDGE_PX;
  };

  return (
    <>
      {canAddNote && <NoteForm publicId={publicId} onDone={() => void refresh()} />}
      {error && entries.length === 0 && <ErrorState message="Couldn't load the timeline." onRetry={() => void refresh()} />}
      {error && entries.length > 0 && <p role="status">⚠ Couldn't refresh the timeline; showing what was loaded earlier.</p>}
      {pending.length > 0 && (
        <p><button className="vis-touch" onClick={() => setSeen(new Set(entries.map((e) => e.id)))}>{pending.length} new {pending.length === 1 ? "entry" : "entries"}</button></p>
      )}
      {error && entries.length === 0 ? null : seen === null ? <Skeleton label="Loading the timeline" /> : (
        <div ref={scroller} className="vis-timeline-scroll" onScroll={onScroll} tabIndex={0} role="region" aria-label="Timeline entries">
          <TimelineList entries={visible} />
        </div>
      )}
    </>
  );
}
