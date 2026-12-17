import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../access-control/AuthContext";
import { AdminCatalogPage } from "./AdminCatalogPage";
import { DeclarePage } from "./DeclarePage";
import { formatLocal, Time } from "./format";
import { IncidentPage } from "./IncidentPage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const ME = { id: "u-ic", email: "ivy@org.com", displayName: "Ivy", role: "responder" };
const incident = (o: object = {}) => ({
  publicId: "INC-7", title: "Checkout failing", description: "5xx", severity: { key: "SEV2", description: "High" }, status: "investigating",
  resolutionSummary: null, commander: { id: "u-ic", displayName: "Ivy" }, declaredBy: { id: "u-o", displayName: "Omar" },
  declaredAt: "2026-12-17T09:00:00.000Z", resolvedAt: null, archivedAt: null, version: 3, updatedAt: "2026-12-17T09:05:00.000Z",
  services: [{ id: 1, name: "Payments", active: true }], lastChange: { type: "status", at: "2026-12-17T09:05:00.000Z", actor: { id: "u-a", displayName: "Ada" } }, ...o,
});
const wrap = (ui: ReactElement, path: string, route = path) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><Routes><Route path={route} element={ui} /><Route path="*" element={<p>elsewhere</p>} /></Routes></AuthProvider>
    </MemoryRouter>
  </QueryClientProvider>
);
type Handler = (url: string, init?: RequestInit) => Response | undefined;
function stub(me: object, ...handlers: Handler[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === "/api/me") return json(me);
    for (const h of handlers) { const r = h(url, init); if (r) return r; }
    if (url.includes("/changes")) return json({ items: [] });
    return json({ items: [] });
  }));
  return calls;
}
const SEVS = { items: ["SEV1", "SEV2", "SEV3", "SEV4"].map((key) => ({ key, description: `${key} text` })) };

describe("time display (TC-33 UI, T-26)", () => {
  it("shows local time with the UTC instant on hover", () => {
    render(<Time iso="2026-12-17T09:00:00.000Z" />);
    const t = document.querySelector("time")!;
    expect(t.getAttribute("datetime")).toBe("2026-12-17T09:00:00.000Z");
    expect(t.getAttribute("title")).toBe("2026-12-17T09:00:00Z (UTC)");
  });
  it("formats in the client's zone (IST differs from UTC)", () => {
    expect(formatLocal("2026-12-17T09:00:00.000Z", "Asia/Kolkata")).toContain("2:30");
    expect(formatLocal("2026-12-17T09:00:00.000Z", "UTC")).toContain("9:00");
  });
});

describe("AdminCatalogPage (TC-7, TC-9, TC-10 UI)", () => {
  it("lists services with text status, shows duplicate-name error, empty state", async () => {
    stub({ ...ME, role: "admin" }, (u, i) => {
      if (u === "/api/severities") return json(SEVS);
      if (u === "/api/services" && i?.method === "POST") return json({ code: "duplicate_name", message: "dup", fields: { name: "Already exists." } }, 409);
      if (u === "/api/services") return json({ items: [{ id: 1, name: "Payments", active: true }, { id: 2, name: "Legacy API", active: false }] });
    });
    render(wrap(<AdminCatalogPage />, "/admin/catalog"));
    expect(await screen.findByText("Legacy API")).toBeTruthy();
    expect(screen.getByText("⊘ inactive")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Deactivate Payments" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("New service name"), { target: { value: "payments" } });
    fireEvent.click(screen.getByRole("button", { name: "Add service" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already exists");
  });
  it("saves a severity description with PUT and never sends a key change", async () => {
    const calls = stub({ ...ME, role: "admin" }, (u) => (u === "/api/severities" ? json(SEVS) : u === "/api/services" ? json({ items: [] }) : undefined));
    render(wrap(<AdminCatalogPage />, "/admin/catalog"));
    const input = await screen.findByLabelText("SEV1 description");
    fireEvent.change(input, { target: { value: "Total outage" } });
    fireEvent.click(within(input.closest("li")!).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.init?.method === "PUT")!;
    expect(put.url).toBe("/api/severities/SEV1");
    expect(JSON.parse(String(put.init!.body))).toEqual({ description: "Total outage" });
    expect(await screen.findByText("No services yet. Add the first one above; incidents need at least one service.")).toBeTruthy();
  });
});

describe("DeclarePage (TC-1..3, TC-35/36 UI)", () => {
  const routes: Handler = (u) =>
    u === "/api/severities" ? json(SEVS)
    : u === "/api/services?active=true" ? json({ items: [{ id: 1, name: "Payments", active: true }] })
    : u.startsWith("/api/users/lookup") ? json({ items: [{ id: "u-ic", displayName: "Ivy", email: "ivy@org.com" }, { id: "u-me", displayName: "Me", email: "me@org.com" }] })
    : undefined;

  it("has no default severity or IC, labels every field, and shows inline errors without calling the API", async () => {
    const calls = stub({ ...ME, id: "u-me" }, routes);
    render(wrap(<DeclarePage />, "/incidents/new"));
    const title = await screen.findByLabelText(/Title/);
    expect((screen.getByLabelText(/SEV1/) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Declare incident" }));
    const alerts = (await screen.findAllByRole("alert")).map((a) => a.textContent);
    expect(alerts.join("|")).toMatch(/title/i);
    expect(alerts.join("|")).toMatch(/severity/i);
    expect(alerts.join("|")).toMatch(/service/i);
    expect(alerts.join("|")).toMatch(/Commander/);
    expect(title.getAttribute("aria-invalid")).toBe("true");
    expect(calls.some((c) => c.init?.method === "POST")).toBe(false);
  });

  it("submits the chosen IC, never lists the caller, and navigates to the new incident", async () => {
    const calls = stub({ ...ME, id: "u-me" }, routes, (u, i) => (u === "/api/incidents" && i?.method === "POST" ? json(incident({ publicId: "INC-9" }), 201) : undefined));
    render(wrap(<DeclarePage />, "/incidents/new"));
    fireEvent.change(await screen.findByLabelText(/Title/), { target: { value: "DB down" } });
    fireEvent.click(await screen.findByLabelText(/SEV2/));
    fireEvent.click(await screen.findByLabelText("Payments"));
    fireEvent.change(screen.getByLabelText(/Incident Commander/), { target: { value: "i" } });
    expect(await screen.findByRole("button", { name: /Ivy/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Me \(/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ivy/ }));
    fireEvent.click(screen.getByRole("button", { name: "Declare incident" }));
    await screen.findByText("elsewhere");
    const post = calls.find((c) => c.init?.method === "POST")!;
    expect(JSON.parse(String(post.init!.body))).toMatchObject({ title: "DB down", severity: "SEV2", serviceIds: [1], commanderId: "u-ic" });
  });

  it("tells Stakeholders they cannot declare", async () => {
    stub({ ...ME, role: "stakeholder" }, routes);
    render(wrap(<DeclarePage />, "/incidents/new"));
    expect(await screen.findByText(/cannot declare incidents/)).toBeTruthy();
  });
});

describe("IncidentPage (TC-14, 16, 18, 22, 36 UI)", () => {
  const base = (inc: object, me: object = ME, extra?: Handler) =>
    stub(me, extra ?? (() => undefined), (u) => (u === "/api/incidents/INC-7" ? json(inc) : u === "/api/services?active=true" ? json({ items: [] }) : undefined));
  const open = () => render(wrap(<IncidentPage />, "/incidents/INC-7", "/incidents/:publicId"));

  it("shows severity and status as text + icon, and times with UTC hover", async () => {
    base(incident());
    open();
    expect(await screen.findByText("SEV2")).toBeTruthy();
    expect(screen.getByText("Investigating")).toBeTruthy();
    expect(document.querySelector("time")!.getAttribute("title")).toMatch(/\(UTC\)$/);
  });

  it("disables controls for a non-IC Responder and names the IC (REQ-7)", async () => {
    base(incident(), { ...ME, id: "u-other" });
    open();
    expect(await screen.findByText(/Only the IC \(Ivy\) or an Admin can change this\./)).toBeTruthy();
    expect((screen.getByLabelText("Status") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText("Severity") as HTMLSelectElement).disabled).toBe(true);
  });

  it("lets the IC change status immediately with an optional reason", async () => {
    const calls = base(incident(), ME, (u, i) => (u.endsWith("/status") && i?.method === "POST" ? json(incident({ status: "mitigating", version: 4 })) : undefined));
    open();
    fireEvent.change(await screen.findByLabelText("Status"), { target: { value: "mitigating" } });
    fireEvent.change(screen.getByLabelText("Reason (optional)"), { target: { value: "failover started" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply status" }));
    expect(await screen.findByText("Status updated.")).toBeTruthy();
    const post = calls.find((c) => c.url.endsWith("/status"))!;
    expect(JSON.parse(String(post.init!.body))).toEqual({ version: 3, status: "mitigating", reason: "failover started" });
  });

  it("resolve opens a dialog that requires a summary, traps Escape, and sends it", async () => {
    const calls = base(incident(), ME, (u, i) => (u.endsWith("/status") && i?.method === "POST" ? json(incident({ status: "resolved", version: 4 })) : undefined));
    open();
    fireEvent.change(await screen.findByLabelText("Status"), { target: { value: "resolved" } });
    fireEvent.click(screen.getByRole("button", { name: "Resolve…" }));
    const dialog = await screen.findByRole("dialog");
    expect(document.activeElement).toBe(within(dialog).getByLabelText(/Resolution summary/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Resolve" }));
    expect(within(dialog).getByText(/Enter a resolution summary/)).toBeTruthy();
    expect(calls.some((c) => c.url.endsWith("/status"))).toBe(false);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Resolve…" }));
    fireEvent.change(await screen.findByLabelText(/Resolution summary/), { target: { value: "rolled back" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Resolve" }));
    expect(await screen.findByText("Incident resolved.")).toBeTruthy();
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith("/status"))!.init!.body))).toMatchObject({ status: "resolved", resolutionSummary: "rolled back" });
  });

  it("reopen is offered on a Resolved incident and Resolved is not a target", async () => {
    base(incident({ status: "resolved", resolutionSummary: "done", resolvedAt: "2026-12-17T10:00:00.000Z" }));
    open();
    const select = (await screen.findByLabelText("Status")) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["Reopen as…", "Investigating", "Identified", "Mitigating", "Monitoring"]);
    expect(screen.getByText("done")).toBeTruthy();
  });

  it("a stale write shows who changed it and reloads the current values (409)", async () => {
    let n = 0;
    base(incident(), ME, (u, i) => {
      if (u === "/api/incidents/INC-7" && i?.method === "GET") { n++; return json(n === 1 ? incident() : incident({ title: "Changed by Ada", version: 4 })); }
      if (u.endsWith("/severity") && i?.method === "POST") return json({ code: "stale_version", message: "stale", current: null }, 409);
    });
    open();
    fireEvent.change(await screen.findByLabelText("Severity"), { target: { value: "SEV1" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply severity" }));
    const alert = await screen.findByText(/was changed by Ada/);
    expect(alert).toBeTruthy();
    expect(await screen.findByText(/Changed by Ada/)).toBeTruthy();
  });

  it("Stakeholders see no change history and no controls to use", async () => {
    const calls = base(incident(), { ...ME, id: "u-s", role: "stakeholder" });
    open();
    await screen.findByText("SEV2");
    expect(screen.queryByText("Change history")).toBeNull();
    expect(calls.some((c) => c.url.includes("/changes"))).toBe(false);
    expect((screen.getByLabelText("Status") as HTMLSelectElement).disabled).toBe(true);
  });

  it("shows a not-found message", async () => {
    stub(ME, (u) => (u === "/api/incidents/INC-7" ? json({ code: "not_found", message: "nf" }, 404) : undefined));
    open();
    expect(await screen.findByText("Incident not found.")).toBeTruthy();
  });
});
