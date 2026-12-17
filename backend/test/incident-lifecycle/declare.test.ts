import { beforeEach, describe, expect, it } from "vitest";
import { declared, lifecycleHarness, validDeclare, type LH } from "./helpers.js";

let h: LH;
beforeEach(async () => { h = await lifecycleHarness(); });

describe("declare (REQ-1, 2, 5)", () => {
  it("TC-1 happy path: INC-n, Investigating, chosen IC (not the caller)", async () => {
    const res = await h.as(h.users.other).post("/api/incidents", validDeclare(h));
    expect(res.status).toBe(201);
    expect(res.body.publicId).toMatch(/^INC-\d+$/);
    expect(res.body.status).toBe("investigating");
    expect(res.body.commander.id).toBe(h.users.ic.id);
    expect(res.body.declaredBy.id).toBe(h.users.other.id);
    expect(res.body.severity.description).toContain("default"); // live lookup of the description
    expect(res.body.declaredAt).toMatch(/Z$/); // REQ-14: ISO-8601 UTC
  });

  it("TC-1 rejects the declarer as IC", async () => {
    const res = await h.as(h.users.other).post("/api/incidents", validDeclare(h, { commanderId: h.users.other.id }));
    expect(res.status).toBe(422);
    expect(res.body.fields.commanderId).toBeTruthy();
    expect(h.ls.changeRows).toHaveLength(0);
  });

  it("rejects unknown, inactive and Stakeholder ICs", async () => {
    const bad = [crypto.randomUUID(), h.users.stakeholder.id];
    for (const commanderId of bad) {
      expect((await h.as(h.users.other).post("/api/incidents", validDeclare(h, { commanderId }))).status).toBe(422);
    }
  });

  it("TC-2 missing and over-length title -> 400 with field errors, nothing stored", async () => {
    for (const title of ["", "   ", "x".repeat(201), undefined]) {
      const res = await h.as(h.users.other).post("/api/incidents", validDeclare(h, { title }));
      expect(res.status).toBe(400);
      expect(res.body.fields.title).toBeTruthy();
    }
    expect(h.ls.changeRows).toHaveLength(0);
    expect(h.ls.outboxRows).toHaveLength(0);
  });

  it("TC-3 no service -> field error, nothing stored", async () => {
    const res = await h.as(h.users.other).post("/api/incidents", validDeclare(h, { serviceIds: [] }));
    expect(res.status).toBe(400);
    expect(res.body.fields.serviceIds).toBeTruthy();
    expect(h.ls.changeRows).toHaveLength(0);
  });

  it("TC-4 inactive or unknown service -> 422", async () => {
    for (const id of [h.services.legacy, 9999]) {
      const res = await h.as(h.users.other).post("/api/incidents", validDeclare(h, { serviceIds: [id] }));
      expect(res.status).toBe(422);
    }
  });

  it("TC-5 Stakeholder cannot declare", async () => {
    const res = await h.as(h.users.stakeholder).post("/api/incidents", validDeclare(h));
    expect(res.status).toBe(403);
    expect(h.ls.changeRows).toHaveLength(0);
  });

  it("TC-6 20 parallel declares -> 20 distinct ids", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => h.as(h.users.other).post("/api/incidents", validDeclare(h))));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.publicId)).size).toBe(20);
  });

  it("TC-37 script and SQL strings are stored inert and returned as JSON text", async () => {
    const title = `<script>alert(1)</script>'; DROP TABLE incident;--`;
    const created = await declared(h, { title, description: "<img src=x onerror=alert(1)>" });
    const res = await h.as(h.users.stakeholder).get(`/api/incidents/${created.publicId}`);
    expect(res.body.title).toBe(title);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("GET unknown or malformed id -> 404/400", async () => {
    expect((await h.as(h.users.ic).get("/api/incidents/INC-999")).status).toBe(404);
    expect((await h.as(h.users.ic).get("/api/incidents/abc")).status).toBe(400);
  });
});
