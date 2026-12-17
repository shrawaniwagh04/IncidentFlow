/** Pure, deterministic Markdown export (REQ-9). All user text goes through `esc`. */

const CONTROL = /[\\`*_[\]()#<>|~]/g;

/** Strips HTML tags, flattens to one logical line (continuations indented), backslash-escapes Markdown control chars. */
export function esc(text: string): string {
  const noHtml = text.replace(/<[^>]*>/g, "");
  return noHtml.replace(CONTROL, "\\$&").replace(/\r\n?|\n/g, "\n  ");
}

const utc = (d: Date) => d.toISOString().replace(/\.\d+Z$/, "Z");

export interface ExportHeader {
  publicId: string; title: string; severity: string; status: string; services: string[]; declaredAt: Date; resolvedAt: Date | null;
}
export interface ExportEntry {
  seq: number; kind: "system" | "note" | "correction"; occurredAt: Date; recordedAt: Date; actor: string; body: string;
  correctsSeq: number | null; correctedBySeqs: number[];
}
export interface ExportUpdate { postedAt: Date; actor: string; status: string; message: string }

export function renderMarkdown(h: ExportHeader, entries: ExportEntry[] | null, updates: ExportUpdate[] | null): string {
  const out: string[] = [
    `# ${esc(h.publicId)}: ${esc(h.title)}`, "",
    `- **Severity:** ${esc(h.severity)}`,
    `- **Status:** ${esc(h.status)}`,
    `- **Services:** ${h.services.map(esc).join(", ") || "none"}`,
    `- **Declared:** ${utc(h.declaredAt)}`,
  ];
  if (h.resolvedAt) out.push(`- **Resolved:** ${utc(h.resolvedAt)}`);
  if (updates) {
    out.push("", "## Status updates", "");
    if (!updates.length) out.push("No status updates.");
    for (const u of updates) out.push(`- ${utc(u.postedAt)} — ${esc(u.actor)} — [${esc(u.status)}] ${esc(u.message)}`);
  }
  if (entries) {
    out.push("", "## Timeline", "");
    if (!entries.length) out.push("No entries.");
    for (const e of entries) {
      const label = e.kind === "note" ? "Note: " : e.kind === "correction" ? "Correction: " : "";
      const late = e.recordedAt.getTime() - e.occurredAt.getTime() > 60_000 ? ` (recorded ${utc(e.recordedAt)})` : "";
      out.push(`- ${utc(e.occurredAt)} — ${esc(e.actor)} — ${label}${esc(e.body)}${late} [#${e.seq}]`);
      if (e.correctsSeq !== null) out.push(`  ↳ correction of #${e.correctsSeq}`);
      if (e.correctedBySeqs.length) out.push(`  ↳ corrected by ${e.correctedBySeqs.map((n) => `#${n}`).join(", ")}`);
    }
  }
  return out.join("\n") + "\n";
}
