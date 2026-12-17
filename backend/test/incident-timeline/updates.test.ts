import { describe, expect, it } from "vitest";
import { drain, deliverPending } from "../../src/modules/incident-timeline/outbox.js";
import { declare, timelineHarness } from "./helpers.js";

const setup = async () => {
  const h = await timelineHarness();
  const inc = await declare(h);
  const base = `/api/incidents/${inc.publicId}`;
  const ic = h.as(h.users.ic);
  await ic.post(`${base}/status`, { version: inc.version, status: "mitigating" });
  return { h, inc, base, ic };
};

describe("status updates (TC-18..26)", () => {
  it("TC-18: posting snapshots the status, adds a system entry and leaves the incident unchanged (S6)", async () => {
    const { h, base, ic } = await setup();
    const before = (await ic.get(base)).body;
    const r = await ic.post(`${base}/updates`, { message: "Fix rolling out" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ message: "Fix rolling out", status: "mitigating", author: { displayName: "Ivy" } });
    const after = (await ic.get(base)).body;
    expect(after.status).toBe("mitigating");
    expect(after.version).toBe(before.version);
    const entry = h.ts.all().find((e) => e.eventType === "status_update.posted")!;
    expect(entry).toMatchObject({ kind: "system", actorId: h.users.ic.id });
    expect(entry.body).toContain("Fix rolling out");
  });

  it("TC-19: message validation", async () => {
    const { base, ic } = await setup();
    for (const message of ["", "  ", "x".repeat(2001)]) expect((await ic.post(`${base}/updates`, { message })).status).toBe(400);
    expect((await ic.post(`${base}/updates`, { message: "x".repeat(2000) })).status).toBe(201);
  });

  it("TC-20: updates are separate from notes (the timeline shows only the system entry)", async () => {
    const { base, ic } = await setup();
    await ic.post(`${base}/updates`, { message: "u1" });
    const items = (await ic.get(`${base}/timeline`)).body.items;
    expect(items.filter((i: { kind: string }) => i.kind === "note")).toEqual([]);
    expect(items.some((i: { eventType: string }) => i.eventType === "status_update.posted")).toBe(true);
  });

  it("TC-21/23: a Stakeholder reads updates (newest first) with no internal fields (S7)", async () => {
    const { h, base, ic } = await setup();
    await ic.post(`${base}/timeline/notes`, { body: "INTERNAL SECRET NOTE" });
    await ic.post(`${base}/updates`, { message: "first" });
    h.advance(1000);
    await ic.post(`${base}/updates`, { message: "second" });
    const r = await h.as(h.users.stakeholder).get(`${base}/updates`);
    expect(r.status).toBe(200);
    expect(r.body.items.map((i: { message: string }) => i.message)).toEqual(["second", "first"]);
    expect(Object.keys(r.body.items[0]).sort()).toEqual(["author", "id", "message", "postedAt", "seq", "status"]);
    expect(Object.keys(r.body.items[0].author)).toEqual(["displayName"]);
    const raw = JSON.stringify(r.body);
    expect(raw).not.toContain("INTERNAL SECRET NOTE");
    expect(raw).not.toContain(h.users.ic.id);
  });

  it("updates can be polled by since=<seq>", async () => {
    const { base, ic } = await setup();
    await ic.post(`${base}/updates`, { message: "one" });
    const p1 = (await ic.get(`${base}/updates`)).body;
    await ic.post(`${base}/updates`, { message: "two" });
    const p2 = (await ic.get(`${base}/updates?since=${p1.maxSeq}`)).body;
    expect(p2.items.map((i: { message: string }) => i.message)).toEqual(["two"]);
  });

  it("TC-24: the event is queued in the same transaction with the agreed schema", async () => {
    const { h, base, ic } = await setup();
    const u = (await ic.post(`${base}/updates`, { message: "hello" })).body;
    const rows = h.ts.outboxRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toMatchObject({
      type: "incident.status_update_posted", actorId: h.users.ic.id,
      payload: { publicId: "INC-1", updateId: u.id, status: "mitigating", message: "hello" },
    });
    expect(rows[0]!.payload.eventId).toBe(rows[0]!.eventId);
  });

  it("TC-25: Slack down: the post still returns 201 and the event is retried after recovery (S8)", async () => {
    const { h, base, ic } = await setup();
    expect((await ic.post(`${base}/updates`, { message: "while slack is down" })).status).toBe(201);
    let slackUp = false;
    const sent: string[] = [];
    const handler = async (e: { eventId: string }) => { if (!slackUp) throw new Error("slack 503"); sent.push(e.eventId); };
    const now = () => new Date(h.now.t);
    await drain(h.ts, handler, now);
    expect(sent).toEqual([]);
    h.advance(1500); // past the 1 s backoff, still down
    await deliverPending(h.ts, handler, now);
    expect(sent).toEqual([]);
    slackUp = true;
    h.advance(10_000);
    await drain(h.ts, handler, now);
    expect(sent).toHaveLength(1);
    expect(await drain(h.ts, handler, now)).toBe(0); // delivered once only
  });

  it("TC-26: a failure after the update insert rolls back the update, the entry and the outbox row", async () => {
    const { h, base, ic } = await setup();
    const entries = h.ts.all().length;
    const orig = h.ts.insertOutbox.bind(h.ts);
    // Fail inside the transaction's store (a fresh tx-scoped instance), after update + entry were written.
    const realTx = h.ts.transaction.bind(h.ts);
    h.ts.transaction = (async (fn: any) => realTx(async (tx: any) => { tx.insertOutbox = async () => { throw new Error("db down"); }; return fn(tx); })) as never;
    const r = await ic.post(`${base}/updates`, { message: "doomed" });
    expect(r.status).toBe(500);
    h.ts.transaction = realTx as never;
    void orig;
    expect(h.ts.all().length).toBe(entries);
    expect((await ic.get(`${base}/updates`)).body.items).toEqual([]);
    expect(h.ts.outboxRows()).toEqual([]);
  });
});
