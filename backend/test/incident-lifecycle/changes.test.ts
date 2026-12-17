import { beforeEach, describe, expect, it } from "vitest";
import { declared, lifecycleHarness, type LH } from "./helpers.js";

let h: LH;
beforeEach(async () => { h = await lifecycleHarness(); });
const url = (id: string, p = "") => `/api/incidents/${id}${p}`;

describe("severity and status (REQ-6, 7, 8)", () => {
  it("TC-11 forward and backward transitions are all allowed", async () => {
    const inc = await declared(h);
    const ic = h.as(h.users.ic);
    let v = inc.version;
    for (const status of ["identified", "mitigating", "identified"]) {
      const r = await ic.post(url(inc.publicId, "/status"), { version: v, status });
      expect(r.status).toBe(200);
      expect(r.body.status).toBe(status);
      v = r.body.version;
    }
  });

  it("TC-12 same status -> 422 no_change, nothing written", async () => {
    const inc = await declared(h);
    const before = h.ls.changeRows.length;
    const r = await h.as(h.users.ic).post(url(inc.publicId, "/status"), { version: inc.version, status: "investigating" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("no_change");
    expect(h.ls.changeRows).toHaveLength(before);
  });

  it("TC-13 IC changes severity with reason; change row has actor, UTC time, before/after, reason", async () => {
    const inc = await declared(h);
    const r = await h.as(h.users.ic).post(url(inc.publicId, "/severity"), { version: inc.version, severity: "SEV1", reason: "  spreading  " });
    expect(r.status).toBe(200);
    expect(r.body.severity.key).toBe("SEV1");
    const changes = (await h.as(h.users.admin).get(url(inc.publicId, "/changes"))).body.items;
    const c = changes.at(-1);
    expect(c).toMatchObject({ type: "severity", reason: "spreading", before: { severity: "SEV2" }, after: { severity: "SEV1" } });
    expect(c.actor.id).toBe(h.users.ic.id);
    expect(c.at).toMatch(/Z$/);
    expect((await h.as(h.users.ic).post(url(inc.publicId, "/severity"), { version: r.body.version, severity: "SEV1" })).body.code).toBe("no_change");
  });

  it("TC-14 non-IC Responder -> 403, no change row; Stakeholder -> 403", async () => {
    const inc = await declared(h);
    const n = h.ls.changeRows.length;
    for (const u of [h.users.other, h.users.third, h.users.stakeholder]) {
      expect((await h.as(u).post(url(inc.publicId, "/status"), { version: inc.version, status: "identified" })).status).toBe(403);
      expect((await h.as(u).post(url(inc.publicId, "/severity"), { version: inc.version, severity: "SEV3" })).status).toBe(403);
    }
    expect(h.ls.changeRows).toHaveLength(n);
  });

  it("TC-15 Admin who is not IC can change status", async () => {
    const inc = await declared(h);
    expect((await h.as(h.users.admin).post(url(inc.publicId, "/status"), { version: inc.version, status: "mitigating", reason: "failover" })).status).toBe(200);
  });

  it("TC-16 resolve without / blank / over-long summary is rejected, status unchanged", async () => {
    const inc = await declared(h);
    const ic = h.as(h.users.ic);
    for (const resolutionSummary of [undefined, "", "   "]) {
      const r = await ic.post(url(inc.publicId, "/status"), { version: inc.version, status: "resolved", resolutionSummary });
      expect(r.status).toBe(422);
      expect(r.body.fields.resolutionSummary).toBeTruthy();
    }
    expect((await ic.post(url(inc.publicId, "/status"), { version: inc.version, status: "resolved", resolutionSummary: "x".repeat(2001) })).status).toBe(400);
    expect((await ic.get(url(inc.publicId))).body.status).toBe("investigating");
    // a summary on a non-resolving move is refused rather than silently dropped
    expect((await ic.post(url(inc.publicId, "/status"), { version: inc.version, status: "identified", resolutionSummary: "x" })).status).toBe(422);
  });

  it("TC-17/18 resolve sets resolved_at; reopen clears it and keeps the old summary in history", async () => {
    const inc = await declared(h);
    const ic = h.as(h.users.ic);
    const res = await ic.post(url(inc.publicId, "/status"), { version: inc.version, status: "resolved", resolutionSummary: " rolled back " });
    expect(res.status).toBe(200);
    expect(res.body.resolvedAt).toMatch(/Z$/);
    expect(res.body.resolutionSummary).toBe("rolled back");
    const re = await ic.post(url(inc.publicId, "/status"), { version: res.body.version, status: "monitoring" });
    expect(re.status).toBe(200);
    expect(re.body.resolvedAt).toBeNull();
    const hist = (await ic.get(url(inc.publicId, "/changes"))).body.items;
    expect(hist.map((c: any) => c.type)).toEqual(["declared", "resolve", "reopen"]);
    expect(hist[2].before.resolutionSummary).toBe("rolled back");
    expect(hist[1].after.resolutionSummary).toBe("rolled back");
  });
});

describe("edit and locking (REQ-5, 9, 16)", () => {
  it("TC-19 edit title/description/services records before/after", async () => {
    const inc = await declared(h);
    const r = await h.as(h.users.ic).patch(url(inc.publicId), {
      version: inc.version, title: "New title", description: "d2", serviceIds: [h.services.payments, h.services.search],
    });
    expect(r.status).toBe(200);
    expect(r.body.services).toHaveLength(2);
    const c = (await h.as(h.users.ic).get(url(inc.publicId, "/changes"))).body.items.at(-1);
    expect(c.type).toBe("edit");
    expect(c.before).toMatchObject({ title: "Checkout failing", description: "5xx on /pay", services: [{ name: "Payments" }] });
    expect(c.after.title).toBe("New title");
    expect(c.after.services).toHaveLength(2);
  });

  it("TC-20 removing the last service -> 422; empty edit -> 422 no_change", async () => {
    const inc = await declared(h);
    const ic = h.as(h.users.ic);
    expect((await ic.patch(url(inc.publicId), { version: inc.version, serviceIds: [] })).status).toBe(422);
    expect((await ic.patch(url(inc.publicId), { version: inc.version, title: "Checkout failing" })).body.code).toBe("no_change");
    expect((await ic.get(url(inc.publicId))).body.services).toHaveLength(1);
  });

  it("TC-21 Responder (non-IC) and Stakeholder cannot edit", async () => {
    const inc = await declared(h);
    for (const u of [h.users.other, h.users.stakeholder]) {
      expect((await h.as(u).patch(url(inc.publicId), { version: inc.version, title: "hax" })).status).toBe(403);
    }
  });

  it("TC-22 stale version -> first 200, second 409 with the current incident and who changed it", async () => {
    const inc = await declared(h);
    const [a, b] = [h.as(h.users.admin), h.as(h.users.ic)];
    expect((await a.patch(url(inc.publicId), { version: inc.version, title: "From admin" })).status).toBe(200);
    const stale = await b.patch(url(inc.publicId), { version: inc.version, title: "From IC" });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("stale_version");
    expect(stale.body.current.title).toBe("From admin");
    expect(stale.body.current.lastChange.actor.displayName).toBe("Ada");
    expect(h.deps.metrics.conflicts).toBe(1);
  });

  it("TC-22 truly concurrent writes with the same version: exactly one wins", async () => {
    const inc = await declared(h);
    const rs = await Promise.all([
      h.as(h.users.admin).post(url(inc.publicId, "/severity"), { version: inc.version, severity: "SEV1" }),
      h.as(h.users.ic).post(url(inc.publicId, "/severity"), { version: inc.version, severity: "SEV3" }),
    ]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("TC-23 every write type is attributed to the acting user", async () => {
    const inc = await declared(h);
    const ic = h.as(h.users.ic), admin = h.as(h.users.admin);
    let v = inc.version;
    const step = async (r: Promise<any>) => { const x = await r; expect(x.status).toBe(200); v = x.body.version; };
    await step(ic.post(url(inc.publicId, "/severity"), { version: v, severity: "SEV3" }));
    await step(ic.patch(url(inc.publicId), { version: v, title: "t" }));
    await step(ic.post(url(inc.publicId, "/status"), { version: v, status: "resolved", resolutionSummary: "ok" }));
    await step(admin.post(url(inc.publicId, "/archive"), { version: v }));
    await step(admin.post(url(inc.publicId, "/unarchive"), { version: v }));
    const rows = h.ls.changeRows.filter((c) => c.incidentId === inc.id);
    expect(rows.map((c) => c.type)).toEqual(["declared", "severity", "edit", "resolve", "archive", "unarchive"]);
    expect(rows.map((c) => c.actorId)).toEqual([h.users.other.id, ...Array(2).fill(h.users.ic.id), h.users.ic.id, h.users.admin.id, h.users.admin.id]);
  });

  it("the actor is never taken from the body", async () => {
    const inc = await declared(h);
    await h.as(h.users.ic).post(url(inc.publicId, "/severity"), { version: inc.version, severity: "SEV3", actorId: h.users.admin.id });
    expect(h.ls.changeRows.at(-1)!.actorId).toBe(h.users.ic.id);
  });
});

describe("archive (REQ-12)", () => {
  it("TC-28 Admin archives Resolved; Active -> 422; non-Admin (even IC) -> 403; archived blocks edits until unarchived", async () => {
    const inc = await declared(h);
    expect((await h.as(h.users.admin).post(url(inc.publicId, "/archive"), { version: inc.version })).status).toBe(422);
    const res = await h.as(h.users.ic).post(url(inc.publicId, "/status"), { version: inc.version, status: "resolved", resolutionSummary: "done" });
    expect((await h.as(h.users.ic).post(url(inc.publicId, "/archive"), { version: res.body.version })).status).toBe(403);
    const arch = await h.as(h.users.admin).post(url(inc.publicId, "/archive"), { version: res.body.version });
    expect(arch.status).toBe(200);
    expect(arch.body.archivedAt).toMatch(/Z$/);
    expect((await h.as(h.users.admin).post(url(inc.publicId, "/archive"), { version: arch.body.version })).status).toBe(422);
    expect((await h.as(h.users.ic).post(url(inc.publicId, "/status"), { version: arch.body.version, status: "identified" })).body.code).toBe("archived");
    const un = await h.as(h.users.admin).post(url(inc.publicId, "/unarchive"), { version: arch.body.version });
    expect(un.body.archivedAt).toBeNull();
    expect((await h.as(h.users.admin).post(url(inc.publicId, "/unarchive"), { version: un.body.version })).body.code).toBe("not_archived");
  });
});

describe("lifecycle end to end over the API (TC-38)", () => {
  it("declare -> severity up -> mitigate -> resolve -> reopen -> resolve, with complete history", async () => {
    const inc = await declared(h);
    const ic = h.as(h.users.ic);
    let v = inc.version;
    const go = async (path: string, body: object) => { const r = await ic.post(url(inc.publicId, path), { version: v, ...body }); expect(r.status).toBe(200); v = r.body.version; return r.body; };
    await go("/severity", { severity: "SEV1", reason: "spreading" });
    await go("/status", { status: "mitigating", reason: "failover" });
    await go("/status", { status: "resolved", resolutionSummary: "first fix" });
    const reopened = await go("/status", { status: "investigating", reason: "regressed" });
    expect(reopened.resolvedAt).toBeNull();
    const final = await go("/status", { status: "resolved", resolutionSummary: "second fix" });
    expect(final.status).toBe("resolved");
    expect(final.version).toBe(inc.version + 5);
    const hist = (await ic.get(url(inc.publicId, "/changes"))).body.items;
    expect(hist.map((c: any) => c.type)).toEqual(["declared", "severity", "status", "resolve", "reopen", "resolve"]);
    expect(hist.map((c: any) => c.reason)).toEqual([null, "spreading", "failover", null, "regressed", null]);
    expect(hist[4].before.resolutionSummary).toBe("first fix");
  });
});
