import { useEffect, useRef, useState } from "react";
import type { Member, UserHit } from "./api";

/** Modal with a focus trap, Escape to cancel; the caller returns focus (WCAG 2.1 AA). Names from → to before the confirm. */
export function HandoffDialog({ from, candidates, busy, error, onSearch, onSubmit, onCancel }: {
  from: Member; candidates: UserHit[]; busy: boolean; error?: string;
  onSearch: (q: string) => void; onSubmit: (toUserId: string, note: string) => void; onCancel: () => void;
}) {
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>("input")?.focus(); }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onCancel();
    if (e.key !== "Tab") return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>("input,select,button:not([disabled])") ?? [])];
    const first = items[0], last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const target = candidates.find((c) => c.id === to);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="ho-h" ref={ref} onKeyDown={onKey}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "grid", placeItems: "center" }}>
      <form onSubmit={(e) => { e.preventDefault(); if (to) onSubmit(to, note); }}
        style={{ background: "#fff", color: "#000", padding: "1rem", width: "min(32rem, 92vw)", borderRadius: 8 }}>
        <h2 id="ho-h">Hand off command</h2>
        <p>From <strong>{from.user.displayName}</strong> → to <strong>{target ? target.displayName : "…choose below"}</strong>. The change takes effect immediately.</p>
        <p><label htmlFor="ho-q">Search people</label><br />
          <input id="ho-q" value={q} maxLength={100} style={{ minHeight: 44, width: "100%" }} onChange={(e) => { setQ(e.target.value); onSearch(e.target.value); }} /></p>
        <p><label htmlFor="ho-to">New Incident Commander</label><br />
          <select id="ho-to" value={to} onChange={(e) => setTo(e.target.value)} style={{ minHeight: 44, width: "100%" }}>
            <option value="">Choose…</option>
            {candidates.filter((c) => c.id !== from.user.id).map((c) => <option key={c.id} value={c.id}>{c.displayName} ({c.email})</option>)}
          </select></p>
        <p><label htmlFor="ho-note">Note (optional)</label><br />
          <input id="ho-note" value={note} maxLength={500} style={{ minHeight: 44, width: "100%" }} onChange={(e) => setNote(e.target.value)} /></p>
        <p role="alert">{error ? `⚠ ${error}` : ""}</p>
        <button type="submit" disabled={busy || !to} style={{ minHeight: 44 }}>{busy ? "Handing off…" : "Hand off command"}</button>{" "}
        <button type="button" onClick={onCancel} style={{ minHeight: 44 }}>Cancel</button>
      </form>
    </div>
  );
}
