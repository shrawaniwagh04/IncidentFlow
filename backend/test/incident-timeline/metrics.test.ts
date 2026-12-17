import { describe, expect, it } from "vitest";
import { Metrics } from "../../src/modules/incident-timeline/metrics.js";
import { createConsumer } from "../../src/modules/incident-timeline/consumer.js";
import { MemoryStore } from "../../src/modules/incident-timeline/store.memory.js";
import { declare, event, timelineHarness } from "./helpers.js";

describe("metrics (T-25) and load smoke (TC-35, TC-36)", () => {
  it("counts consumed, duplicate and dead-lettered events and tracks consumer lag", async () => {
    const h = await timelineHarness();
    await declare(h);
    const metrics = new Metrics();
    const store = new MemoryStore();
    const consume = createConsumer({ store, incidents: h.ls, clock: () => new Date(h.now.t), log: () => undefined, metrics });
    const ev = event(1, { at: new Date(h.now.t - 5000).toISOString() });
    await consume(ev); await consume(ev); await consume({ bad: true } as never);
    expect(metrics.snapshot()).toMatchObject({ consumed: 1, duplicates: 1, deadLetters: 1, lastLagMs: 5000 });
  });

  it("p95 of the write latency is tracked", () => {
    const m = new Metrics();
    for (let i = 1; i <= 100; i++) m.recordWrite(i);
    expect(m.p95()).toBe(95);
  });

  it("TC-35 smoke (in-process, memory store): 50 incidents of mixed writes stay far below 500 ms p95", async () => {
    const h = await timelineHarness();
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) ids.push((await declare(h, { title: `I${i}` })).publicId);
    const ic = h.as(h.users.ic);
    const times: number[] = [];
    for (const id of ids) {
      for (const [path, body] of [[`/timeline/notes`, { body: "n" }], [`/updates`, { message: "m" }]] as const) {
        const t0 = performance.now();
        expect((await ic.post(`/api/incidents/${id}${path}`, body)).status).toBe(201);
        times.push(performance.now() - t0);
      }
    }
    times.sort((a, b) => a - b);
    expect(times[Math.ceil(times.length * 0.95) - 1]!).toBeLessThan(500);
  });

  it("TC-36 smoke: a 2 000-entry incident pages in 10 pages of 200", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    const ic = h.as(h.users.ic);
    for (let i = 0; i < 2000; i++) await h.ts.insertEntry({
      id: crypto.randomUUID(), incidentId: 1, kind: "note", eventType: null, actorId: h.users.ic.id, occurredAt: new Date(h.now.t - (i % 50) * 1000),
      recordedAt: new Date(h.now.t), body: `n${i}`, payload: null, correctsEntryId: null, sourceEventId: null,
    });
    let cursor: string | null = null, pages = 0, count = 0;
    do {
      const r: any = await ic.get(`/api/incidents/${inc.publicId}/timeline${cursor ? `?cursor=${cursor}` : ""}`);
      count += r.body.items.length; cursor = r.body.nextCursor; pages++;
    } while (cursor);
    expect([pages, count]).toEqual([10, 2000]);
  }, 30_000);
});
