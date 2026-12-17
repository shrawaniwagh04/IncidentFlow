import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import "./visibility.css";

const BATCH_MS = 500;
type Announce = (message: string) => void;
const Ctx = createContext<Announce>(() => undefined);

/** Hook for any component under a LiveRegionProvider; outside one it does nothing. */
export const useAnnounce = () => useContext(Ctx);

/**
 * The single polite live region for a page (REQ-10, design "Live region"). Messages sent within 500 ms are joined
 * into one announcement. There is no assertive region on purpose.
 */
export function LiveRegionProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState("");
  const queue = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announce = useCallback<Announce>((m) => {
    queue.current.push(m);
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setText([...new Set(queue.current)].join(". "));
      queue.current = [];
    }, BATCH_MS);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const value = useMemo(() => announce, [announce]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div role="status" aria-live="polite" aria-atomic="true" className="vis-sr-only" data-testid="live-region">{text}</div>
    </Ctx.Provider>
  );
}
