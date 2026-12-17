import { beforeEach, describe, expect, it } from "vitest";
import { declared, lifecycleHarness, validDeclare, type LH } from "./helpers.js";

let h: LH;
beforeEach(async () => { h = await lifecycleHarness(); });

describe("severities (REQ-3)", () => {
  it("TC-7 Admin edits a description; GET shows it; audit row written; incidents show it live", async () => {
    const inc = await declared(h, { severity: "SEV1" });
    const res = await h.as(h.users.admin).put("/api/severities/SEV1", { description: "Total outage" });
    expect(res.status).toBe(200);
    const list = await h.as(h.users.other).get("/api/severities");
    expect(list.body.items).toHaveLength(4);
    expect(list.body.items.find((s: any) => s.key === "SEV1").description).toBe("Total outage");
    expect(h.ls.catalogAuditRows).toHaveLength(1);
    expect(h.ls.catalogAuditRows[0]).toMatchObject({ actorId: h.users.admin.id, subject: "severity", subjectId: "SEV1" });
    expect((await h.as(h.users.other).get(`/api/incidents/${inc.publicId}`)).body.severity.description).toBe("Total outage");
  });

  it("TC-8 non-Admin gets 403; the key cannot be edited; unknown key 400", async () => {
    expect((await h.as(h.users.other).put("/api/severities/SEV1", { description: "x" })).status).toBe(403);
    expect((await h.as(h.users.admin).put("/api/severities/SEV1", { description: "x", key: "SEV9" })).status).toBe(400);
    expect((await h.as(h.users.admin).put("/api/severities/SEV9", { description: "x" })).status).toBe(400);
    expect((await h.as(h.users.admin).put("/api/severities/SEV1", { description: "  " })).status).toBe(400);
    expect((await h.ls.listSeverities()).map((s) => s.key)).toEqual(["SEV1", "SEV2", "SEV3", "SEV4"]);
  });
});

describe("service catalog (REQ-4)", () => {
  it("TC-9 create then duplicate (case-insensitive) -> 201 then 409", async () => {
    const a = h.as(h.users.admin);
    expect((await a.post("/api/services", { name: "Billing" })).status).toBe(201);
    const dup = await a.post("/api/services", { name: "BILLING" });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe("duplicate_name");
    expect((await a.patch(`/api/services/${h.services.search}`, { name: "payments" })).status).toBe(409);
  });

  it("TC-10 deactivating keeps old incidents intact and blocks new selection; reactivate works", async () => {
    const inc = await declared(h, { serviceIds: [h.services.payments, h.services.search] });
    const a = h.as(h.users.admin);
    expect((await a.patch(`/api/services/${h.services.search}`, { active: false })).body.active).toBe(false);
    const view = await h.as(h.users.other).get(`/api/incidents/${inc.publicId}`);
    expect(view.body.services.map((s: any) => s.name).sort()).toEqual(["Payments", "Search"]);
    expect((await h.as(h.users.other).post("/api/incidents", validDeclare(h, { serviceIds: [h.services.search] }))).status).toBe(422);
    // keeping the already-attached inactive service in an edit is fine; adding another inactive one is not
    const keep = await h.as(h.users.ic).patch(`/api/incidents/${inc.publicId}`, { version: inc.version, title: "t2", serviceIds: [h.services.payments, h.services.search] });
    expect(keep.status).toBe(200);
    const add = await h.as(h.users.ic).patch(`/api/incidents/${inc.publicId}`, { version: keep.body.version, serviceIds: [h.services.payments, h.services.legacy] });
    expect(add.status).toBe(422);
    expect((await a.patch(`/api/services/${h.services.search}`, { active: true })).body.active).toBe(true);
    expect((await h.as(h.users.other).get("/api/services?active=true")).body.items.map((s: any) => s.name)).toEqual(["Payments", "Search"]);
  });

  it("non-Admin cannot manage services; empty patch and unknown id rejected", async () => {
    expect((await h.as(h.users.other).post("/api/services", { name: "X" })).status).toBe(403);
    expect((await h.as(h.users.admin).patch("/api/services/999", { active: false })).status).toBe(404);
    expect((await h.as(h.users.admin).patch(`/api/services/${h.services.search}`, {})).status).toBe(400);
    expect(h.ls.catalogAuditRows).toHaveLength(0);
  });
});
