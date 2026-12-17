import request from "supertest";
import { describe, expect, it } from "vitest";
import { declare, timelineHarness } from "./helpers.js";

const setup = async () => {
  const h = await timelineHarness();
  const inc = await declare(h);
  const base = `/api/incidents/${inc.publicId}`;
  return { h, inc, base, ic: h.as(h.users.ic), omar: h.as(h.users.other) };
};
const MIN = 60_000;

describe("notes (TC-9..14)", () => {
  it("TC-9: a Responder adds a note attributed to them", async () => {
    const { h, base, ic } = await setup();
    const r = await ic.post(`${base}/timeline/notes`, { body: "restarted pod" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ kind: "note", body: "restarted pod", actor: { id: h.users.ic.id, displayName: "Ivy" }, correctedBy: [] });
    expect(r.body.occurredAt).toBe(r.body.recordedAt);
    expect(r.body.occurredAt).toBe(new Date(h.now.t).toISOString());
  });

  it("TC-10 / TC-34: a backdated note appears in its true place; ties break by seq (S2)", async () => {
    const { h, base, ic } = await setup();
    h.advance(30 * MIN);
    const now = h.now.t;
    const a = await ic.post(`${base}/timeline/notes`, { body: "now-note" });
    const b = await ic.post(`${base}/timeline/notes`, { body: "ten minutes ago", occurredAt: new Date(now - 10 * MIN).toISOString() });
    const c = await ic.post(`${base}/timeline/notes`, { body: "tie 1", occurredAt: new Date(now - 10 * MIN).toISOString() });
    expect([a, b, c].map((r) => r.status)).toEqual([201, 201, 201]);
    expect(b.body.recordedAt).toBe(new Date(now).toISOString());
    const items = (await ic.get(`${base}/timeline`)).body.items.map((i: { body: string }) => i.body);
    expect(items).toEqual(["ten minutes ago", "tie 1", "now-note"]);
  });

  it("TC-11/12: future time and time before declaration give 422 and store nothing (S3)", async () => {
    const { h, base, ic } = await setup();
    const n = h.ts.all().length;
    const fut = await ic.post(`${base}/timeline/notes`, { body: "x", occurredAt: new Date(h.now.t + 60 * MIN).toISOString() });
    expect(fut.status).toBe(422);
    expect(fut.body.fields.occurredAt).toBeTruthy();
    const before = await ic.post(`${base}/timeline/notes`, { body: "x", occurredAt: new Date(h.now.t - 5 * MIN).toISOString() });
    expect(before.status).toBe(422);
    expect(h.ts.all().length).toBe(n);
    // Skew: up to 60 s ahead is tolerated.
    expect((await ic.post(`${base}/timeline/notes`, { body: "ok", occurredAt: new Date(h.now.t + 30_000).toISOString() })).status).toBe(201);
  });

  it("TC-13: body validation (empty, whitespace, 4001, bad date)", async () => {
    const { base, ic } = await setup();
    for (const body of ["", "   \n ", "x".repeat(4001)]) {
      expect((await ic.post(`${base}/timeline/notes`, { body })).status).toBe(400);
    }
    expect((await ic.post(`${base}/timeline/notes`, { body: "x".repeat(4000) })).status).toBe(201);
    expect((await ic.post(`${base}/timeline/notes`, { body: "ok", occurredAt: "yesterday" })).status).toBe(400);
    expect((await ic.post(`${base}/timeline/notes`, {})).status).toBe(400);
  });

  it("unknown incident is 404; a malformed id is 400", async () => {
    const { ic } = await setup();
    expect((await ic.post("/api/incidents/INC-999/timeline/notes", { body: "x" })).status).toBe(404);
    expect((await ic.get("/api/incidents/bad/timeline")).status).toBe(400);
  });
});

describe("corrections (TC-15..17)", () => {
  it("TC-15: a correction is a new entry; the original is unchanged and shows 'corrected by' (S4)", async () => {
    const { h, base, ic } = await setup();
    const note = (await ic.post(`${base}/timeline/notes`, { body: "restarted payments-2" })).body;
    h.advance(MIN);
    const corr = await ic.post(`${base}/timeline/${note.id}/corrections`, { body: "it was payments-3" });
    expect(corr.status).toBe(201);
    expect(corr.body).toMatchObject({ kind: "correction", correctsEntryId: note.id });
    const items = (await ic.get(`${base}/timeline`)).body.items;
    const orig = items.find((i: { id: string }) => i.id === note.id);
    expect(orig.body).toBe("restarted payments-2");
    expect(orig.correctedBy).toEqual([corr.body.id]);
    expect(h.ts.all().filter((e) => e.id === note.id)).toHaveLength(1);
  });

  it("TC-16: system entries can be corrected too (A-4)", async () => {
    const { h, base, ic } = await setup();
    await h.pump();
    const sys = (await ic.get(`${base}/timeline`)).body.items[0];
    expect(sys.kind).toBe("system");
    expect((await ic.post(`${base}/timeline/${sys.id}/corrections`, { body: "wrong severity wording" })).status).toBe(201);
  });

  it("TC-17: unknown or other-incident targets give 404 and the same answer for both", async () => {
    const { h, base, ic } = await setup();
    const other = await declare(h, { title: "Other incident" });
    const foreign = (await ic.post(`/api/incidents/${other.publicId}/timeline/notes`, { body: "elsewhere" })).body;
    const a = await ic.post(`${base}/timeline/${foreign.id}/corrections`, { body: "x" });
    const b = await ic.post(`${base}/timeline/00000000-0000-4000-8000-000000000000/corrections`, { body: "x" });
    expect([a.status, b.status]).toEqual([404, 404]);
    expect(a.body).toEqual(b.body);
    expect((await ic.post(`${base}/timeline/not-a-uuid/corrections`, { body: "x" })).status).toBe(400);
  });
});

describe("no edit/delete (TC-1) and archived/resolved (TC-38, 39)", () => {
  it("TC-1: PUT/PATCH/DELETE on entries do not exist", async () => {
    const { h, base, ic } = await setup();
    const note = (await ic.post(`${base}/timeline/notes`, { body: "n" })).body;
    for (const m of ["put", "patch", "delete"] as const) {
      for (const p of [`${base}/timeline/${note.id}`, `${base}/timeline`, `${base}/timeline/notes`, `${base}/updates`]) {
        const r = await (h.as(h.users.admin) as any)[m](p, {});
        expect([404, 405]).toContain(r.status);
      }
    }
    expect(h.ts.all().find((e) => e.id === note.id)!.body).toBe("n");
  });

  it("TC-38: archived incidents reject notes and updates with 422", async () => {
    const { h, inc, base, ic } = await setup();
    const admin = h.as(h.users.admin);
    let v = (await ic.post(`${base.replace("/timeline", "")}/status`, { version: inc.version, status: "resolved", resolutionSummary: "done" })).body.version;
    expect((await admin.post(`${base}/archive`, { version: v })).status).toBe(200);
    for (const [p, b] of [[`${base}/timeline/notes`, { body: "x" }], [`${base}/updates`, { message: "x" }]] as const) {
      const r = await ic.post(p, b);
      expect(r.status).toBe(422);
      expect(r.body.code).toBe("archived");
    }
    // Reads still work.
    expect((await ic.get(`${base}/timeline`)).status).toBe(200);
    void v;
  });

  it("TC-39: a Resolved incident still accepts notes and updates", async () => {
    const { inc, base, ic } = await setup();
    await ic.post(`${base}/status`, { version: inc.version, status: "resolved", resolutionSummary: "done" });
    expect((await ic.post(`${base}/timeline/notes`, { body: "post-incident note" })).status).toBe(201);
    expect((await ic.post(`${base}/updates`, { message: "All clear" })).status).toBe(201);
  });
});

describe("reading and polling (TC-37, paging)", () => {
  it("TC-37: polling by seq returns a backdated entry inserted between polls", async () => {
    const { h, base, ic } = await setup();
    h.advance(30 * MIN);
    await ic.post(`${base}/timeline/notes`, { body: "first" });
    const p1 = (await ic.get(`${base}/timeline`)).body;
    await ic.post(`${base}/timeline/notes`, { body: "backdated", occurredAt: new Date(h.now.t - 20 * MIN).toISOString() });
    const p2 = (await ic.get(`${base}/timeline?since=${p1.maxSeq}`)).body;
    expect(p2.items.map((i: { body: string }) => i.body)).toEqual(["backdated"]);
    expect(p2.maxSeq).toBeGreaterThan(p1.maxSeq);
    expect((await ic.get(`${base}/timeline?since=${p2.maxSeq}`)).body.items).toEqual([]);
  });

  it("pages with an opaque cursor in (occurred_at, seq) order, no gaps or repeats", async () => {
    const { h, base, ic } = await setup();
    h.advance(30 * MIN);
    for (let i = 0; i < 5; i++) await ic.post(`${base}/timeline/notes`, { body: `n${i}`, occurredAt: new Date(h.now.t - i * MIN).toISOString() });
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r: request.Response = await ic.get(`${base}/timeline?limit=2${cursor ? `&cursor=${cursor}` : ""}`);
      seen.push(...r.body.items.map((i: { body: string }) => i.body));
      cursor = r.body.nextCursor; pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual(["n4", "n3", "n2", "n1", "n0"]);
    expect((await ic.get(`${base}/timeline?cursor=garbage`)).status).toBe(400);
    expect((await ic.get(`${base}/timeline?limit=201`)).status).toBe(400);
  });
});
