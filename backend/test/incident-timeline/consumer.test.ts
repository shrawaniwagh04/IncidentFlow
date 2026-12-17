import { describe, expect, it } from "vitest";
import { event, declare, timelineHarness } from "./helpers.js";
import { renderEvent } from "../../src/modules/incident-timeline/templates.js";

const timeline = async (h: Awaited<ReturnType<typeof timelineHarness>>, id: string) =>
  (await h.as(h.users.ic).get(`/api/incidents/${id}/timeline`)).body.items as { body: string; actor: { displayName: string } | null; kind: string; occurredAt: string }[];

describe("event consumer (TC-3..8)", () => {
  it("TC-3: every lifecycle event type becomes one readable entry with actor and UTC time", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    const ic = h.as(h.users.ic);
    let v = inc.version;
    const step = async (path: string, body: object) => { const r = await ic.post(`/api/incidents/${inc.publicId}/${path}`, { version: v, ...body }); expect(r.status).toBe(200); v = r.body.version; };
    await step("severity", { severity: "SEV1", reason: "wider impact" });
    await step("status", { status: "mitigating" });
    await step("status", { status: "resolved", resolutionSummary: "rolled back" });
    await step("status", { status: "monitoring" }); // reopen
    await step("status", { status: "resolved", resolutionSummary: "fixed" });
    expect((await ic.patch(`/api/incidents/${inc.publicId}`, { version: v, title: "Checkout down" })).status).toBe(200);
    const admin = h.as(h.users.admin);
    v = (await admin.get(`/api/incidents/${inc.publicId}`)).body.version;
    expect((await admin.post(`/api/incidents/${inc.publicId}/archive`, { version: v })).status).toBe(200);
    v = (await admin.get(`/api/incidents/${inc.publicId}`)).body.version;
    expect((await admin.post(`/api/incidents/${inc.publicId}/unarchive`, { version: v })).status).toBe(200);

    expect(await h.pump()).toBe(9);
    const items = await timeline(h, inc.publicId);
    expect(items.map((i) => i.body)).toEqual([
      'Incident declared: "Checkout failing" (SEV2, Investigating)',
      "Severity changed from SEV2 to SEV1 (reason: wider impact)",
      "Status changed from Investigating to Mitigating",
      "Incident resolved: rolled back",
      "Incident reopened as Monitoring",
      "Incident resolved: fixed",
      "Incident details edited (title)",
      "Incident archived",
      "Incident unarchived",
    ]);
    expect(items[0]!.actor?.displayName).toBe("Omar");
    expect(items[1]!.actor?.displayName).toBe("Ivy");
    expect(items.every((i) => i.kind === "system" && /Z$/.test(i.occurredAt))).toBe(true);
  });

  it("TC-4: other modules' events create entries; unmapped types use the generic text", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    await h.pump();
    for (const type of ["incident.commander_changed", "action_item.created", "integration.sync_failed"]) {
      await h.handleEvent(event(1, { type, actorId: h.users.ic.id, payload: { anything: true } }));
    }
    const bodies = (await timeline(h, inc.publicId)).map((i) => i.body);
    expect(bodies).toContain("Event incident.commander_changed");
    expect(bodies).toContain("Event action_item.created");
    expect(bodies).toContain("Event integration.sync_failed");
  });

  it("TC-5: the same eventId twice makes one entry (S1)", async () => {
    const h = await timelineHarness();
    await declare(h);
    const ev = event(1, { actorId: h.users.ic.id });
    await h.handleEvent(ev); await h.handleEvent(ev);
    expect(h.ts.all().filter((e) => e.sourceEventId === ev.eventId)).toHaveLength(1);
  });

  it("TC-6: per-incident order follows the outbox even with redelivery", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    const ic = h.as(h.users.ic);
    let v = inc.version;
    for (const s of ["identified", "mitigating", "monitoring"]) {
      v = (await ic.post(`/api/incidents/${inc.publicId}/status`, { version: v, status: s })).body.version;
      h.advance(1000);
    }
    // First delivery attempt fails once after the first event; the worker retries it, later rows wait behind it.
    let failOnce = true;
    const seen: string[] = [];
    const { drain } = await import("../../src/modules/incident-lifecycle/outbox.js");
    const handler = async (e: any) => {
      if (failOnce && e.type === "incident.status_changed" && e.payload.after.status === "identified") { failOnce = false; throw new Error("boom"); }
      seen.push(e.type + ":" + (e.payload.after?.status ?? ""));
      await h.handleEvent(e);
    };
    await drain(h.ls, handler, () => new Date(h.now.t));
    h.advance(10_000); // past the backoff
    await drain(h.ls, handler, () => new Date(h.now.t));
    expect(seen).toEqual(["incident.declared:investigating", "incident.status_changed:identified", "incident.status_changed:mitigating", "incident.status_changed:monitoring"]);
    const bodies = (await timeline(h, inc.publicId)).map((i) => i.body);
    expect(bodies[1]).toContain("to Identified");
    expect(bodies[3]).toContain("to Monitoring");
  });

  it("TC-7: a malformed event is dead-lettered and the next valid one is processed", async () => {
    const h = await timelineHarness();
    await declare(h);
    await h.handleEvent({ eventId: "", type: 5, incidentId: "x", at: "nope" } as never);
    await h.handleEvent(event(999)); // unknown incident
    await h.handleEvent(event(1, { actorId: h.users.ic.id }));
    expect(h.ts.deadLetters()).toHaveLength(2);
    expect(h.ts.all()).toHaveLength(1);
    expect(h.logs.join("\n")).not.toContain("mitigating"); // payloads are never logged
  });

  it("TC-8: replaying the whole outbox creates no duplicates", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    await h.pump();
    const before = h.ts.all().length;
    // Replay = reset delivery marks and run again.
    for (const row of (h.ls as any).state.outbox) row.deliveredAt = null;
    await h.pump();
    expect(h.ts.all()).toHaveLength(before);
  });

  it("a template that throws falls back to the generic text instead of blocking", async () => {
    const h = await timelineHarness();
    await declare(h);
    await h.handleEvent(event(1, { type: "incident.declared", payload: null }));
    expect(h.ts.all().at(-1)!.body).toContain("Incident declared");
    expect(renderEvent({ ...event(1), type: "weird.type" })).toBe("Event weird.type");
  });
});

describe("poison events", () => {
  it("an actor that is not a user (foreign-key failure) is dead-lettered and acked, not retried forever", async () => {
    const h = await timelineHarness();
    await declare(h);
    const real = h.ts.insertEntry.bind(h.ts);
    h.ts.insertEntry = async () => { throw Object.assign(new Error("fk"), { code: "23503" }); };
    await h.handleEvent(event(1, { actorId: "00000000-0000-4000-8000-000000000001" }));
    expect(h.ts.deadLetters()).toHaveLength(1);
    h.ts.insertEntry = async () => { throw new Error("db down"); }; // any other failure still throws, so the worker retries
    await expect(h.handleEvent(event(1))).rejects.toThrow("db down");
    h.ts.insertEntry = real;
  });
});
