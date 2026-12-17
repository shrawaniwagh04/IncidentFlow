import { beforeEach, describe, expect, it } from "vitest";
import { visibilityHarness, type VH } from "./helpers.js";

let h: VH;
beforeEach(async () => { h = await visibilityHarness(); });
const get = (p = "/api/dashboard") => h.as(h.users.stakeholder).get(p);

describe("dashboard", () => {
  it("TC-1 sorts SEV1 first, then the oldest declared first within a severity", async () => {
    const a = await h.seed({ severity: "SEV2", declaredAgo: 5 });
    const b = await h.seed({ severity: "SEV1", declaredAgo: 1 });
    const c = await h.seed({ severity: "SEV2", declaredAgo: 2 });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.active.map((r: any) => r.publicId)).toEqual([b.publicId, a.publicId, c.publicId]);
    expect(res.body.counts).toEqual({ SEV1: 1, SEV2: 2, SEV3: 0, SEV4: 0 });
  });

  it("TC-2 active excludes resolved and archived incidents", async () => {
    const live = await h.seed({ status: "mitigating" });
    await h.seed({ status: "resolved", resolvedAgo: 1 });
    await h.seed({ status: "investigating", archived: true });
    const res = await get();
    expect(res.body.active.map((r: any) => r.publicId)).toEqual([live.publicId]);
  });

  it("TC-3 a row has id, title, severity, status, services, IC, declared time and the update time used for age", async () => {
    const inc = await h.seed({ title: "DB slow", services: [h.services.payments, h.services.search], declaredAgo: 3, updatedAgo: 1 });
    const [row] = (await get()).body.active;
    expect(row).toMatchObject({
      publicId: inc.publicId, title: "DB slow", severity: "SEV2", status: "investigating", archived: false,
      commander: { id: h.users.ic.id, name: "Ivy" }, services: [{ id: h.services.payments, name: "Payments" }, { id: h.services.search, name: "Search" }],
    });
    expect(row.severityLabel).toBeTruthy();
    expect(row.updatedAt).toBe(h.day(1).toISOString());
    expect(row.declaredAt).toBe(h.day(3).toISOString());
  });

  it("TC-4 recent resolved: only the last 7 days, newest first, at most 20", async () => {
    await h.seed({ status: "resolved", resolvedAgo: 10 });
    const three = await h.seed({ status: "resolved", resolvedAgo: 3 });
    const one = await h.seed({ status: "resolved", resolvedAgo: 1 });
    expect((await get()).body.resolvedRecent.map((r: any) => r.publicId)).toEqual([one.publicId, three.publicId]);
    for (let i = 0; i < 25; i++) await h.seed({ status: "resolved", resolvedAgo: 2 });
    expect((await get()).body.resolvedRecent).toHaveLength(20);
  });

  it("TC-22 an unchanged dashboard answers 304 to If-None-Match; a change gives 200 with a new ETag", async () => {
    await h.seed();
    const first = await get();
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^W\//);
    h.now.t += 10_000; // generatedAt moves; the content did not
    for (let i = 0; i < 5; i++) {
      const r = await get().set("If-None-Match", etag);
      expect(r.status).toBe(304);
    }
    await h.seed({ severity: "SEV1" });
    const changed = await get().set("If-None-Match", etag);
    expect(changed.status).toBe(200);
    expect(changed.headers.etag).not.toBe(etag);
    expect(h.deps.metrics.ratio304("dashboard")).toBeGreaterThan(0);
  });

  it("an empty system returns empty lists and zero counts", async () => {
    const res = await get();
    expect(res.body).toMatchObject({ active: [], resolvedRecent: [], counts: { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0 } });
  });
});
