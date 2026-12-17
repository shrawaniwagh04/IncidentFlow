import { useAuth } from "./AuthContext";

const ROLE_ICON = { admin: "★", responder: "●", stakeholder: "○" } as const;

export function UserMenu() {
  const { me, signOut } = useAuth();
  if (!me) return null;
  return (
    <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
      <span title={me.email}>{me.displayName} <span aria-label={`Role: ${me.role}`}>({ROLE_ICON[me.role]} {me.role})</span></span>
      <button type="button" onClick={() => void signOut()} style={{ minHeight: 44 }}>Sign out</button>
    </div>
  );
}
