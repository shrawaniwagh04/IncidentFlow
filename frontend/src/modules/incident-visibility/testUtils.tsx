import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import { AuthProvider } from "../access-control/AuthContext";

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

export const ME = { id: "u-ic", email: "ivy@org.com", displayName: "Ivy", role: "responder" };
export const ADMIN = { ...ME, id: "u-ad", displayName: "Ada", role: "admin" };
export const STAKE = { ...ME, id: "u-s", displayName: "Sam", role: "stakeholder" };

export const row = (o: object = {}) => ({
  publicId: "INC-7", title: "Checkout failing", severity: "SEV2", severityLabel: "High", status: "investigating",
  services: [{ id: 1, name: "Payments" }], commander: { id: "u-ic", name: "Ivy" },
  declaredAt: "2026-12-17T09:00:00.000Z", updatedAt: "2026-12-17T09:05:00.000Z", resolvedAt: null, archived: false, ...o,
});

export type Route = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
export interface Calls { urls: string[]; init: (RequestInit | undefined)[] }

/** Stubs fetch. `/api/me` is answered here; routes are tried in order; an ETag-aware reply helper is `etagged`. */
export function stubFetch(me: object, ...routes: Route[]): Calls {
  const calls: Calls = { urls: [], init: [] };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.urls.push(url); calls.init.push(init);
    if (url === "/api/me") return json(me);
    for (const r of routes) { const out = await r(url, init); if (out) return out; }
    return json({ code: "not_found", message: "Not found" }, 404);
  }));
  return calls;
}

/** Replies 304 when the request's If-None-Match equals the ETag of the current body, else 200 with the ETag. */
export function etagged(body: () => unknown, tag: () => string) {
  return (init?: RequestInit) => {
    const sent = (init?.headers as Record<string, string> | undefined)?.["If-None-Match"];
    return sent && sent === tag() ? new Response(null, { status: 304 }) : json(body(), 200, { ETag: tag() });
  };
}

export function mount(ui: ReactElement, path: string, route = path) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider><Routes><Route path={route} element={ui} /><Route path="*" element={<p>elsewhere</p>} /></Routes></AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
