import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, type UserRow } from "./api";

interface Page { items: UserRow[]; total: number }
const ROLES = [
  ["admin", "Admin: manages users and everything below"],
  ["responder", "Responder: can declare and work incidents"],
  ["stakeholder", "Stakeholder: read-only, sees status updates"],
] as const;
const STATUS_ICON = { invited: "✉", active: "✔", deactivated: "⊘" } as const;
const ROLE_LABEL = { admin: "★ Admin", responder: "● Responder", stakeholder: "○ Stakeholder" } as const;

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function AdminUsersPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [inviteErr, setInviteErr] = useState<ApiError | null>(null);
  const [pending, setPending] = useState<{ user: UserRow; action: "deactivate" | "role"; role?: UserRow["role"] } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  const dq = useDebounced(q); // one request per pause in typing, not per keystroke
  const params = new URLSearchParams({ ...(dq && { q: dq }), ...(role && { role }), ...(status && { status }), pageSize: "50" });
  const users = useQuery({ queryKey: ["users", dq, role, status], queryFn: () => api<Page>(`/users?${params}`) });

  const invite = useMutation({
    mutationFn: (b: { email: string; role: string }) => api<UserRow>("/users", { method: "POST", body: b }),
    onSuccess: (u) => {
      setInviteErr(null);
      setMessage(u.inviteEmailStatus === "failed" ? `Invited ${u.email}, but the invite email could not be sent.` : `Invited ${u.email}. An invite email was sent.`);
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => setInviteErr(e as ApiError),
  });
  const patch = useMutation({
    mutationFn: ({ u, body }: { u: UserRow; body: object }) => api<UserRow>(`/users/${u.id}`, { method: "PATCH", body: { version: u.version, ...body } }),
    onSuccess: (u) => { setMessage(`Updated ${u.displayName}.`); void qc.invalidateQueries({ queryKey: ["users"] }); },
    onError: (e) => {
      const err = e as ApiError;
      setMessage(err.code === "stale_version" ? "That user was changed by someone else. The list has been reloaded; try again." : err.message);
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
    onSettled: () => { setPending(null); triggerRef.current?.focus(); },
  });

  const onInvite = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    invite.mutate({ email: String(f.get("email")), role: String(f.get("role")) });
  };
  const ask = (el: HTMLElement, user: UserRow, action: "deactivate" | "role", newRole?: UserRow["role"]) => {
    triggerRef.current = el; setPending({ user, action, role: newRole });
  };

  return (
    <main style={{ maxWidth: 960, margin: "1rem auto", padding: "0 1rem" }}>
      <h1>Users</h1>
      <div role="status" aria-live="polite">{message}</div>

      <form onSubmit={onInvite} aria-label="Invite a user" style={{ display: "grid", gap: "0.5rem", margin: "1rem 0" }}>
        <h2>Invite a user</h2>
        <label>Email <input name="email" type="email" required style={{ minHeight: 44 }} aria-invalid={!!inviteErr?.fields?.email} /></label>
        {inviteErr?.fields?.email && <span role="alert">{inviteErr.fields.email}</span>}
        <fieldset>
          <legend>Role</legend>
          {ROLES.map(([v, d], i) => (
            <label key={v} style={{ display: "block", minHeight: 44 }}>
              <input type="radio" name="role" value={v} defaultChecked={i === 1} /> {d}
            </label>
          ))}
        </fieldset>
        {inviteErr && !inviteErr.fields && <span role="alert">{inviteErr.message}</span>}
        <button type="submit" disabled={invite.isPending} style={{ minHeight: 44 }}>{invite.isPending ? "Inviting…" : "Send invite"}</button>
      </form>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <label>Search <input type="search" value={q} onChange={(e) => setQ(e.target.value)} style={{ minHeight: 44 }} /></label>
        <label>Role <select value={role} onChange={(e) => setRole(e.target.value)} style={{ minHeight: 44 }}><option value="">All</option>{ROLES.map(([v]) => <option key={v} value={v}>{v}</option>)}</select></label>
        <label>Status <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ minHeight: 44 }}><option value="">All</option><option value="invited">invited</option><option value="active">active</option><option value="deactivated">deactivated</option></select></label>
      </div>

      {users.isLoading && <p>Loading users…</p>}
      {users.isError && <p role="alert">Could not load users. <button type="button" onClick={() => void users.refetch()}>Retry</button></p>}
      {users.data && users.data.items.length === 0 && <p>No users match.</p>}
      {users.data && users.data.items.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table>
            <caption>{users.data.total} user(s)</caption>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr></thead>
            <tbody>
              {users.data.items.map((u) => (
                <tr key={u.id}>
                  <td>{u.displayName}</td>
                  <td>{u.email}</td>
                  <td>
                    <label><span className="sr-only">Role for {u.displayName}: </span>
                      <select value={u.role} aria-label={`Role for ${u.displayName}`} onChange={(e) => ask(e.currentTarget, u, "role", e.target.value as UserRow["role"])} style={{ minHeight: 44 }}>
                        {ROLES.map(([v]) => <option key={v} value={v}>{ROLE_LABEL[v]}</option>)}
                      </select>
                    </label>
                  </td>
                  <td>{STATUS_ICON[u.status]} {u.status}{u.status === "invited" && u.inviteEmailStatus === "failed" ? " (email not sent)" : ""}</td>
                  <td>{u.lastLoginAt ? <time dateTime={u.lastLoginAt} title={`${u.lastLoginAt} (UTC)`}>{new Date(u.lastLoginAt).toLocaleString()}</time> : "Never"}</td>
                  <td>
                    {u.status === "deactivated"
                      ? <button type="button" style={{ minHeight: 44 }} onClick={() => patch.mutate({ u, body: { status: "active" } })}>Reactivate {u.displayName}</button>
                      : <button type="button" style={{ minHeight: 44 }} onClick={(e) => ask(e.currentTarget, u, "deactivate")}>Deactivate {u.displayName}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pending && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" style={{ border: "2px solid currentColor", padding: "1rem", margin: "1rem 0", background: "Canvas" }}>
          <h2 id="confirm-title">{pending.action === "deactivate" ? `Deactivate ${pending.user.displayName}?` : `Change ${pending.user.displayName} to ${pending.role}?`}</h2>
          <p>{pending.action === "deactivate" ? "They are signed out immediately and cannot sign in until reactivated. Their history is kept." : "The change applies on their next request."}</p>
          <button type="button" autoFocus style={{ minHeight: 44 }}
            onClick={() => patch.mutate({ u: pending.user, body: pending.action === "deactivate" ? { status: "deactivated" } : { role: pending.role } })}>
            {pending.action === "deactivate" ? `Deactivate ${pending.user.displayName}` : "Change role"}
          </button>{" "}
          <button type="button" style={{ minHeight: 44 }} onClick={() => { setPending(null); void qc.invalidateQueries({ queryKey: ["users"] }); triggerRef.current?.focus(); }}>Cancel</button>
        </div>
      )}
    </main>
  );
}
