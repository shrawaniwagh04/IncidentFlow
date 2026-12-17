import { useEffect, useRef, useState } from "react";

/** Modal with a focus trap, Escape to cancel, and focus returned by the caller (WCAG 2.1 AA). */
export function ResolveDialog({ busy, error, onSubmit, onCancel }: {
  busy: boolean; error?: string; onSubmit: (summary: string) => void; onCancel: () => void;
}) {
  const [summary, setSummary] = useState("");
  const [touched, setTouched] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>("textarea")?.focus(); }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onCancel();
    if (e.key !== "Tab") return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>("textarea,button:not([disabled])") ?? [])];
    const first = items[0], last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const missing = touched && !summary.trim();
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="rd-h" ref={ref} onKeyDown={onKey}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "grid", placeItems: "center" }}>
      <form onSubmit={(e) => { e.preventDefault(); setTouched(true); if (summary.trim()) onSubmit(summary); }}
        style={{ background: "#fff", color: "#000", padding: "1rem", width: "min(32rem, 92vw)", borderRadius: 8 }}>
        <h2 id="rd-h">Resolve incident</h2>
        <label htmlFor="rd-sum">Resolution summary (required)</label>
        <textarea id="rd-sum" rows={4} maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)}
          aria-invalid={missing} aria-describedby="rd-err" style={{ width: "100%" }} />
        <p id="rd-err" role="alert">{missing ? "⚠ Enter a resolution summary." : error ? `⚠ ${error}` : ""}</p>
        <button type="submit" disabled={busy} style={{ minHeight: 44 }}>{busy ? "Resolving…" : "Resolve"}</button>{" "}
        <button type="button" onClick={onCancel} style={{ minHeight: 44 }}>Cancel</button>
      </form>
    </div>
  );
}
