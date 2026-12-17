import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IncidentDetailPage } from "./IncidentDetailPage";
import { ADMIN, ME, STAKE, etagged, json, mount, stubFetch, type Route } from "./testUtils";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const incident = (o: object = {}) => ({
  publicId: "INC-7", title: "Checkout failing", description: "5xx on /pay", severity: { key: "SEV2", description: "High: a major feature is degraded" }, status: "investigating",
  resolutionSummary: null, commander: { id: "u-ic", displayName: "Ivy" }, declaredBy: { id: "u-o", displayName: "Omar" },
  declaredAt: "2026-12-17T09:00:00.000Z", resolvedAt: null, archivedAt: null, version: 3, updatedAt: "2026-12-17T09:05:00.000Z",
  services: [{ id: 1, name: "Payments", active: true }], lastChange: null, ...o,
});
const PEOPLE = { archived: false, commander: { user: { id: "u-ic", displayName: "Ivy" }, active: true }, responders: [{ user: { id: "u-d", displayName: "Dana" }, active: true, label: "Comms", addedAt: "x" }] };
const entry = (n: number, o: object = {}) => ({
  id: `e${n}`, seq: n, kind: "note", eventType: null, actor: { id: "u-ic", displayName: "Ivy" }, occurredAt: `2026-12-17T09:${String(10 + n).padStart(2, "0")}:00.000Z`,
  recordedAt: `2026-12-17T09:${String(10 + n).padStart(2, "0")}:00.000Z`, body: `note number ${n}`, correctsEntryId: null, correctedBy: [], ...o,
});
const UPDATES = { items: [
  { id: "u1", seq: 1, message: "We are looking into it", status: "investigating", postedAt: "2026-12-17T09:10:00.000Z", author: { displayName: "Ivy" } },
  { id: "u2", seq: 2, message: "Fix is rolling out", status: "mitigating", postedAt: "2026-12-17T09:30:00.000Z", author: { displayName: "Ivy" } },
], maxSeq: 2 };
const ACTIONS = { items: [{ publicId: "AI-1", title: "Add alert", status: "open", dueDate: "2026-12-24", owner: { displayName: "Dana" } }] };

interface World { inc: object; version: object; people: object; updates: object; timeline: object[]; actions: object | null; failTimeline: boolean; slowActions: boolean }
const world = (o: Partial<World> = {}): World => ({ inc: incident(), version: { version: 3, updatedAt: "2026-12-17T09:05:00.000Z", archived: false }, people: PEOPLE, updates: UPDATES, timeline: [entry(1), entry(2)], actions: ACTIONS, failTimeline: false, slowActions: false, ...o });
const api = (w: World): Route => (u, init) => {
  const p = u.replace("/api/incidents/INC-7", "");
  if (u === "/api/incidents/INC-7") return etagged(() => w.inc, () => `W/"i${(w.inc as { version: number }).version}"`)(init);
  if (p === "/version") return etagged(() => w.version, () => `W/"v${(w.version as { version: number }).version}"`)(init);
  if (p === "/people") return etagged(() => w.people, () => `W/"p${JSON.stringify(w.people).length}"`)(init);
  if (p === "/updates") return etagged(() => w.updates, () => `W/"u${JSON.stringify(w.updates).length}"`)(init);
  if (p.startsWith("/timeline")) return w.failTimeline ? json({ code: "boom", message: "x" }, 500) : json({ items: w.timeline, nextCursor: null, maxSeq: w.timeline.length });
  if (p === "/action-items") return w.actions ? json(w.actions) : json({ code: "not_found", message: "Not found" }, 404);
  return undefined;
};
const open = (path = "/incidents/INC-7") => mount(<IncidentDetailPage />, path, "/incidents/:publicId");

describe("IncidentDetailPage (REQ-7, 8)", () => {
  it("TC-16 shows every section's content in one view", async () => {
    stubFetch(ME, api(world({ inc: incident({ resolutionSummary: "Rolled back", status: "resolved", resolvedAt: "2026-12-17T10:00:00.000Z" }) })));
    open();
    expect(await screen.findByRole("heading", { name: "INC-7: Checkout failing" })).toBeTruthy();
    expect(await screen.findByText("High: a major feature is degraded")).toBeTruthy();
    expect(screen.getByText("Rolled back")).toBeTruthy();
    expect(screen.getByText("Payments")).toBeTruthy();
    expect(await screen.findByText("Dana")).toBeTruthy();
    expect(screen.getByText("Comms")).toBeTruthy();
    expect(await screen.findByText("note number 2")).toBeTruthy();
    expect(await screen.findByText("Fix is rolling out")).toBeTruthy();
    expect(await screen.findByText("Add alert")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Manage incident" }).getAttribute("href")).toBe("/incidents/INC-7/manage");
  });

  it("TC-17 an unknown incident shows a not-found page with a way back", async () => {
    stubFetch(ME, (u) => u.startsWith("/api/incidents/INC-9999") ? json({ code: "not_found", message: "Incident not found" }, 404) : undefined);
    open("/incidents/INC-9999");
    expect(await screen.findByRole("heading", { name: "Incident not found" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the dashboard" }).getAttribute("href")).toBe("/");
  });

  it("TC-18/19 when the timeline fails only that section shows an error; Retry brings it back", async () => {
    const w = world({ failTimeline: true });
    stubFetch(ME, api(w));
    open();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't load the timeline.");
    // the rest of the page works
    expect(screen.getByRole("heading", { name: "INC-7: Checkout failing" })).toBeTruthy();
    expect(await screen.findByText("Dana")).toBeTruthy();
    expect(await screen.findByText("Fix is rolling out")).toBeTruthy();
    w.failTimeline = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("note number 1")).toBeTruthy();
    expect(screen.queryByText(/Couldn't load the timeline/)).toBeNull();
  });

  it("TC-18 each non-timeline section fails alone, with its own Retry", async () => {
    const w = world();
    const base = api(w);
    let fail = true;
    stubFetch(ME, (u, i) => u.endsWith("/people") && fail ? json({ code: "x", message: "m" }, 500) : base(u, i));
    open();
    expect((await screen.findByText(/Couldn't load the team\./)).closest("[role=alert]")).toBeTruthy();
    expect(await screen.findByText("Fix is rolling out")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Dana")).toBeTruthy();
  });

  it("TC-20 a slow section shows a skeleton while the rest is usable", async () => {
    const w = world();
    const base = api(w);
    let release!: (r: Response) => void;
    stubFetch(ME, (u, i) => u.endsWith("/action-items") ? new Promise<Response>((r) => { release = r; }) : base(u, i));
    open();
    expect(await screen.findByText("Fix is rolling out")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading action items" })).toBeTruthy();
    release(json(ACTIONS));
    expect(await screen.findByText("Add alert")).toBeTruthy();
  });

  it("says action items are not available while that module has no API", async () => {
    stubFetch(ME, api(world({ actions: null })));
    open();
    expect(await screen.findByText("Action items are not available yet.")).toBeTruthy();
  });

  it("TC-31 a Stakeholder gets status updates only: no timeline request, no note form, no manage link", async () => {
    const calls = stubFetch(STAKE, api(world()));
    open();
    expect(await screen.findByText("Fix is rolling out")).toBeTruthy();
    expect(screen.getByText(/internal timeline is visible to responders and admins only/i)).toBeTruthy();
    expect(calls.urls.some((u) => u.includes("/timeline"))).toBe(false);
    expect(screen.queryByRole("link", { name: "Manage incident" })).toBeNull();
    expect(screen.queryByLabelText("New note")).toBeNull();
    expect(screen.getByText("Latest update")).toBeTruthy();
    expect(screen.queryByText("note number 1")).toBeNull();
  });

  it("highlights the latest update and lists the rest newest first", async () => {
    stubFetch(ADMIN, api(world()));
    open();
    const latest = (await screen.findByText("Latest update")).parentElement!.parentElement!;
    expect(latest.textContent).toContain("Fix is rolling out");
    expect(screen.getByText("We are looking into it")).toBeTruthy();
  });

  it("escapes user text everywhere it is shown", async () => {
    stubFetch(ME, api(world({ inc: incident({ title: "<b>x</b>", description: "<script>alert(1)</script>" }), timeline: [entry(1, { body: "<img src=x onerror=alert(1)>" })] })));
    open();
    await screen.findByText(/<script>alert/);
    await screen.findByText(/<img src=x/);
    expect(document.querySelector("script, img, b")).toBeNull();
  });
});

describe("live behaviour (REQ-9, 10)", () => {
  it("S5/TC-21/TC-24 a status change shows within 15 s, is announced politely, and a half-typed note survives", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world();
    const calls = stubFetch(ME, api(w));
    open();
    await screen.findByText("note number 2");
    const note = screen.getByLabelText("New note") as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: "half typed thought" } });
    note.focus();
    w.inc = incident({ status: "mitigating", version: 4, updatedAt: "2026-12-17T09:20:00.000Z" });
    w.version = { version: 4, updatedAt: "2026-12-17T09:20:00.000Z", archived: false };
    await act(async () => { await vi.advanceTimersByTimeAsync(14_000); });
    await waitFor(() => expect(screen.getAllByText("Mitigating").length).toBeGreaterThan(0));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(screen.getByTestId("live-region").textContent).toContain("INC-7 status is now Mitigating");
    expect((screen.getByLabelText("New note") as HTMLTextAreaElement).value).toBe("half typed thought");
    expect(document.activeElement).toBe(screen.getByLabelText("New note"));
    expect(screen.getByLabelText("New note")).toBe(note); // same element: the form was never re-mounted
    // the summary was refetched only because the version token changed
    expect(calls.urls.filter((u) => u === "/api/incidents/INC-7").length).toBe(2);
  });

  it("TC-22 an unchanged incident costs only /version polls", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = stubFetch(ME, api(world()));
    open();
    await screen.findByText("note number 2");
    await act(async () => { await vi.advanceTimersByTimeAsync(35_000); });
    expect(calls.urls.filter((u) => u === "/api/incidents/INC-7").length).toBe(1);
    expect(calls.urls.filter((u) => u === "/api/incidents/INC-7/version").length).toBeGreaterThanOrEqual(3);
  });

  it("TC-25 a new entry while scrolled away waits behind 'N new entries'; the button reveals it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world();
    stubFetch(ME, api(w));
    open();
    await screen.findByText("note number 2");
    const scroller = screen.getByRole("region", { name: "Timeline entries" });
    // the reader scrolls up, away from the live edge
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 300 });
    scroller.scrollTop = 100;
    fireEvent.scroll(scroller);
    w.timeline = [...w.timeline, entry(3)];
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    const btn = await screen.findByRole("button", { name: "1 new entry" });
    expect(screen.queryByText("note number 3")).toBeNull();
    expect(scroller.scrollTop).toBe(100); // no jump
    fireEvent.click(btn);
    expect(await screen.findByText("note number 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /new entr/ })).toBeNull();
  });

  it("TC-25 at the live edge a new entry just appears", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world();
    stubFetch(ME, api(w));
    open();
    await screen.findByText("note number 2");
    w.timeline = [...w.timeline, entry(3)];
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    expect(await screen.findByText("note number 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /new entr/ })).toBeNull();
  });

  it("TC-27 offline shows the indicator while the page stays readable", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world();
    const base = api(w);
    let offline = false;
    stubFetch(ME, (u, i) => { if (offline && !u.includes("/timeline")) throw new TypeError("Failed to fetch"); return base(u, i); });
    open();
    await screen.findByText("Fix is rolling out");
    offline = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(13_000); });
    expect(await screen.findByText(/Offline — last updated/)).toBeTruthy();
    expect(screen.getByText("Fix is rolling out")).toBeTruthy();
    offline = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    await waitFor(() => expect(screen.queryByText(/Offline/)).toBeNull());
  });
});

describe("responsive tabs (REQ-13)", () => {
  it("offers Timeline, Updates and Actions tabs to writers and Updates, Actions to Stakeholders", async () => {
    stubFetch(ME, api(world()));
    open();
    await screen.findByText("Fix is rolling out");
    const tabs = screen.getByRole("tablist", { name: "Incident sections" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Timeline", "Updates", "Actions"]);
    fireEvent.click(within(tabs).getByRole("tab", { name: "Actions" }));
    expect(within(tabs).getByRole("tab", { name: "Actions" }).getAttribute("aria-selected")).toBe("true");
    expect(document.getElementById("pane-actions")!.getAttribute("data-active")).toBe("true");
    expect(document.getElementById("pane-timeline")!.getAttribute("data-active")).toBe("false");
    cleanup();
    stubFetch(STAKE, api(world()));
    open();
    await screen.findByText("Fix is rolling out");
    expect(within(screen.getByRole("tablist")).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Updates", "Actions"]);
  });
});
