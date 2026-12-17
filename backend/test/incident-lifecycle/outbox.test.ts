import { beforeEach, describe, expect, it } from "vitest";
import { backoffMs, deliverPending, drain } from "../../src/modules/incident-lifecycle/outbox.js";
import type { IncidentEvent } from "../../src/modules/incident-lifecycle/types.js";
import { declared, lifecycleHarness, type LH } from "./helpers.js";

let h: LH;
beforeEach(async () => { h = await lifecycleHarness(); });
const clock = (h: LH) => () => new Date(h.now.t);

describe("events and outbox (REQ-13)", () => {
  it("TC-29 each change writes a matching outbox row with the documented envelope", async () => {
    const inc = await declared(h);
    const ic = h.as(h.users.ic), admin = h.as(h.users.admin);
    let v = inc.version;
    const go = async (r: Promise<any>) => { const x = await r; expect(x.status).toBe(200); v = x.body.version; };
    await go(ic.post(`/api/incidents/${inc.publicId}/severity`, { version: v, severity: "SEV1", reason: "r" }));
    await go(ic.post(`/api/incidents/${inc.publicId}/status`, { version: v, status: "mitigating" }));
    await go(ic.patch(`/api/incidents/${inc.publicId}`, { version: v, title: "t" }));
    await go(ic.post(`/api/incidents/${inc.publicId}/status`, { version: v, status: "resolved", resolutionSummary: "s" }));
    await go(ic.post(`/api/incidents/${inc.publicId}/status`, { version: v, status: "identified" }));
    await go(ic.post(`/api/incidents/${inc.publicId}/status`, { version: v, status: "resolved", resolutionSummary: "s2" }));
    await go(admin.post(`/api/incidents/${inc.publicId}/archive`, { version: v }));
    await go(admin.post(`/api/incidents/${inc.publicId}/unarchive`, { version: v }));
    expect(h.ls.outboxRows.map((o) => o.eventType)).toEqual([
      "incident.declared", "incident.severity_changed", "incident.status_changed", "incident.edited", "incident.resolved",
      "incident.reopened", "incident.resolved", "incident.archived", "incident.unarchived",
    ]);
    // one change row per outbox row, same transaction
    expect(h.ls.outboxRows).toHaveLength(h.ls.changeRows.length);
    const sev = h.ls.outboxRows[1]!.payload;
    expect(sev).toMatchObject({
      type: "incident.severity_changed", incidentId: inc.id, actorId: h.users.ic.id,
      payload: { publicId: inc.publicId, before: { severity: "SEV2" }, after: { severity: "SEV1" }, reason: "r" },
    });
    expect(sev.eventId).toBeTruthy();
    expect(sev.at).toMatch(/Z$/);
    expect(new Set(h.ls.outboxRows.map((o) => o.eventId)).size).toBe(9);
  });

  it("failed writes (403, 409, 422) enqueue nothing", async () => {
    const inc = await declared(h);
    const n = h.ls.outboxRows.length;
    await h.as(h.users.other).post(`/api/incidents/${inc.publicId}/severity`, { version: inc.version, severity: "SEV1" });
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/severity`, { version: 99, severity: "SEV1" });
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/severity`, { version: inc.version, severity: "SEV2" });
    expect(h.ls.outboxRows).toHaveLength(n);
  });

  it("TC-30 consumer outage: the write succeeds, delivery retries with backoff and succeeds after recovery", async () => {
    const inc = await declared(h);
    await drain(h.ls, async () => undefined, clock(h)); // flush the declared event
    let up = false;
    const seen: IncidentEvent[] = [];
    const consumer = async (e: IncidentEvent) => { if (!up) throw new Error("down"); seen.push(e); };

    const r = await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/severity`, { version: inc.version, severity: "SEV1" });
    expect(r.status).toBe(200); // consumer failure never affects the change

    expect((await deliverPending(h.ls, consumer, clock(h))).delivered).toBe(0);
    const row = h.ls.outboxRows.at(-1)!;
    expect(row.attempts).toBe(1);
    expect(row.nextAttemptAt.getTime() - h.now.t).toBe(backoffMs(0));

    // not due yet -> not retried; due later -> retried (still down) with longer backoff
    expect((await deliverPending(h.ls, consumer, clock(h))).claimed).toBe(0);
    h.now.t += backoffMs(0);
    await deliverPending(h.ls, consumer, clock(h));
    expect(row.attempts).toBe(2);
    expect(row.nextAttemptAt.getTime() - h.now.t).toBe(backoffMs(1));
    expect(backoffMs(1)).toBeGreaterThan(backoffMs(0));

    up = true;
    h.now.t += backoffMs(1);
    expect((await deliverPending(h.ls, consumer, clock(h))).delivered).toBe(1);
    expect(seen).toHaveLength(1);
    expect(row.deliveredAt).not.toBeNull();
    expect(backoffMs(100)).toBe(5 * 60_000); // capped
  });

  it("TC-31 a failure after the change insert rolls back the incident change AND the outbox row", async () => {
    const inc = await declared(h);
    const changes = h.ls.changeRows.length, events = h.ls.outboxRows.length;
    // make the outbox insert fail inside the transaction (the MemoryStore tx view shares the prototype)
    const proto = Object.getPrototypeOf(h.ls);
    const orig = proto.insertOutbox;
    proto.insertOutbox = async () => { throw new Error("boom"); };
    try {
      const r = await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/severity`, { version: inc.version, severity: "SEV1" });
      expect(r.status).toBe(500);
    } finally { proto.insertOutbox = orig; }
    expect(h.ls.changeRows).toHaveLength(changes);
    expect(h.ls.outboxRows).toHaveLength(events);
    const view = await h.as(h.users.ic).get(`/api/incidents/${inc.publicId}`);
    expect(view.body.severity.key).toBe("SEV2");
    expect(view.body.version).toBe(inc.version);
  });

  it("TC-32 per-incident order is preserved across a failing head; redelivery is by the same eventId", async () => {
    const a = await declared(h);
    const b = await declared(h, { title: "B" });
    await drain(h.ls, async () => undefined, clock(h));
    let v = a.version;
    for (const s of ["SEV1", "SEV3"]) {
      const r = await h.as(h.users.ic).post(`/api/incidents/${a.publicId}/severity`, { version: v, severity: s });
      v = r.body.version;
    }
    await h.as(h.users.ic).post(`/api/incidents/${b.publicId}/severity`, { version: b.version, severity: "SEV4" });

    const order: string[] = [];
    let failFirstA = true;
    const consumer = async (e: IncidentEvent) => {
      if (e.incidentId === a.id && failFirstA) { failFirstA = false; throw new Error("transient"); }
      order.push(`${e.payload.publicId}:${(e.payload.after as any).severity}`);
    };
    await drain(h.ls, consumer, clock(h));
    // A's head failed -> A's later event must NOT overtake it; B is unaffected
    expect(order).toEqual(["INC-2:SEV4"]);
    h.now.t += backoffMs(0);
    await drain(h.ls, consumer, clock(h));
    expect(order).toEqual(["INC-2:SEV4", "INC-1:SEV1", "INC-1:SEV3"]);
  });

  it("outboxStats reports backlog size and age (T-28)", async () => {
    await declared(h);
    h.now.t += 90_000;
    const s = await h.ls.outboxStats(new Date(h.now.t));
    expect(s.pending).toBe(1);
    expect(s.oldestAgeMs).toBe(90_000);
  });
});

describe("observability (T-28)", () => {
  it("logs one structured line per write with publicId, actor, action, outcome (no secrets)", async () => {
    const inc = await declared(h);
    await h.as(h.users.other).post(`/api/incidents/${inc.publicId}/severity`, { version: inc.version, severity: "SEV1" });
    const lines = h.logs.map((l) => JSON.parse(l)).filter((l) => l.e === "incident_write");
    expect(lines.at(-2).f).toMatchObject({ action: "declare", outcome: "ok" });
    expect(lines.at(-1).f).toMatchObject({ publicId: inc.publicId, actor: h.users.other.id, action: "severity" });
    expect(h.deps.metrics.snapshot().writes).toBeGreaterThan(0);
  });
});
