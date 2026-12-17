import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminUsersPage } from "./AdminUsersPage";
import { LoginPage } from "./LoginPage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const user = (o: object) => ({ id: "u1", email: "sam@org.com", displayName: "Sam", role: "responder", status: "active", lastLoginAt: null, version: 1, inviteEmailStatus: null, ...o });
const wrap = (ui: ReactElement, path = "/") => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
  </QueryClientProvider>
);

describe("LoginPage (TC-1, TC-3, TC-33 UI)", () => {
  it("shows a single sign-in button and no password field", () => {
    render(wrap(<LoginPage />));
    expect(screen.getByRole("link", { name: "Sign in with Google" })).toBeTruthy();
    expect(document.querySelector("input[type=password]")).toBeNull();
  });
  it("shows the generic denial", () => {
    render(wrap(<LoginPage />, "/login?error=denied"));
    expect(screen.getByRole("alert").textContent).toContain("You don't have access; ask an Admin.");
  });
  it("shows an IdP outage message with a retry action", () => {
    render(wrap(<LoginPage />, "/login?error=idp_unavailable"));
    expect(screen.getByRole("alert").textContent).toContain("unavailable");
    expect(screen.getByRole("link", { name: "Try again with Google" })).toBeTruthy();
  });
  it("passes returnTo through to the login endpoint", () => {
    render(wrap(<LoginPage />, "/login?returnTo=%2Fincidents%2F4"));
    expect(screen.getByRole("link").getAttribute("href")).toBe("/api/auth/login?returnTo=%2Fincidents%2F4");
  });
});

describe("AdminUsersPage (TC-34)", () => {
  it("lists users with status as text + icon, and deactivation confirms by name", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (init?.method === "PATCH") return json(user({ status: "deactivated", version: 2 }));
      return json({ items: [user({})], total: 1 });
    }));
    render(wrap(<AdminUsersPage />));
    expect(await screen.findByText("sam@org.com")).toBeTruthy();
    expect(screen.getByText(/✔ active/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deactivate Sam" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("Deactivate Sam?");
    expect(calls.some((c) => c.init?.method === "PATCH")).toBe(false); // nothing sent before confirming
    fireEvent.click(screen.getAllByRole("button", { name: "Deactivate Sam" }).at(-1)!);
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PATCH")).toBe(true));
    const patch = calls.find((c) => c.init?.method === "PATCH")!;
    expect(JSON.parse(String(patch.init!.body))).toEqual({ version: 1, status: "deactivated" });
  });

  it("explains the last-admin rule from the server", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "PATCH"
        ? json({ code: "last_admin", message: "At least one active Admin must remain. Make another user an Admin first." }, 422)
        : json({ items: [user({ role: "admin", displayName: "Ada" })], total: 1 })));
    render(wrap(<AdminUsersPage />));
    await screen.findByText("sam@org.com");
    fireEvent.change(screen.getByLabelText("Role for Ada"), { target: { value: "responder" } });
    fireEvent.click(screen.getByRole("button", { name: "Change role" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("At least one active Admin must remain"));
  });

  it("shows field errors from a rejected invite and an empty state", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? json({ code: "validation_failed", message: "bad", fields: { email: "Invalid email address" } }, 400) : json({ items: [], total: 0 })));
    render(wrap(<AdminUsersPage />));
    expect(await screen.findByText("No users match.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "x@y.co" } });
    fireEvent.submit(screen.getByRole("form", { name: "Invite a user" }));
    await waitFor(() => expect(screen.getAllByRole("alert").some((a) => a.textContent === "Invalid email address")).toBe(true));
  });
});
