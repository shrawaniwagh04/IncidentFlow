import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IncidentListPage } from "./IncidentListPage";
import { ADMIN, ME, STAKE, json, mount, row, stubFetch } from "./testUtils";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SERVICES = { items: [{ id: 1, name: "Payments", active: true }, { id: 2, name: "Search", active: true }] };
const page = (items: object[], o: object = {}) => ({ items, page: 1, pageSize: 25, total: items.length, ...o });
const listApi = (calls: { urls: string[] }, body: (url: string) => object) => (u: string) => {
  if (u.startsWith("/api/incidents?")) return json(body(u));
  if (u === "/api/services") return json(SERVICES);
  return undefined;
};
const incidentCalls = (urls: string[]) => urls.filter((u) => u.startsWith("/api/incidents?"));
const open = (qs = "") => mount(<IncidentListPage />, `/incidents${qs}`, "/incidents");

describe("IncidentListPage", () => {
  it("TC-13 restores filters, search, sort and page from the URL and sends them to the API", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row()], { total: 60, page: 2 }))(u));
    open("?status=resolved,monitoring&severity=SEV1&service=2&q=timeout&sort=-severity&page=2&from=2026-11-17&to=2026-12-17");
    await screen.findByRole("table");
    const url = new URL(incidentCalls(calls.urls)[0]!, "http://x");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: "resolved,monitoring", severity: "SEV1", service: "2", q: "timeout", sort: "-severity", page: "2", from: "2026-11-17", to: "2026-12-17", pageSize: "25",
    });
    expect((screen.getByLabelText(/Search by ID/) as HTMLInputElement).value).toBe("timeout");
    expect((screen.getByLabelText("Resolved") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: /Filters \(7\)/ })).toBeTruthy();
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
  });

  it("shows removable chips and Clear all", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row()]))(u));
    open("?status=resolved&severity=SEV1");
    await screen.findByRole("table");
    const chips = screen.getByRole("list", { name: "Active filters" });
    expect(within(chips).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Status: Resolved×", "Severity: SEV1×"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove filter Status: Resolved" }));
    await waitFor(() => expect(incidentCalls(calls.urls).at(-1)).not.toContain("status="));
    expect(incidentCalls(calls.urls).at(-1)).toContain("severity=SEV1");
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(incidentCalls(calls.urls).at(-1)).toBe("/api/incidents?pageSize=25"));
  });

  it("selecting a filter updates the query at once and returns to page 1", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row()], { total: 60 }))(u));
    open("?page=3");
    await screen.findByRole("table");
    fireEvent.click(screen.getByLabelText("SEV1"));
    await waitFor(() => expect(incidentCalls(calls.urls).at(-1)).toContain("severity=SEV1"));
    expect(incidentCalls(calls.urls).at(-1)).not.toContain("page=");
  });

  it("debounces typing: one request after the pause, with the text", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row()]))(u));
    open();
    await screen.findByRole("table");
    const before = incidentCalls(calls.urls).length;
    const box = screen.getByLabelText(/Search by ID/);
    for (const v of ["t", "ti", "tim", "time"]) fireEvent.change(box, { target: { value: v } });
    expect(incidentCalls(calls.urls).length).toBe(before);
    await waitFor(() => expect(incidentCalls(calls.urls).at(-1)).toContain("q=time"), { timeout: 2000 });
    expect(incidentCalls(calls.urls).length).toBe(before + 1);
  });

  it("sortable headers carry aria-sort and toggle direction", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row()]))(u));
    open();
    await screen.findByRole("table");
    const th = (n: string) => screen.getByRole("columnheader", { name: new RegExp(n) });
    expect(th("Declared").getAttribute("aria-sort")).toBe("descending");
    expect(th("Severity").getAttribute("aria-sort")).toBe("none");
    fireEvent.click(within(th("Severity")).getByRole("button"));
    await waitFor(() => expect(incidentCalls(calls.urls).at(-1)).toContain("sort=severity"));
    expect(th("Severity").getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(within(th("Severity")).getByRole("button"));
    await waitFor(() => expect(th("Severity").getAttribute("aria-sort")).toBe("descending"));
  });

  it("TC-41 'Commanded by me' sets ic=me and can be undone via its chip", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row()]))(u));
    open();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "Commanded by me" }));
    await waitFor(() => expect(incidentCalls(calls.urls).at(-1)).toContain("ic=me"));
    expect(screen.getByRole("button", { name: "Commanded by me" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Remove filter IC: me" }));
    await waitFor(() => expect(incidentCalls(calls.urls).at(-1)).not.toContain("ic="));
  });

  it("only an Admin sees 'Include archived'", async () => {
    for (const [who, expected] of [[ADMIN, true], [ME, false], [STAKE, false]] as const) {
      const calls = stubFetch(who, (u) => listApi(calls, () => page([row()]))(u));
      open();
      await screen.findByRole("table");
      expect(!!screen.queryByLabelText("Include archived incidents")).toBe(expected);
      cleanup();
    }
  });

  it("TC-40 distinguishes 'no incidents yet' from 'no results', and the latter offers Clear filters", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([]))(u));
    open();
    expect(await screen.findByText("No incidents yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Declare incident" })).toBeTruthy();
    cleanup();
    stubFetch(ME, (u) => listApi(calls, () => page([]))(u));
    open("?status=resolved");
    expect(await screen.findByText("No incidents match these filters.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("No incidents yet.")).toBeTruthy();
  });

  it("TC-40 an error offers Retry; a Stakeholder never sees 'Declare incident'", async () => {
    let fail = true;
    const calls = stubFetch(STAKE, (u) => u.startsWith("/api/incidents?") && fail ? json({ code: "x", message: "boom" }, 500) : listApi(calls, () => page([]))(u));
    open();
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load incidents.");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No incidents yet.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Declare incident" })).toBeNull();
  });

  it("an invalid URL value is dropped rather than sent; the result count is announced once", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row(), row({ publicId: "INC-8" })]))(u));
    open("?status=bogus");
    await screen.findByRole("table");
    expect(incidentCalls(calls.urls)[0]).toBe("/api/incidents?pageSize=25");
    await waitFor(() => expect(screen.getByTestId("live-region").textContent).toBe("2 incidents found"), { timeout: 2000 });
  });

  it("escapes user text in titles", async () => {
    const calls = stubFetch(ME, (u) => listApi(calls, () => page([row({ title: "<img src=x onerror=alert(1)>" })]))(u));
    open();
    await screen.findByRole("table");
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeTruthy();
  });
});
