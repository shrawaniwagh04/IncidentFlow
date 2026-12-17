import { describe, expect, it } from "vitest";
import { eventEnvelope, statusUpdatePostedEvent } from "../../src/modules/incident-timeline/contract.js";
import { declare, event, timelineHarness } from "./helpers.js";

describe("event contract (T-3, T-17)", () => {
  it("every event the lifecycle outbox emits satisfies the shared envelope", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/severity`, { version: inc.version, severity: "SEV1" });
    const rows = (h.ls as any).state.outbox as { payload: unknown }[];
    expect(rows.length).toBe(2);
    for (const r of rows) expect(eventEnvelope.safeParse(r.payload).success).toBe(true);
  });
  it("rejects envelopes with a missing id, a bad time or a non-integer incident", () => {
    const ok = event(1);
    expect(eventEnvelope.safeParse(ok).success).toBe(true);
    for (const bad of [{ ...ok, eventId: "" }, { ...ok, at: "yesterday" }, { ...ok, incidentId: 1.5 }, { ...ok, actorId: "not-a-uuid" }]) {
      expect(eventEnvelope.safeParse(bad).success).toBe(false);
    }
  });
  it("the status-update event we queue matches the schema slack-integration will rely on", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/updates`, { message: "hi" });
    expect(statusUpdatePostedEvent.safeParse(h.ts.outboxRows()[0]!.payload).success).toBe(true);
  });
});
