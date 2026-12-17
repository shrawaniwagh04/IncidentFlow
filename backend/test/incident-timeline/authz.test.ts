import request from "supertest";
import { describe, expect, it } from "vitest";
import { listRoutes } from "../../src/modules/access-control/index.js";
import { declare, timelineHarness, type TH } from "./helpers.js";

type Who = "admin" | "ic" | "other" | "stakeholder";
const ROWS: { name: string; method: "get" | "post"; path: (i: string, e: string) => string; body: object; allowed: Who[] }[] = [
  { name: "read timeline", method: "get", path: (i) => `/api/incidents/${i}/timeline`, body: {}, allowed: ["admin", "ic", "other"] },
  { name: "add note", method: "post", path: (i) => `/api/incidents/${i}/timeline/notes`, body: { body: "n" }, allowed: ["admin", "ic", "other"] },
  { name: "correct", method: "post", path: (i, e) => `/api/incidents/${i}/timeline/${e}/corrections`, body: { body: "c" }, allowed: ["admin", "ic", "other"] },
  { name: "read updates", method: "get", path: (i) => `/api/incidents/${i}/updates`, body: {}, allowed: ["admin", "ic", "other", "stakeholder"] },
  { name: "post update", method: "post", path: (i) => `/api/incidents/${i}/updates`, body: { message: "m" }, allowed: ["admin", "ic", "other"] },
  { name: "export", method: "get", path: (i) => `/api/incidents/${i}/export.md`, body: {}, allowed: ["admin", "ic", "other"] },
];
const WHO: Who[] = ["admin", "ic", "other", "stakeholder"];
const user = (h: TH, w: Who) => (w === "ic" ? h.users.ic : h.users[w]);

describe("authorization (TC-14, 22, 31, 32)", () => {
  it("TC-32 / TC-14 / TC-22: every route x every role matches the design matrix", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    const entry = (await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/timeline/notes`, { body: "seed" })).body.id as string;
    for (const row of ROWS) {
      for (const who of WHO) {
        const res = await h.as(user(h, who))[row.method](row.path(inc.publicId, entry), row.body as never);
        const label = `${row.name} as ${who}`;
        if (row.allowed.includes(who)) expect([401, 403], label).not.toContain(res.status);
        else expect(res.status, label).toBe(403);
      }
    }
  });

  it("TC-31: no session gives 401 on every route", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    for (const row of ROWS) {
      const res = await request(h.app)[row.method](row.path(inc.publicId, "00000000-0000-4000-8000-000000000000")).send(row.body);
      expect(res.status, row.name).toBe(401);
    }
  });

  it("route coverage: every timeline route has a guard and a matrix row; no edit/delete verbs exist", async () => {
    const h = await timelineHarness();
    const routes = listRoutes(h.app).filter((r) => /\/api\/incidents\/:publicId\/(timeline|updates|export)/.test(r.path));
    expect(routes.length).toBe(ROWS.length);
    for (const r of routes) {
      expect(r.rule, `${r.method} ${r.path}`).not.toBeNull();
      expect(["GET", "POST"]).toContain(r.method);
    }
  });

  it("TC-23: stakeholder updates response contains no internal ids or note text", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/updates`, { message: "public text" });
    const raw = JSON.stringify((await h.as(h.users.stakeholder).get(`/api/incidents/${inc.publicId}/updates`)).body);
    expect(raw).toContain("public text");
    expect(raw).not.toMatch(/actorId|entryId|incidentId|reason/);
  });
});
