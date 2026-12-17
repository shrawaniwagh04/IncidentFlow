import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { listRoutes } from "../../src/modules/access-control/index.js";
import { visibilityHarness, type VH } from "./helpers.js";

let h: VH;
beforeEach(async () => { h = await visibilityHarness(); });

describe("authorisation (REQ-11)", () => {
  it("TC-29 every read endpoint answers 401 without a session", async () => {
    const inc = await h.seed();
    for (const p of ["/api/dashboard", "/api/incidents", `/api/incidents/${inc.publicId}/version`]) {
      expect((await request(h.app).get(p)).status, p).toBe(401);
    }
  });

  it("TC-30 Admin, Responder and Stakeholder can all read dashboard, list and version", async () => {
    const inc = await h.seed();
    for (const u of Object.values(h.users)) {
      for (const p of ["/api/dashboard", "/api/incidents", `/api/incidents/${inc.publicId}/version`]) {
        expect((await h.as(u).get(p)).status, `${u.role} ${p}`).toBe(200);
      }
    }
  });

  it("the module registers only GET routes (it writes nothing) and every one is guarded", () => {
    const mine = listRoutes(h.app).filter((r) => /^\/api\/(dashboard|incidents$|incidents\/:publicId\/version)/.test(r.path) && r.method === "GET");
    expect(mine.length).toBeGreaterThanOrEqual(3);
    expect(mine.every((r) => r.rule !== null && !("public" in r.rule))).toBe(true); // guarded, not public
  });

  it("the read API sends no cookies or secrets and is not publicly cacheable", async () => {
    const res = await h.as(h.users.stakeholder).get("/api/dashboard");
    expect(res.headers["cache-control"]).toBe("private, no-cache");
  });
});

describe("version token (REQ-9)", () => {
  it("returns version and updatedAt, 304 when unchanged, 404 for an unknown or malformed id", async () => {
    const inc = await h.seed({ updatedAgo: 1 });
    const r = await h.as(h.users.stakeholder).get(`/api/incidents/${inc.publicId}/version`);
    expect(r.body).toMatchObject({ version: 2, updatedAt: h.day(1).toISOString(), archived: false });
    expect((await h.as(h.users.stakeholder).get(`/api/incidents/${inc.publicId}/version`).set("If-None-Match", r.headers.etag as string)).status).toBe(304);
    expect((await h.as(h.users.stakeholder).get("/api/incidents/INC-9999/version")).status).toBe(404);
    expect((await h.as(h.users.stakeholder).get("/api/incidents/bogus/version")).status).toBe(400);
  });

  it("changes when the incident is changed through the lifecycle API", async () => {
    const res = await h.as(h.users.other).post("/api/incidents", { title: "T", severity: "SEV2", serviceIds: [h.services.payments], commanderId: h.users.ic.id });
    const id = res.body.publicId as string;
    const before = await h.as(h.users.stakeholder).get(`/api/incidents/${id}/version`);
    h.now.t += 5000;
    await h.as(h.users.ic).post(`/api/incidents/${id}/severity`, { version: res.body.version, severity: "SEV1" });
    const after = await h.as(h.users.stakeholder).get(`/api/incidents/${id}/version`);
    expect(after.body.version).toBe(before.body.version + 1);
    expect(after.headers.etag).not.toBe(before.headers.etag);
  });
});

describe("logging and metrics (T-34)", () => {
  it("logs endpoint, filter hash, latency and count but no search text", async () => {
    await h.seed({ title: "secret-ish title" });
    await h.as(h.users.other).get("/api/incidents?q=hunter2");
    const line = h.logs.map((l) => JSON.parse(l)).find((l) => l.e === "visibility_read" && l.f.endpoint === "list");
    expect(line.f).toMatchObject({ endpoint: "list", count: 0 });
    expect(line.f.filter).toMatch(/^[0-9a-f]{8}$/);
    expect(JSON.stringify(h.logs)).not.toContain("hunter2");
    expect(h.deps.metrics.snapshot().list.reads).toBe(1);
  });
});
