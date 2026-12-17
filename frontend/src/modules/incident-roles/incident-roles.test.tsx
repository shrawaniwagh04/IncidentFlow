import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../access-control/AuthContext";
import { PeoplePanel } from "./PeoplePanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const IC = { id: "u-ic", email: "ivy@org.com", displayName: "Ivy", role: "responder" };
const ADMIN = { id: "u-ad", email: "ada@org.com", displayName: "Ada", role: "admin" };
const OTHER = { id: "u-o", email: "omar@org.com", displayName: "Omar", role: "responder" };
const STAKE = { id: "u-s", email: "sam@org.com", displayName: "Sam", role: "stakeholder" };
const people = (o: object = {}) => ({
  archived: false, commander: { user: { id: "u-ic", displayName: "Ivy" }, active: true },
  responders: [{ user: { id: "u-d", displayName: "Dana" }, active: true, label: "Comms", addedAt: "2026-12-17T09:00:00.000Z" }], ...o,
});
const HITS = { items: [{ id: "u-n", displayName: "Nia", email: "nia@org.com" }, { id: "u-d", displayName: "Dana", email: "dana@org.com" }] };

type Handler = (url: string, init?: RequestInit) => Response | undefined;
function stub(me: object, ...handlers: Handler[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === "/api/me") return json(me);
    for (const h of handlers) { const r = h(url, init); if (r) return r; }
    if (url.startsWith("/api/users/lookup")) return json(HITS);
    return json(people());
  }));
  return calls;
}
const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><AuthProvider><PeoplePanel publicId="INC-7" /></AuthProvider></MemoryRouter>
  </QueryClientProvider>,
);

describe("PeoplePanel (TC-16, 33 UI)", () => {
  it("shows the IC first with a text badge, label chips, and no chip when there is no label", async () => {
    stub(STAKE, (u) => u === "/api/incidents/INC-7/people" ? json(people({ responders: [
      { user: { id: "u-d", displayName: "Dana" }, active: true, label: "Comms", addedAt: "x" },
      { user: { id: "u-e", displayName: "Eli" }, active: true, label: null, addedAt: "x" },
    ] })) : undefined);
    mount();
    expect(await screen.findByText(/Incident Commander/)).toBeTruthy();
    expect(screen.getByText("Comms")).toBeTruthy();
    expect(screen.getByText("Eli")).toBeTruthy();
    expect(document.querySelectorAll("li")).toHaveLength(2);
  });
  it("shows an empty state when there are no responders", async () => {
    stub(IC, (u) => u === "/api/incidents/INC-7/people" ? json(people({ responders: [] })) : undefined);
    mount();
    expect(await screen.findByText(/No responders besides the Incident Commander/)).toBeTruthy();
  });
  it("disables every control for a Stakeholder or non-IC Responder and explains why", async () => {
    for (const who of [STAKE, OTHER]) {
      stub(who);
      mount();
      const btn = await screen.findByRole("button", { name: /Hand off command/ });
      expect((btn as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText(/Only the IC or an Admin can change this/)).toBeTruthy();
      expect((screen.getByRole("button", { name: "Remove Dana" }) as HTMLButtonElement).disabled).toBe(true);
      cleanup(); vi.unstubAllGlobals();
    }
  });
  it("shows an error with retry when loading fails", async () => {
    stub(IC, (u) => u === "/api/incidents/INC-7/people" ? json({ code: "x", message: "boom" }, 500) : undefined);
    mount();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
  });
});

describe("add, label, remove (TC-8, 12, 15 UI)", () => {
  it("adds a responder with a label from the search results, excluding people already on the team", async () => {
    const calls = stub(IC);
    mount();
    await screen.findByText("Dana");
    fireEvent.change(screen.getByLabelText("Search people", { selector: "#ppl-q" }), { target: { value: "n" } });
    await waitFor(() => expect(screen.getByRole("option", { name: /Nia/ })).toBeTruthy());
    expect(screen.queryByRole("option", { name: /Dana \(/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Person"), { target: { value: "u-n" } });
    fireEvent.change(screen.getByLabelText(/Role label/), { target: { value: "Scribe" } });
    fireEvent.click(screen.getByRole("button", { name: "Add responder" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "POST")).toBe(true));
    const post = calls.find((c) => c.init?.method === "POST")!;
    expect(post.url).toBe("/api/incidents/INC-7/responders");
    expect(JSON.parse(post.init!.body as string)).toEqual({ userId: "u-n", label: "Scribe" });
    expect(await screen.findByText("Responder added.")).toBeTruthy();
  });
  it("renders an HTML label as text, not markup", async () => {
    stub(IC, (u) => u === "/api/incidents/INC-7/people" ? json(people({ responders: [{ user: { id: "u-d", displayName: "Dana" }, active: true, label: "<b>x</b>", addedAt: "x" }] })) : undefined);
    mount();
    expect(await screen.findByText("<b>x</b>")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
  });
  it("edits a label and clears it with an empty value, and removes a responder", async () => {
    const calls = stub(IC);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Edit label for Dana" }));
    fireEvent.change(screen.getByLabelText("Label for Dana"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save label" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PATCH")).toBe(true));
    expect(JSON.parse(calls.find((c) => c.init?.method === "PATCH")!.init!.body as string)).toEqual({ label: null });
    fireEvent.click(await screen.findByRole("button", { name: "Remove Dana" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "DELETE")).toBe(true));
  });
});

describe("hand-off dialog (TC-32, 34 UI)", () => {
  it("names from → to, sends the expected IC and note, and announces success", async () => {
    const calls = stub(IC);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Hand off command/ }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByRole("option", { name: /Nia/ })).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText("New Incident Commander"), { target: { value: "u-n" } });
    expect(dialog.textContent).toMatch(/From Ivy → to Nia/);
    fireEvent.change(within(dialog).getByLabelText(/Note/), { target: { value: "shift end" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hand off command" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.init?.method === "PUT")!;
    expect(put.url).toBe("/api/incidents/INC-7/commander");
    expect(JSON.parse(put.init!.body as string)).toEqual({ toUserId: "u-n", expectedCommanderId: "u-ic", note: "shift end" });
    expect(await screen.findByText("Command handed off.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("Escape cancels; a 409 closes the dialog and explains that the IC changed", async () => {
    stub(IC, (u, i) => u.endsWith("/commander") && i?.method === "PUT" ? json({ code: "commander_changed", message: "changed", current: people() }, 409) : undefined);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Hand off command/ }));
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Hand off command/ }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByRole("option", { name: /Nia/ })).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText("New Incident Commander"), { target: { value: "u-n" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hand off command" }));
    expect(await screen.findByText(/Incident Commander changed while you were working/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("shows the validation message from the server inside the dialog (422)", async () => {
    stub(IC, (u, i) => u.endsWith("/commander") && i?.method === "PUT" ? json({ code: "invalid_commander", message: "Pick an active user whose role is Responder or Admin." }, 422) : undefined);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Hand off command/ }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByRole("option", { name: /Nia/ })).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText("New Incident Commander"), { target: { value: "u-n" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hand off command" }));
    expect(await within(dialog).findByText(/Pick an active user/)).toBeTruthy();
  });
});

describe("inactive IC banner (TC-34)", () => {
  const inactive = (u: string) => u === "/api/incidents/INC-7/people" ? json(people({ commander: { user: { id: "u-ic", displayName: "Ivy" }, active: false } })) : undefined;
  it("everyone sees the banner; only an Admin gets 'Reassign now'", async () => {
    stub(ADMIN, inactive);
    mount();
    expect(await screen.findByText(/IC inactive/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reassign now" })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    stub(OTHER, inactive);
    mount();
    expect(await screen.findByText(/IC inactive/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reassign now" })).toBeNull();
    expect(screen.getByText(/Ask an Admin to reassign/)).toBeTruthy();
  });
  it("on an archived incident all controls are disabled and the reason says so", async () => {
    stub(ADMIN, (u) => u === "/api/incidents/INC-7/people" ? json(people({ archived: true })) : undefined);
    mount();
    expect((await screen.findByRole("button", { name: /Hand off command/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/This incident is archived/)).toBeTruthy();
  });
});
