import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, conditionalGet } from "./api";
import { RefreshController } from "./refresh";

export interface Live<T> {
  data: T | null;
  /** Set only when there is nothing to show yet (first load failed). */
  error: unknown;
  loading: boolean;
  /** The last poll failed while older data is still shown (REQ-10 "connection lost"). */
  stale: boolean;
  lastUpdated: Date | null;
  refresh: () => Promise<void>;
}

interface Options<T> {
  /** Cheap change token polled first; the main path is fetched only when it changes (design: `/version`). */
  gatePath?: string;
  enabled?: boolean;
  /** Called with each new payload after the first, before state is set. For announcements. */
  onChange?: (next: T, prev: T) => void;
}

/**
 * Loads `path`, then keeps it fresh with a RefreshController. 304 answers change nothing (no re-render).
 * When `path` changes the old data stays on screen (marked loading) until the new data arrives, so a filter change does not blank the view.
 */
export function useLiveResource<T>(path: string | null, o: Options<T> = {}): Live<T> {
  const enabled = (o.enabled ?? true) && path !== null;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(enabled);
  const [stale, setStale] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const ctl = useRef<RefreshController | null>(null);
  const onChange = useRef(o.onChange);
  onChange.current = o.onChange;
  const dataRef = useRef<T | null>(null);

  useEffect(() => {
    if (!enabled || path === null) { setLoading(false); return; }
    let etag: string | null = null;
    let gateEtag: string | null = null;
    let alive = true;
    const abort = new AbortController();
    setLoading(true);
    setError(null);

    const tick = async () => {
      if (o.gatePath) {
        const g = await conditionalGet<unknown>(o.gatePath, gateEtag, abort.signal);
        if (g.kind === "unchanged" && dataRef.current !== null) { if (alive) { setLastUpdated(new Date()); setStale(false); } return; }
        if (g.kind === "ok") gateEtag = g.etag;
      }
      const r = await conditionalGet<T>(path, o.gatePath ? null : etag, abort.signal);
      if (!alive) return;
      if (r.kind === "ok") {
        etag = r.etag;
        const prev = dataRef.current;
        if (prev !== null) onChange.current?.(r.data, prev);
        dataRef.current = r.data;
        setData(r.data);
      }
      setError(null); setStale(false); setLoading(false); setLastUpdated(new Date());
    };
    const c = new RefreshController({
      tick,
      onFailure: (e) => {
        if (!alive) return;
        setLoading(false);
        if (dataRef.current === null || (e instanceof ApiError && e.status < 500)) setError(e); // a refused request is an answer, not a lost connection
        else setStale(true);
      },
    });
    ctl.current = c;
    c.start(true);
    return () => { alive = false; abort.abort(); c.stop(); ctl.current = null; };
    // gatePath and path together identify the resource
  }, [path, o.gatePath, enabled]);

  const refresh = useCallback(async () => {
    setLoading(true);
    await ctl.current?.refreshNow();
    setLoading(false);
  }, []);
  return { data, error, loading, stale, lastUpdated, refresh };
}
