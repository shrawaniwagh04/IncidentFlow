import { beforeEach, describe, expect, it } from "vitest";
import { deliverPending } from "../../src/modules/incident-lifecycle/outbox.js";
import type { IncidentEvent } from "../../src/modules/incident-lifecycle/types.js";
import type { RolesStore } from "../../src/modules/incident-roles/store.js";
import { declare, handoff, rolesHarness, type RH } from "./helpers.js";

let h: RH;
beforeEach(async () => { h = await rolesHarness(); });
const people = (id: string, who = h.users.stakeholder) => h.as(who).get(`/api/incidents/${id}/people`);
const events = () => h.ls.outboxRows.filter((r) => r.eventType.startsWith("incident.commander") || r.eventType.startsWith("incident.responder"));

describe("people summary (TC-1, 16)", () => {
  it("TC-1 shows the picked IC first and no responders", async () => {
    const inc = await declare(h);
    const res = await people(inc.publicId);
    expect(res.status).toBe(200);
    expect(res.body.commander).toEqual({ user: { id: h.users.ic.id, displayName: "Ivy" }, active: true });
    expect(res.body.responders).toEqual([]);
  });
  it("TC-16 Stakeholder sees IC, responders with labels and active flags; no emails", async () => {
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id, label: "Comms" });
    const res = await people(inc.publicId);
    expect(res.body.responders).toHaveLength(1);
    expect(res.body.responders[0]).toMatchObject({ user: { id: h.users.a.id, displayName: "Dana" }, label: "Comms", active: true });
    expect(JSON.stringify(res.body)).not.toContain("@org.com");
  });
  it("404 for an unknown incident and 400 for a malformed id", async () => {
    expect((await people("INC-999")).status).toBe(404);
    expect((await people("nope")).status).toBe(400);
  });
});

describe("handoff (TC-2..7, 22, 23)", () => {
  it("TC-2/6/7 IC hands off: new IC at once, isCommander flips, old IC becomes a responder, role_change and event written", async () => {
    const inc = await declare(h);
    const res = await handoff(h, h.users.ic, inc.publicId, h.users.a, h.users.ic, { note: "shift end" });
    expect(res.status).toBe(200);
    expect(res.body.commander.user.id).toBe(h.users.a.id);
    expect(res.body.responders.map((r: any) => [r.user.id, r.label])).toEqual([[h.users.ic.id, null]]);
    expect(await h.lifecycle.isCommander(inc.id, h.users.a.id)).toBe(true);
    expect(await h.lifecycle.isCommander(inc.id, h.users.ic.id)).toBe(false);
    expect(h.rs.changeRows).toHaveLength(1);
    expect(h.rs.changeRows[0]).toMatchObject({ type: "commander_changed", actorId: h.users.ic.id, subjectUserId: h.users.a.id, note: "shift end" });
    const ev = events().at(-1)!.payload as unknown as IncidentEvent & { payload: any };
    expect(ev.type).toBe("incident.commander_changed");
    expect(ev.payload).toMatchObject({ publicId: inc.publicId, from: h.users.ic.id, to: h.users.a.id, note: "shift end" });
    expect(ev.actorId).toBe(h.users.ic.id);
  });
  it("TC-2 the new IC leaves the responder list (not duplicated)", async () => {
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id });
    const res = await handoff(h, h.users.ic, inc.publicId, h.users.a, h.users.ic);
    expect(res.body.responders.map((r: any) => r.user.id)).toEqual([h.users.ic.id]);
  });
  it("TC-3 an Admin who is not the IC can hand off", async () => {
    const inc = await declare(h);
    expect((await handoff(h, h.users.admin, inc.publicId, h.users.b, h.users.ic)).status).toBe(200);
  });
  it("TC-4 a non-IC Responder and a Stakeholder get 403 and the IC is unchanged", async () => {
    const inc = await declare(h);
    for (const who of [h.users.a, h.users.stakeholder]) {
      expect((await handoff(h, who, inc.publicId, who, h.users.ic)).status).toBe(403);
    }
    expect((await people(inc.publicId)).body.commander.user.id).toBe(h.users.ic.id);
    expect(events()).toHaveLength(0);
  });
  it("TC-5 ineligible targets get 422: Stakeholder, deactivated, unknown, current IC", async () => {
    const inc = await declare(h);
    const unknown = "00000000-0000-4000-8000-000000000000";
    for (const to of [h.users.stakeholder.id, h.users.gone.id, unknown, h.users.ic.id]) {
      const res = await h.as(h.users.ic).put(`/api/incidents/${inc.publicId}/commander`, { toUserId: to, expectedCommanderId: h.users.ic.id });
      expect(res.status, to).toBe(422);
    }
    expect((await people(inc.publicId)).body.commander.user.id).toBe(h.users.ic.id);
    expect(h.rs.changeRows).toHaveLength(0);
  });
  it("400 for a malformed body", async () => {
    const inc = await declare(h);
    expect((await h.as(h.users.ic).put(`/api/incidents/${inc.publicId}/commander`, { toUserId: "x" })).status).toBe(400);
    expect((await handoff(h, h.users.ic, inc.publicId, h.users.a, h.users.ic, { note: "n".repeat(501) })).status).toBe(400);
  });
  it("TC-23 a stale expectedCommanderId gets 409 with the current people", async () => {
    const inc = await declare(h);
    await handoff(h, h.users.ic, inc.publicId, h.users.a, h.users.ic);
    const res = await handoff(h, h.users.admin, inc.publicId, h.users.b, h.users.ic);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "commander_changed", current: { commander: { user: { id: h.users.a.id } } } });
  });
  it("TC-22 two Admins hand off at once with the same expected IC: one 200, one 409", async () => {
    const inc = await declare(h);
    const [r1, r2] = await Promise.all([
      handoff(h, h.users.admin, inc.publicId, h.users.a, h.users.ic),
      handoff(h, h.users.admin, inc.publicId, h.users.b, h.users.ic),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const cur = (await people(inc.publicId)).body;
    const ids = [cur.commander.user.id, ...cur.responders.map((r: any) => r.user.id)];
    expect(new Set(ids).size).toBe(ids.length); // exactly one IC, nobody listed twice
    expect(h.deps.metrics.conflicts).toBe(1);
  });
  it("TC-24 a handoff does not bump the incident version, so a concurrent edit is not rejected", async () => {
    const inc = await declare(h);
    await handoff(h, h.users.ic, inc.publicId, h.users.a, h.users.ic);
    const res = await h.as(h.users.admin).patch(`/api/incidents/${inc.publicId}`, { version: inc.version, title: "New title" });
    expect(res.status).toBe(200);
  });
});

describe("responders (TC-8..15)", () => {
  it("TC-8/9 add with label, then a duplicate is 409", async () => {
    const inc = await declare(h);
    const add = () => h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id, label: " Comms " });
    const res = await add();
    expect(res.status).toBe(201);
    expect(res.body.responders[0]).toMatchObject({ label: "Comms" });
    expect((await add()).status).toBe(409);
  });
  it("TC-10 Stakeholder, deactivated and the current IC are 422", async () => {
    const inc = await declare(h);
    for (const u of [h.users.stakeholder, h.users.gone, h.users.ic]) {
      expect((await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: u.id })).status).toBe(422);
    }
  });
  it("TC-11 a 41-character label is 400; HTML is stored as inert text and returned as JSON", async () => {
    const inc = await declare(h);
    const post = (label: string) => h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id, label });
    expect((await post("x".repeat(41))).status).toBe(400);
    const ok = await post("<script>x</script>");
    expect(ok.status).toBe(201);
    expect(ok.headers["content-type"]).toMatch(/json/);
    expect(ok.body.responders[0].label).toBe("<script>x</script>");
  });
  it("TC-12/14 remove keeps history and the user can be re-added", async () => {
    const inc = await declare(h);
    const base = `/api/incidents/${inc.publicId}/responders`;
    await h.as(h.users.ic).post(base, { userId: h.users.a.id, label: "Ops" });
    expect((await h.as(h.users.ic).delete(`${base}/${h.users.a.id}`)).status).toBe(204);
    expect((await people(inc.publicId)).body.responders).toEqual([]);
    expect(h.rs.responderRows).toHaveLength(1);
    expect(h.rs.responderRows[0]).toMatchObject({ removedBy: h.users.ic.id });
    expect((await h.as(h.users.ic).post(base, { userId: h.users.a.id })).status).toBe(201);
    expect(h.rs.responderRows).toHaveLength(2);
    expect((await h.as(h.users.ic).delete(`${base}/${h.users.b.id}`)).status).toBe(404);
  });
  it("TC-13 removing the IC through the responder route is 422 'hand off first'", async () => {
    const inc = await declare(h);
    const res = await h.as(h.users.admin).delete(`/api/incidents/${inc.publicId}/responders/${h.users.ic.id}`);
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/hand off/i);
  });
  it("TC-15 change and clear a label", async () => {
    const inc = await declare(h);
    const url = `/api/incidents/${inc.publicId}/responders/${h.users.a.id}`;
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id });
    expect((await h.as(h.users.ic).patch(url, { label: "Scribe" })).body.responders[0].label).toBe("Scribe");
    expect((await h.as(h.users.ic).patch(url, { label: null })).body.responders[0].label).toBeNull();
    expect((await h.as(h.users.ic).patch(url, { label: "x".repeat(41) })).status).toBe(400);
    expect((await h.as(h.users.ic).patch(url, {})).status).toBe(400);
    expect((await h.as(h.users.ic).patch(`/api/incidents/${inc.publicId}/responders/${h.users.b.id}`, { label: "Ops" })).status).toBe(404);
  });
  it("TC-30 add, remove and label each publish their event", async () => {
    const inc = await declare(h);
    const base = `/api/incidents/${inc.publicId}/responders`;
    await h.as(h.users.ic).post(base, { userId: h.users.a.id, label: "Ops" });
    await h.as(h.users.ic).patch(`${base}/${h.users.a.id}`, { label: "Comms" });
    await h.as(h.users.ic).delete(`${base}/${h.users.a.id}`);
    expect(events().map((e) => e.eventType)).toEqual(["incident.responder_added", "incident.responder_label_changed", "incident.responder_removed"]);
    expect((events()[1]!.payload as any).payload).toMatchObject({ userId: h.users.a.id, before: "Ops", after: "Comms" });
  });
});

describe("inactive IC (TC-17..19)", () => {
  it("TC-17/18/19 flagged inactive; only an Admin reassigns; nothing is automatic", async () => {
    const inc = await declare(h);
    await h.store.updateUser(h.users.ic.id, { status: "deactivated" }, new Date(h.now.t));
    h.now.t += 3_600_000;
    expect((await people(inc.publicId)).body.commander).toMatchObject({ user: { id: h.users.ic.id }, active: false });
    expect((await handoff(h, h.users.a, inc.publicId, h.users.a, h.users.ic)).status).toBe(403);
    expect((await people(inc.publicId)).body.commander.user.id).toBe(h.users.ic.id);
    expect((await handoff(h, h.users.admin, inc.publicId, h.users.a, h.users.ic)).status).toBe(200);
    expect((await people(inc.publicId)).body.commander).toMatchObject({ user: { id: h.users.a.id }, active: true });
  });
});

describe("rollback (TC-20)", () => {
  it("a failure after setCommander rolls back everything: one IC, no row, no event", async () => {
    let boom = false;
    const failing = await rolesHarness((s): RolesStore => new Proxy(s, {
      get(t, p, r) {
        if (p === "transaction") return (fn: (tx: RolesStore) => Promise<unknown>) => t.transaction((tx) => fn(new Proxy(tx, {
          get(tt, pp, rr) {
            if (pp === "insertRoleChange" && boom) return async () => { throw new Error("db down"); };
            const v = Reflect.get(tt, pp, rr);
            return typeof v === "function" ? v.bind(tt) : v;
          },
        })));
        const v = Reflect.get(t, p, r);
        return typeof v === "function" ? v.bind(t) : v;
      },
    }));
    const inc = await declare(failing);
    boom = true;
    const res = await handoff(failing, failing.users.ic, inc.publicId, failing.users.a, failing.users.ic);
    expect(res.status).toBe(500);
    boom = false;
    const cur = (await failing.as(failing.users.admin).get(`/api/incidents/${inc.publicId}/people`)).body;
    expect(cur.commander.user.id).toBe(failing.users.ic.id);
    expect(cur.responders).toEqual([]);
    expect(failing.rs.responderRows).toHaveLength(0);
    expect(failing.ls.outboxRows.filter((r) => r.eventType.startsWith("incident.commander"))).toHaveLength(0);
  });
});

describe("archived and resolved (TC-25, 26)", () => {
  it("TC-25 every write on an archived incident is 422; reads still work", async () => {
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id });
    const s = await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/status`, { version: inc.version, status: "resolved", resolutionSummary: "fixed" });
    expect((await h.as(h.users.admin).post(`/api/incidents/${inc.publicId}/archive`, { version: s.body.version })).status).toBe(200);
    const base = `/api/incidents/${inc.publicId}`;
    const writes = [
      handoff(h, h.users.admin, inc.publicId, h.users.b, h.users.ic),
      h.as(h.users.admin).post(`${base}/responders`, { userId: h.users.b.id }),
      h.as(h.users.admin).patch(`${base}/responders/${h.users.a.id}`, { label: "x" }),
      h.as(h.users.admin).delete(`${base}/responders/${h.users.a.id}`),
    ];
    for (const r of await Promise.all(writes)) { expect(r.status).toBe(422); expect(r.body.code).toBe("incident_archived"); }
    const read = await people(inc.publicId);
    expect(read.status).toBe(200);
    expect(read.body.archived).toBe(true);
  });
  it("TC-26 resolved incidents still accept handoff and add responder", async () => {
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/status`, { version: inc.version, status: "resolved", resolutionSummary: "fixed" });
    expect((await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id })).status).toBe(201);
    expect((await handoff(h, h.users.ic, inc.publicId, h.users.b, h.users.ic)).status).toBe(200);
  });
});

describe("audit and events (TC-28, 29)", () => {
  it("TC-28 every role_change row carries the acting user; history is readable by Responder, not Stakeholder", async () => {
    const inc = await declare(h);
    await h.as(h.users.ic).post(`/api/incidents/${inc.publicId}/responders`, { userId: h.users.a.id, label: "Ops" });
    await handoff(h, h.users.admin, inc.publicId, h.users.b, h.users.ic);
    expect(h.rs.changeRows.map((c) => c.actorId)).toEqual([h.users.ic.id, h.users.admin.id]);
    const res = await h.as(h.users.a).get(`/api/incidents/${inc.publicId}/people/changes`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: any) => [i.type, i.actor.displayName, i.subject.displayName])).toEqual([
      ["responder_added", "Ivy", "Dana"], ["commander_changed", "Ada", "Bo"],
    ]);
    expect((await h.as(h.users.stakeholder).get(`/api/incidents/${inc.publicId}/people/changes`)).status).toBe(403);
  });
  it("TC-29 a failing consumer never fails the handoff; the event is delivered after recovery, in order", async () => {
    const inc = await declare(h);
    expect((await handoff(h, h.users.ic, inc.publicId, h.users.a, h.users.ic)).status).toBe(200);
    let up = false;
    const got: string[] = [];
    const handler = async (e: IncidentEvent) => { if (!up) throw new Error("slack down"); got.push(e.type); };
    await deliverPending(h.ls, handler, () => new Date(h.now.t));
    expect(got).toEqual([]);
    up = true;
    h.now.t += 10 * 60_000;
    await deliverPending(h.ls, handler, () => new Date(h.now.t));
    await deliverPending(h.ls, handler, () => new Date(h.now.t));
    expect(got).toEqual(["incident.declared", "incident.commander_changed"]);
  });
  it("logs one structured line per write with incident, actor and action", async () => {
    const inc = await declare(h);
    await handoff(h, h.users.ic, inc.publicId, h.users.a, h.users.ic);
    const line = h.logs.map((l) => JSON.parse(l)).find((l) => l.e === "role_write");
    expect(line.f).toMatchObject({ publicId: inc.publicId, actor: h.users.ic.id, action: "change_commander", outcome: "ok" });
    expect(h.deps.metrics.snapshot()).toMatchObject({ handoffs: 1, writes: 1 });
  });
});
