import { useCallback, useEffect, useRef, useState } from "react";
import { api, mergeEntries, POLL_MS, type TimelineEntry, type TimelinePage } from "./api";

/**
 * Loads the whole timeline once (following cursors), then polls `since=<maxSeq>` every POLL_MS so a backdated
 * entry from anyone is never missed (REQ-14, T-26). `refresh()` polls immediately (used after the user's own write).
 */
export function useTimeline(publicId: string, enabled: boolean) {
  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const since = useRef(0);
  const busy = useRef(false);

  const poll = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      let cursor: string | null = null;
      let first = true;
      let acc: TimelineEntry[] = [];
      let max = since.current;
      do {
        const q: string = `since=${since.current}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const page: TimelinePage = await api<TimelinePage>(`/incidents/${publicId}/timeline?${q}`);
        if (first) { max = Math.max(max, page.maxSeq); first = false; } // the first page's maxSeq is the safe next cursor
        acc = acc.concat(page.items);
        cursor = page.nextCursor;
      } while (cursor);
      since.current = max;
      if (acc.length) setEntries((cur) => mergeEntries(cur, acc));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [publicId]);

  useEffect(() => {
    if (!enabled) return;
    since.current = 0;
    setEntries([]);
    setLoading(true);
    void poll();
    const t = setInterval(() => { if (!document.hidden) void poll(); }, POLL_MS); // no polling in a background tab
    return () => clearInterval(t);
  }, [enabled, poll]);

  return { entries, loading, error, refresh: poll };
}
