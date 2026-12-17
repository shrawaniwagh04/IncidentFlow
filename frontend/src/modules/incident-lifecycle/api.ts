export { api, ApiError } from "../access-control/api";

export const STATUSES = ["investigating", "identified", "mitigating", "monitoring", "resolved"] as const;
export type Status = (typeof STATUSES)[number];
export const SEVERITY_KEYS = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;
export type SeverityKey = (typeof SEVERITY_KEYS)[number];

export interface Severity { key: SeverityKey; description: string }
export interface Service { id: number; name: string; active: boolean }
export interface Person { id: string; displayName: string }
export interface Incident {
  publicId: string; title: string; description: string; severity: Severity; status: Status;
  resolutionSummary: string | null; commander: Person; declaredBy: Person;
  declaredAt: string; resolvedAt: string | null; archivedAt: string | null; version: number; updatedAt: string;
  services: Service[]; lastChange: { type: string; at: string; actor: Person } | null;
}
export interface Change {
  id: string; type: string; at: string; reason: string | null; before: unknown; after: unknown; actor: Person;
}

export const STATUS_LABEL: Record<Status, string> = {
  investigating: "Investigating", identified: "Identified", mitigating: "Mitigating", monitoring: "Monitoring", resolved: "Resolved",
};
// Never colour alone: every state has an icon and text as well.
export const STATUS_ICON: Record<Status, string> = { investigating: "🔍", identified: "🎯", mitigating: "🛠", monitoring: "👁", resolved: "✔" };
export const SEVERITY_ICON: Record<SeverityKey, string> = { SEV1: "⛔", SEV2: "▲", SEV3: "◆", SEV4: "●" };
export const SEVERITY_COLOR: Record<SeverityKey, string> = { SEV1: "#b00020", SEV2: "#c25400", SEV3: "#8a6d00", SEV4: "#1f5f8b" };
