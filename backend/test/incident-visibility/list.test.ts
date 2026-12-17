import { beforeEach, describe, expect, it } from "vitest";
import { visibilityHarness, type VH } from "./helpers.js";

let h: VH;
beforeEach(async () => { h = await visibilityHarness(); });
const list = (qs = "") => h.as(h.users.other).get(`/api/incidents${qs}`);
const ids = (res: any) => res.body.items.map((r: any) => r.publicId);

describe("list filters (REQ-3)", () => {
  it("TC-5 each filter on its own", async () => {
    const a = await h.seed({ status: "investigating", severity: "SEV1", services: [h.services.payments], declaredAgo: 2 });
    const b = await h.seed({ status: "resolved", resolvedAgo: 1, severity: "SEV3", services: [h.services.search], ic: h.users.other, declaredAgo: 40 });
    expect(ids(await list("?status=resolved"))).toEqual([b.publicId]);
    expect(ids(await list("?severity=SEV1"))).toEqual([a.publicId]);
    expect(ids(await list(`?service=${h.services.search}`))).toEqual([b.publicId]);
    expect(ids(await list(`?ic=${h.users.other.id}`))).toEqual([b.publicId]);
    const from = h.day(10).toISOString().slice(0, 10);
    expect(ids(await list(`?from=${from}`))).toEqual([a.publicId]);
    expect(ids(await list(`?to=${from}`))).toEqual([b.publicId]);
  });

  it("TC-6 AND across fields, OR within a field", async () => {
    const a = await h.seed({ status: "investigating", severity: "SEV1", services: [h.services.payments] });
    const b = await h.seed({ status: "mitigating", severity: "SEV1", services: [h.services.payments, h.services.auth] });
    await h.seed({ status: "mitigating", severity: "SEV2", services: [h.services.payments] });
    await h.seed({ status: "monitoring", severity: "SEV1", services: [h.services.payments] });
    await h.seed({ status: "mitigating", severity: "SEV1", services: [h.services.search] });
    const res = await list(`?status=investigating,mitigating&severity=SEV1&service=${h.services.payments},${h.services.auth}`);
    expect(ids(res).sort()).toEqual([a.publicId, b.publicId].sort());
    expect(res.body.total).toBe(2);
    // the repeated-key and `name[]` forms mean the same
    expect(ids(await list("?status=investigating&status=mitigating&severity[]=SEV1&service=" + h.services.payments)).length).toBeGreaterThan(0);
  });

  it("TC-7 invalid values give 400 with a message per field", async () => {
    const res = await list("?status=bogus&severity=SEV9&from=2026-12-10&to=2026-12-01&sort=title&page=0&pageSize=500&ic=bob&service=x");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(Object.keys(res.body.fields).sort()).toEqual(["ic", "page", "pageSize", "service", "severity", "sort", "status", "to"]);
    expect((await list("?from=not-a-date")).body.fields.from).toBeTruthy();
  });

  it("ic=me means the current user", async () => {
    await h.seed({ ic: h.users.ic });
    const mine = await h.seed({ ic: h.users.other });
    expect(ids(await list("?ic=me"))).toEqual([mine.publicId]);
  });

  it("a date-only `to` includes the whole day", async () => {
    const x = await h.seed({ declaredAgo: 0 });
    const day = h.day(0).toISOString().slice(0, 10);
    expect(ids(await list(`?from=${day}&to=${day}`))).toEqual([x.publicId]);
  });
});

describe("search (REQ-4)", () => {
  it("TC-8 an exact id comes first (INC-n or n), and nothing else matches the number alone", async () => {
    const a = await h.seed({ title: "A" });
    const b = await h.seed({ title: "B" });
    const n = a.publicId.slice(4);
    for (const q of [a.publicId, a.publicId.toLowerCase(), n]) {
      const res = await list(`?q=${q}&sort=declared_at`);
      expect(ids(res)).toEqual([a.publicId]);
      expect(ids(res)).not.toContain(b.publicId);
    }
  });

  it("TC-8 an id-like query also matches text, with the exact id first", async () => {
    await h.seed({ title: "Error 2 in checkout", declaredAgo: 1 });
    const second = await h.seed({ title: "Other", declaredAgo: 9 });
    expect(ids(await list("?q=2"))[0]).toBe(second.publicId); // INC-2 before the older-sorted text hit
    expect(ids(await list("?q=2"))).toHaveLength(2);
  });

  it("TC-9 title and description, partial and case-insensitive", async () => {
    const a = await h.seed({ title: "Gateway Timeout on pay" });
    const b = await h.seed({ title: "Other", description: "upstream TIMEOUT seen" });
    await h.seed({ title: "Unrelated" });
    expect(ids(await list("?q=timeout")).sort()).toEqual([a.publicId, b.publicId].sort());
    expect(ids(await list("?q=TimeOut")).sort()).toEqual([a.publicId, b.publicId].sort());
    expect(ids(await list("?q=time"))).toHaveLength(2);
  });

  it("TC-10 search combines with filters", async () => {
    await h.seed({ title: "Timeout", status: "investigating" });
    const hit = await h.seed({ title: "Timeout again", status: "mitigating" });
    expect(ids(await list("?q=timeout&status=mitigating"))).toEqual([hit.publicId]);
  });

  it("TC-11 hostile text is matched literally; over-long text is a 400", async () => {
    await h.seed({ title: "100% sure" });
    const lit = await h.seed({ title: "a_b <script>x</script>" });
    expect((await list(`?q=${encodeURIComponent("'; DROP TABLE incident; --")}`)).body.items).toEqual([]);
    expect(ids(await list(`?q=${encodeURIComponent("<script>")}`))).toEqual([lit.publicId]);
    expect(ids(await list(`?q=${encodeURIComponent("_")}`))).toEqual([lit.publicId]); // "_" is not a wildcard
    expect((await list(`?q=${encodeURIComponent("%")}`)).body.total).toBe(1); // "%" is not a wildcard either
    expect((await list(`?q=${"x".repeat(101)}`)).status).toBe(400);
    expect((await list(`?q=${"x".repeat(100)}`)).status).toBe(200);
  });
});

describe("sort and pagination (REQ-5)", () => {
  it("TC-12 pages, totals, sort by severity and by declared date, stable order", async () => {
    for (let i = 0; i < 30; i++) await h.seed({ title: `T${i}`, severity: (["SEV1", "SEV2", "SEV3", "SEV4"] as const)[i % 4], declaredAgo: i + 1 });
    const p1 = await list("");
    expect(p1.body).toMatchObject({ page: 1, pageSize: 25, total: 30 });
    expect(p1.body.items).toHaveLength(25);
    expect(p1.body.items[0].title).toBe("T0"); // default: newest declared first
    const p2 = await list("?page=2");
    expect(p2.body.items).toHaveLength(5);
    expect(new Set([...ids(p1), ...ids(p2)]).size).toBe(30);
    const sev = await list("?sort=severity&pageSize=100");
    expect(sev.body.items.map((r: any) => r.severity)).toEqual([...sev.body.items.map((r: any) => r.severity)].sort());
    const old = await list("?sort=declared_at&pageSize=5");
    expect(old.body.items[0].title).toBe("T29");
    expect(ids(await list("?sort=severity&pageSize=100"))).toEqual(ids(await list("?sort=severity&pageSize=100")));
  });

  it("sorts by status in workflow order", async () => {
    await h.seed({ status: "monitoring" }); await h.seed({ status: "investigating" }); await h.seed({ status: "mitigating" });
    expect((await list("?sort=status")).body.items.map((r: any) => r.status)).toEqual(["investigating", "mitigating", "monitoring"]);
    expect((await list("?sort=-status")).body.items.map((r: any) => r.status)).toEqual(["monitoring", "mitigating", "investigating"]);
  });
});

describe("archived (REQ-6)", () => {
  it("TC-14 archived incidents are hidden by default", async () => {
    const live = await h.seed();
    await h.seed({ archived: true });
    expect(ids(await list(""))).toEqual([live.publicId]);
  });

  it("TC-15 only an Admin can include archived; everyone else gets 403", async () => {
    const live = await h.seed();
    const old = await h.seed({ archived: true });
    const admin = await h.as(h.users.admin).get("/api/incidents?includeArchived=true&sort=declared_at");
    expect(ids(admin).sort()).toEqual([live.publicId, old.publicId].sort());
    expect(admin.body.items.find((r: any) => r.publicId === old.publicId).archived).toBe(true);
    expect((await h.as(h.users.other).get("/api/incidents?includeArchived=true")).status).toBe(403);
    expect((await h.as(h.users.stakeholder).get("/api/incidents?includeArchived=true")).status).toBe(403);
    expect((await h.as(h.users.other).get("/api/incidents?includeArchived=false")).status).toBe(200);
    expect((await h.as(h.users.admin).get("/api/incidents?includeArchived=maybe")).status).toBe(400);
  });
});

describe("conditional requests", () => {
  it("TC-22 an unchanged list answers 304; different filters have different ETags", async () => {
    await h.seed();
    const a = await list("?status=investigating");
    expect((await list("?status=investigating").set("If-None-Match", a.headers.etag as string)).status).toBe(304);
    const b = await list("?status=resolved");
    expect(b.headers.etag).not.toBe(a.headers.etag);
  });
});
