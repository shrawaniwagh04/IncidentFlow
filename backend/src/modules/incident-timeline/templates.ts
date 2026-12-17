import type { DomainEvent } from "./types.js";

const MAX = 4000;
const LABEL: Record<string, string> = {
  investigating: "Investigating", identified: "Identified", mitigating: "Mitigating", monitoring: "Monitoring", resolved: "Resolved",
};
const s = (v: unknown): string => (typeof v === "string" ? v : "?");
const status = (v: unknown) => LABEL[s(v)] ?? s(v);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * One readable line per event type (REQ-2). The actor is NOT in the text: it is stored as `actor_id` and
 * resolved to a display name when read, so renames and deactivations show correctly later.
 * Unmapped types use the generic template (A-5).
 */
export function renderEvent(ev: DomainEvent): string {
  const p = rec(ev.payload);
  const before = rec(p.before), after = rec(p.after);
  const reason = typeof p.reason === "string" && p.reason ? ` (reason: ${p.reason})` : "";
  let text: string;
  switch (ev.type) {
    case "incident.declared":
      text = `Incident declared: "${s(after.title)}" (${s(after.severity)}, ${status(after.status)})`;
      break;
    case "incident.severity_changed":
      text = `Severity changed from ${s(before.severity)} to ${s(after.severity)}${reason}`;
      break;
    case "incident.status_changed":
      text = `Status changed from ${status(before.status)} to ${status(after.status)}${reason}`;
      break;
    case "incident.resolved":
      text = `Incident resolved: ${s(after.resolutionSummary)}${reason}`;
      break;
    case "incident.reopened":
      text = `Incident reopened as ${status(after.status)}${reason}`;
      break;
    case "incident.edited":
      text = `Incident details edited (${Object.keys(after).join(", ") || "no fields"})`;
      break;
    case "incident.archived":
      text = "Incident archived";
      break;
    case "incident.unarchived":
      text = "Incident unarchived";
      break;
    default:
      text = genericText(ev.type);
  }
  return text.slice(0, MAX);
}

export const genericText = (type: string) => `Event ${type}`.slice(0, MAX);
