import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardPage, diffRows } from "./DashboardPage";
import { ADMIN, ME, STAKE, etagged, json, mount, row, stubFetch } from "./testUtils";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const dash = (o: object = {}) => ({
  active: [row({ publicId: "INC-1", title: "Sev one", severity: "SEV1" }), row({ publicId: "INC-2", title: "Sev two older" }), row({ publicId: "INC-3", title: "Sev two newer" })],
  resolvedRecent: [row({ publicId: "INC-9", title: "Done thing", status: "resolved", resolvedAt: "2026-12-16T10:00:00.000Z" })],
  counts: { SEV1: 1, SEV2: 2, SEV3: 0, SEV4: 0 }, generatedAt: "2026-12-17T09:10:00.000Z", ...o,
});
const open = () => mount(<DashboardPage />, "/", "/");

describe("DashboardPage", () => {
  it("TC-3 shows ID, title, severity, status, services, IC and age for each active row, in the API's order", async () => {
    stubFetch(ME, (u) => u === "/api/dashboard" ? json(dash()) : undefined);
    open();
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("link").textContent)).toEqual(["INC-1: Sev one", "INC-2: Sev two older", "INC-3: Sev two newer"]);
    const first = rows[0]!.textContent!;
    for (const part of ["SEV2", "Investigating", "Payments", "Ivy"]) expect(rows[1]!.textContent).toContain(part);
    expect(first).toContain("SEV1");
    expect(rows[0]!.querySelector("time")!.getAttribute("datetime")).toBe("2026-12-17T09:05:00.000Z"); // age is since last update
    expect(within(rows[0]!).getByRole("link").getAttribute("href")).toBe("/incidents/INC-1");
    expect(screen.getByText("Recently resolved (last 7 days)")).toBeTruthy();
    expect(screen.getByRole("link", { name: /View all resolved/ }).getAttribute("href")).toBe("/incidents?status=resolved");
  });

  it("shows the severity counts as text, not colour alone", async () => {
    stubFetch(ME, (u) => u === "/api/dashboard" ? json(dash()) : undefined);
    open();
    const counts = await screen.findByRole("list", { name: "Active incidents by severity" });
    expect(counts.textContent).toContain("SEV1");
    expect(within(counts).getAllByRole("listitem")[0]!.textContent).toMatch(/SEV1.*1 active/);
  });

  it("TC-40 empty state offers 'Declare incident' to a Responder and Admin, never a Stakeholder", async () => {
    for (const [who, expected] of [[ME, true], [ADMIN, true], [STAKE, false]] as const) {
      stubFetch(who, (u) => u === "/api/dashboard" ? json(dash({ active: [], resolvedRecent: [], counts: { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0 } })) : undefined);
      open();
      expect(await screen.findByText("No active incidents.")).toBeTruthy();
      expect(!!screen.queryByRole("link", { name: "Declare incident" })).toBe(expected);
      cleanup();
    }
  });

  it("TC-40 an API failure shows a plain message with Retry, and Retry recovers", async () => {
    let fail = true;
    stubFetch(ME, (u) => u === "/api/dashboard" ? (fail ? json({ code: "boom", message: "stack trace" }, 500) : json(dash())) : undefined);
    open();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't load the dashboard.");
    expect(alert.textContent).not.toContain("stack trace");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("table")).toBeTruthy();
  });

  it("TC-21/22 a change by someone else appears within 15 s, and unchanged polls (304) re-render nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let body = dash();
    let tag = 'W/"a"';
    const calls = stubFetch(ME, (u, init) => u === "/api/dashboard" ? etagged(() => body, () => tag)(init) : undefined);
    open();
    await screen.findByRole("table");
    const renders = document.querySelector("tbody")!;
    await act(async () => { await vi.advanceTimersByTimeAsync(12_500); });
    expect(calls.urls.filter((u) => u === "/api/dashboard").length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector("tbody")).toBe(renders); // same DOM node: nothing re-rendered on 304
    body = dash({ active: [row({ publicId: "INC-1", title: "Sev one", severity: "SEV1", status: "mitigating", updatedAt: "2026-12-17T09:09:00.000Z" }), ...dash().active.slice(1)] });
    tag = 'W/"b"';
    await act(async () => { await vi.advanceTimersByTimeAsync(12_500); });
    await waitFor(() => expect(screen.getAllByText("Mitigating").length).toBeGreaterThan(0));
    expect(screen.getByText("Updated")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(screen.getByTestId("live-region").textContent).toBe("INC-1 status is now Mitigating");
  });

  it("TC-27/S6 a failed poll keeps the data and shows 'Offline — last updated', then clears on recovery", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let offline = false;
    stubFetch(ME, (u) => { if (u !== "/api/dashboard") return undefined; if (offline) throw new TypeError("Failed to fetch"); return json(dash()); });
    open();
    await screen.findByRole("table");
    expect(screen.getByText(/^Last updated/)).toBeTruthy();
    offline = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(12_500); });
    expect(await screen.findByText(/Offline — last updated/)).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy(); // data stays on screen
    offline = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(25_000); });
    await waitFor(() => expect(screen.queryByText(/Offline/)).toBeNull());
  });

  it("TC-26 does not reorder under focus; offers 'Apply new order'", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let body = dash();
    let tag = 'W/"a"';
    stubFetch(ME, (u, init) => u === "/api/dashboard" ? etagged(() => body, () => tag)(init) : undefined);
    open();
    const links = async () => (await screen.findAllByRole("link")).filter((l) => /^INC-\d/.test(l.textContent ?? "")).map((l) => l.textContent!.split(":")[0]);
    expect((await links()).slice(0, 3)).toEqual(["INC-1", "INC-2", "INC-3"]);
    const first = screen.getByRole("link", { name: /INC-2/ });
    act(() => { first.focus(); fireEvent.focus(first); });
    // INC-3 becomes SEV1 and so should sort first
    body = dash({ active: [row({ publicId: "INC-3", title: "Sev two newer", severity: "SEV1", updatedAt: "2026-12-17T09:11:00.000Z" }), body.active[0]!, body.active[1]!] });
    tag = 'W/"b"';
    await act(async () => { await vi.advanceTimersByTimeAsync(12_500); });
    expect((await links()).slice(0, 3)).toEqual(["INC-1", "INC-2", "INC-3"]); // unchanged under focus
    const apply = await screen.findByRole("button", { name: "Apply new order" });
    fireEvent.click(apply);
    await waitFor(async () => expect((await links()).slice(0, 3)).toEqual(["INC-3", "INC-1", "INC-2"]));
  });
});

describe("diffRows", () => {
  it("finds changed and status-changed rows", () => {
    const a = [row({ publicId: "INC-1" }), row({ publicId: "INC-2" })];
    const b = [row({ publicId: "INC-1" }), row({ publicId: "INC-2", status: "mitigating", updatedAt: "2026-12-17T10:00:00.000Z" }), row({ publicId: "INC-3" })];
    const d = diffRows(a as never, b as never);
    expect(d.changed.map((r) => r.publicId)).toEqual(["INC-2", "INC-3"]);
    expect(d.statusChanged.map((r) => r.publicId)).toEqual(["INC-2"]);
  });
});
