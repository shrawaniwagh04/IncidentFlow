export interface Me { id: string; email: string; displayName: string; role: "admin" | "responder" | "stakeholder" }
export interface UserRow {
  id: string; email: string; displayName: string; role: Me["role"]; status: "invited" | "active" | "deactivated";
  lastLoginAt: string | null; version: number; inviteEmailStatus: "sent" | "failed" | null;
}
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) { super(message); }
}

function csrfToken(): string {
  return document.cookie.split("; ").find((c) => c.startsWith("if_csrf="))?.slice("if_csrf=".length) ?? "";
}

/** JSON fetch against /api with the CSRF header on unsafe methods; throws ApiError with the server's code and message. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? "GET";
  const res = await fetch(`/api${path}`, {
    method, credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "x-csrf-token": decodeURIComponent(csrfToken()) } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? "error", data.message ?? "Something went wrong.", data.fields);
  return data as T;
}
