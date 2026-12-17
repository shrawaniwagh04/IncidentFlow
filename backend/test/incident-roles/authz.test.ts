import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { listRoutes } from "../../src/modules/access-control/index.js";
import { declare, rolesHarness, type RH } from "./helpers.js";

let h: RH;
beforeEach(async () => { h = await rolesHarness(); });

type Who = "admin" | "ic" | "declarer" | "stakeholder";
const ALL: Who[] = ["admin", "ic", "declarer", "stakeholder"];
// Design matrix. `ic` is the IC; `declarer` is a non-IC Responder. Writes by a non-IC Responder or Stakeholder are 403.
const ROWS: { name: string; method: "get" | "put" | "post" | "patch" | "delete"; path: (i: string) => string; body: (h: RH) => object; allowed: Who[] }[] = [
  { name: "people", method: "get", path: (i) => `/api/incidents/${i}/people`, body: () => ({}), allowed: ALL },
  { name: "history", method: "get", path: (i) => `/api/incidents/${i}/people/changes`, body: () => ({}), allowed: ["admin", "ic", "declarer"] },
  { name: "add", method: "post", path: (i) => `/api/incidents/${i}/responders`, body: (h) => ({ userId: h.users.a.id }), allowed: ["admin", "ic"] },
  { name: "label", method: "patch", path: (i) => `/api/incidents/${i}/responders/00000000-0000-4000-8000-000000000001`, body: () => ({ label: "x" }), allowed: ["admin", "ic"] },
  { name: "remove", method: "delete", path: (i) => `/api/incidents/${i}/responders/00000000-0000-4000-8000-000000000001`, body: () => ({}), allowed: ["admin", "ic"] },
  { name: "handoff", method: "put", path: (i) => `/api/incidents/${i}/commander`, body: (h) => ({ toUserId: h.users.a.id, expectedCommanderId: h.users.ic.id }), allowed: ["admin", "ic"] },
];

describe("permission matrix (TC-27)", () => {
  it("every route x every role is 403 exactly when the design matrix says no", async () => {
    for (const row of ROWS) {
      for (const who of ALL) {
        const inc = await declare(h); // fresh incident per call so one write cannot change the next call's IC
        const res = await h.as(h.users[who])[row.method](row.path(inc.publicId), row.body(h) as never);
        const denied = res.status === 403;
        expect(denied, `${row.name} as ${who} -> ${res.status}`).toBe(!row.allowed.includes(who));
      }
    }
  });
  it("unauthenticated is 401 on every route", async () => {
    const inc = await declare(h);
    for (const row of ROWS) {
      const res = await request(h.app)[row.method](row.path(inc.publicId)).send(row.body(h));
      expect(res.status, row.name).toBe(401);
    }
  });
  it("every roles route is guarded (no unguarded route is registered)", () => {
    const mine = listRoutes(h.app).filter((r) => /\/incidents\/:publicId\/(people|commander|responders)/.test(r.path));
    expect(mine.length).toBe(6);
    for (const r of mine) expect(r.rule, `${r.method} ${r.path}`).not.toBeNull();
  });
});
