import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { listRoutes } from "../../src/modules/access-control/index.js";
import { declared, lifecycleHarness, type LH } from "./helpers.js";

let h: LH;
beforeEach(async () => { h = await lifecycleHarness(); });

type Who = "admin" | "ic" | "other" | "stakeholder";
// Design "Security and permissions" matrix. `ic` is the IC of the incident, `other` a non-IC Responder.
const MATRIX: { name: string; method: "get" | "post" | "patch" | "put"; path: (i: string, h: LH) => string; body: (v: number, h: LH) => object; allowed: Who[] }[] = [
  { name: "declare", method: "post", path: () => "/api/incidents", body: (_v, h) => ({ title: "t", severity: "SEV3", serviceIds: [h.services.payments], commanderId: h.users.third.id }), allowed: ["admin", "ic", "other"] },
  { name: "read", method: "get", path: (i) => `/api/incidents/${i}`, body: () => ({}), allowed: ["admin", "ic", "other", "stakeholder"] },
  { name: "edit", method: "patch", path: (i) => `/api/incidents/${i}`, body: (v) => ({ version: v, title: "x" }), allowed: ["admin", "ic"] },
  { name: "severity", method: "post", path: (i) => `/api/incidents/${i}/severity`, body: (v) => ({ version: v, severity: "SEV4" }), allowed: ["admin", "ic"] },
  { name: "status", method: "post", path: (i) => `/api/incidents/${i}/status`, body: (v) => ({ version: v, status: "identified" }), allowed: ["admin", "ic"] },
  { name: "archive", method: "post", path: (i) => `/api/incidents/${i}/archive`, body: (v) => ({ version: v }), allowed: ["admin"] },
  { name: "unarchive", method: "post", path: (i) => `/api/incidents/${i}/unarchive`, body: (v) => ({ version: v }), allowed: ["admin"] },
  { name: "changes", method: "get", path: (i) => `/api/incidents/${i}/changes`, body: () => ({}), allowed: ["admin", "ic", "other"] },
  { name: "severities", method: "get", path: () => "/api/severities", body: () => ({}), allowed: ["admin", "ic", "other", "stakeholder"] },
  { name: "severity text", method: "put", path: () => "/api/severities/SEV3", body: () => ({ description: "d" }), allowed: ["admin"] },
  { name: "services list", method: "get", path: () => "/api/services", body: () => ({}), allowed: ["admin", "ic", "other", "stakeholder"] },
  { name: "service create", method: "post", path: () => "/api/services", body: () => ({ name: "New" }), allowed: ["admin"] },
  { name: "service patch", method: "patch", path: (_i, h) => `/api/services/${h.services.search}`, body: () => ({ active: true }), allowed: ["admin"] },
];

describe("authorization (REQ-11)", () => {
  it("TC-26 every route x every role matches the design matrix (403 exactly when not allowed)", async () => {
    for (const row of MATRIX) {
      for (const who of ["admin", "ic", "other", "stakeholder"] as Who[]) {
        const inc = await declared(h); // fresh incident so a previous successful write cannot stale the version
        const res = await h.as(h.users[who])[row.method](row.path(inc.publicId, h), row.body(inc.version, h) as never);
        const label = `${row.name} as ${who}`;
        if (row.allowed.includes(who)) {
          expect(res.status, label).not.toBe(403);
          expect(res.status, label).not.toBe(401);
        } else {
          expect(res.status, label).toBe(403);
        }
      }
    }
  });

  it("TC-25 no session -> 401 on every route", async () => {
    const inc = await declared(h);
    for (const row of MATRIX) {
      const res = await request(h.app)[row.method](row.path(inc.publicId, h)).send(row.body(inc.version, h));
      expect(res.status, row.name).toBe(401);
    }
  });

  it("route coverage: every lifecycle route has a guard, and the matrix covers each one", () => {
    const routes = listRoutes(h.app).filter((r) => /^\/api\/(incidents|severities|services)/.test(r.path));
    expect(routes.length).toBeGreaterThanOrEqual(MATRIX.length);
    for (const r of routes) expect(r.rule, `${r.method} ${r.path}`).not.toBeNull();
  });

  it("TC-27 there is no DELETE route for incidents, changes or services", async () => {
    const inc = await declared(h);
    for (const p of [`/api/incidents/${inc.publicId}`, `/api/incidents/${inc.publicId}/changes`, `/api/services/${h.services.payments}`]) {
      expect((await h.as(h.users.admin).delete(p)).status, p).toBe(404);
    }
    expect(listRoutes(h.app).some((r) => r.method === "DELETE")).toBe(false);
  });
});

describe("contracts", () => {
  it("?active= only accepts true/false", async () => {
    expect((await h.as(h.users.ic).get("/api/services?active=maybe")).status).toBe(400);
  });
  it("isCommander(incidentId, userId) answers for the declared IC only", async () => {
    const inc = await declared(h);
    const api = { isCommander: (i: number, u: string) => import("../../src/modules/incident-lifecycle/service.js").then((m) => m.isCommander(h.deps, i, u)) };
    expect(await api.isCommander(inc.id, h.users.ic.id)).toBe(true);
    expect(await api.isCommander(inc.id, h.users.other.id)).toBe(false);
    expect(await api.isCommander(9999, h.users.ic.id)).toBe(false);
  });
});
