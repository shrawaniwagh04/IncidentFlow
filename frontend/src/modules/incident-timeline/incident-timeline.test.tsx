import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../access-control/AuthContext";
import { mergeEntries, type TimelineEntry } from "./api";
import { TimelineList } from "./TimelineList";
import { TimelinePage } from "./TimelinePage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const ivy = { id: "u1", displayName: "Ivy" };
const entry = (o: Partial<TimelineEntry> = {}): TimelineEntry => ({
  id: "e1", seq: 1, kind: "note", eventType: null, actor: ivy, occurredAt: "2026-12-17T09:00:00.000Z", recordedAt: "2026-12-17T09:00:00.000Z",
  body: "hello", correctsEntryId: null, correctedBy: [], ...o,
});
const INCIDENT = { publicId: "INC-7", title: "Checkout failing", status: "mitigating", archivedAt: null };

type Handler = (url: string, init?: RequestInit) => Response | undefined;
function stub(role: string, ...handlers: Handler[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === "/api/me") return json({ id: "u1", email: "i@x.com", displayName: "Ivy", role });
    for (const h of handlers) { const r = h(url, init); if (r) return r; }
    if (url === "/api/incidents/INC-7") return json(INCIDENT);
    if (url.includes("/updates")) return json({ items: [], maxSeq: 0 });
    return json({ items: [], nextCursor: null, maxSeq: 0 });
  }));
  return calls;
}
const page = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/incidents/INC-7/timeline"]}>
      <AuthProvider><Routes><Route path="/incidents/:publicId/timeline" element={<TimelinePage />} /></Routes></AuthProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe("TimelineList (TC-40, TC-41)", () => {
  it("is a semantic list with time elements; kinds are text-labelled, not colour-only", () => {
    render(<TimelineList entries={[entry({ kind: "system", actor: null, body: "Status changed" }), entry({ id: "e2", seq: 2, kind: "note" }), entry({ id: "e3", seq: 3, kind: "correction", correctsEntryId: "e2" })]} />);
    const list = screen.getByRole("list", { name: "Incident timeline" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]!.textContent).toContain("System");
    expect(items[1]!.textContent).toContain("Note");
    expect(items[2]!.textContent).toContain("Correction");
    expect(items[2]!.textContent).toContain("Correction of an earlier entry");
    expect(list.querySelectorAll("time").length).toBeGreaterThanOrEqual(3);
  });

  it("shows 'corrected by' on the original and a recorded-later hint for backdated entries", () => {
    render(<TimelineList entries={[entry({ correctedBy: ["e9"], recordedAt: "2026-12-17T09:10:00.000Z" })]} />);
    expect(screen.getByText(/Corrected by/)).toBeTruthy();
    expect(screen.getByText(/recorded/)).toBeTruthy();
  });

  it("TC-41: HTML and Markdown in a note render as inert text", () => {
    const evil = `<img src=x onerror="alert(1)"><script>alert(2)</script> [x](javascript:alert(3))`;
    const { container } = render(<TimelineList entries={[entry({ body: evil })]} />);
    expect(container.querySelector("img, script, a[href^='javascript']")).toBeNull();
    expect(container.textContent).toContain(evil);
  });
});

describe("mergeEntries (T-26)", () => {
  it("keeps (occurredAt, seq) order, dedupes by id and links a new correction to its original", () => {
    const a = entry({ id: "a", seq: 1, occurredAt: "2026-12-17T09:05:00.000Z" });
    const backdated = entry({ id: "b", seq: 2, occurredAt: "2026-12-17T09:01:00.000Z" });
    const corr = entry({ id: "c", seq: 3, kind: "correction", correctsEntryId: "a", occurredAt: "2026-12-17T09:06:00.000Z" });
    const merged = mergeEntries(mergeEntries([a], [backdated, backdated]), [corr]);
    expect(merged.map((e) => e.id)).toEqual(["b", "a", "c"]);
    expect(merged.find((e) => e.id === "a")!.correctedBy).toEqual(["c"]);
    expect(mergeEntries(merged, [corr]).find((e) => e.id === "a")!.correctedBy).toEqual(["c"]);
  });
});

describe("TimelinePage", () => {
  it("TC-21/22 UI: a Stakeholder sees updates only, never calls the timeline API", async () => {
    const calls = stub("stakeholder", (u) => u.includes("/updates") ? json({ items: [{ id: "u", seq: 1, message: "Fix rolling out", status: "mitigating", postedAt: "2026-12-17T09:00:00.000Z", author: { displayName: "Ivy" } }], maxSeq: 1 }) : undefined);
    page();
    await screen.findByText("Fix rolling out");
    expect(screen.getByText(/visible to responders and admins only/)).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Post status update" })).toBeNull();
    expect(screen.queryByText("Export as Markdown")).toBeNull();
    expect(calls.some((c) => c.url.includes("/timeline"))).toBe(false);
  });

  it("TC-18 UI: a Responder posts an update; the current status is shown and posting does not change it", async () => {
    const calls = stub("responder", (u, i) => (u.endsWith("/updates") && i?.method === "POST" ? json({ id: "n" }, 201) : undefined));
    page();
    const msg = await screen.findByLabelText("Message for stakeholders");
    expect(screen.getByText(/Will show the current status/).textContent).toContain("Mitigating");
    fireEvent.change(msg, { target: { value: "All good" } });
    fireEvent.click(screen.getByRole("button", { name: "Post update" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "POST" && c.url.endsWith("/updates"))).toBe(true));
    const post = calls.find((c) => c.init?.method === "POST")!;
    expect(JSON.parse(post.init!.body as string)).toEqual({ message: "All good" });
  });

  it("TC-9/10 UI: adds a note with a backdate converted to UTC; shows a server error for a bad time", async () => {
    let fail = true;
    const calls = stub("responder", (u, i) => {
      if (u.endsWith("/timeline/notes") && i?.method === "POST") {
        return fail ? json({ code: "occurred_in_future", message: "The time cannot be in the future.", fields: { occurredAt: "Must not be in the future." } }, 422) : json(entry(), 201);
      }
    });
    page();
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "restarted pod" } });
    fireEvent.change(screen.getByLabelText(/Happened at/), { target: { value: "2030-01-01T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Must not be in the future.");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => expect((screen.getByLabelText("New note") as HTMLTextAreaElement).value).toBe(""));
    const sent = JSON.parse(calls.filter((c) => c.init?.method === "POST").at(-1)!.init!.body as string);
    expect(sent.occurredAt).toBe(new Date("2030-01-01T10:00").toISOString());
  });

  it("TC-15 UI: 'Correct this entry' opens a correction form that posts to the corrections route", async () => {
    const calls = stub("responder",
      (u) => (u.includes("/timeline?") ? json({ items: [entry({ id: "abc", body: "wrong pod" })], nextCursor: null, maxSeq: 1 }) : undefined),
      (u, i) => (u.endsWith("/timeline/abc/corrections") && i?.method === "POST" ? json(entry({ id: "z", kind: "correction", correctsEntryId: "abc" }), 201) : undefined));
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Correct this entry" }));
    expect(screen.getByText(/Correcting: “wrong pod”/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Correction"), { target: { value: "right pod" } });
    fireEvent.click(screen.getByRole("button", { name: "Add correction" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/timeline/abc/corrections"))).toBe(true));
  });

  it("polls with since=<maxSeq> and merges new entries (REQ-14)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const calls = stub("admin", (u) => {
      if (!u.includes("/timeline?")) return undefined;
      n++;
      return n === 1
        ? json({ items: [entry({ id: "a", seq: 5 })], nextCursor: null, maxSeq: 5 })
        : json({ items: [entry({ id: "b", seq: 6, body: "second", occurredAt: "2026-12-17T08:00:00.000Z" })], nextCursor: null, maxSeq: 6 });
    });
    page();
    await screen.findByText("hello");
    await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
    await screen.findByText("second");
    const urls = calls.map((c) => c.url).filter((u) => u.includes("/timeline?"));
    expect(urls[0]).toContain("since=0");
    expect(urls[1]).toContain("since=5");
    const bodies = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(bodies[0]).toContain("second"); // backdated: sorted to its true place
  });

  it("archived incidents are read-only", async () => {
    stub("responder", (u) => (u === "/api/incidents/INC-7" ? json({ ...INCIDENT, archivedAt: "2026-12-17T10:00:00Z" }) : undefined));
    page();
    await screen.findByText(/archived/);
    expect(screen.queryByRole("form", { name: "Add note" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Post status update" })).toBeNull();
  });

  it("offers the Markdown export to Responders as a download link", async () => {
    stub("responder");
    page();
    const a = await screen.findByText("Export as Markdown");
    expect(a.getAttribute("href")).toBe("/api/incidents/INC-7/export.md");
  });
});
