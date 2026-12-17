import { SEVERITY_COLOR, SEVERITY_ICON, STATUS_ICON, STATUS_LABEL, type SeverityKey, type Status } from "./api";

const pill = { display: "inline-flex", gap: "0.3rem", alignItems: "center", padding: "0.1rem 0.5rem", borderRadius: 4, border: "1px solid currentColor", fontWeight: 600 } as const;

export const SeverityBadge = ({ severity }: { severity: SeverityKey }) => (
  <span style={{ ...pill, color: SEVERITY_COLOR[severity] }}><span aria-hidden="true">{SEVERITY_ICON[severity]}</span>{severity}</span>
);
export const StatusBadge = ({ status }: { status: Status }) => (
  <span style={pill}><span aria-hidden="true">{STATUS_ICON[status]}</span>{STATUS_LABEL[status]}</span>
);
