import { describe, expect, it } from "vitest";
import { esc, renderMarkdown } from "../../src/modules/incident-timeline/export.js";
import { declare, timelineHarness } from "./helpers.js";

describe("markdown escaping (TC-28)", () => {
  it("strips HTML and neutralises Markdown control characters", () => {
    expect(esc("<script>alert(1)</script>")).toBe("alert\\(1\\)");
    expect(esc("[x](javascript:alert(1))")).toBe("\\[x\\]\\(javascript:alert\\(1\\)\\)");
    expect(esc("`code` # head *b* _i_ | ~s~ > q")).toBe("\\`code\\` \\# head \\*b\\* \\_i\\_ \\| \\~s\\~ \\> q");
    expect(esc("a\\b")).toBe("a\\\\b");
  });
  it("keeps multi-line text inside its list item so a line can't start a heading or list", () => {
    expect(esc("one\n# two\n- three")).toBe("one\n  \\# two\n  - three");
  });
  it("golden output for hostile input", () => {
    const md = renderMarkdown(
      { publicId: "INC-9", title: "<b>Down</b> [x](http://e)", severity: "SEV1", status: "Mitigating", services: ["A|B"], declaredAt: new Date("2026-12-17T09:00:00Z"), resolvedAt: null },
      [{ seq: 1, kind: "note", occurredAt: new Date("2026-12-17T09:05:00Z"), recordedAt: new Date("2026-12-17T09:05:00Z"), actor: "Ivy", body: "<img src=x onerror=alert(1)>\n# pwned", correctsSeq: null, correctedBySeqs: [] }],
      [],
    );
    expect(md).toBe([
      "# INC\\-9: Down \\[x\\]\\(http://e\\)".replace("\\-", "-"), "",
      "- **Severity:** SEV1", "- **Status:** Mitigating", "- **Services:** A\\|B", "- **Declared:** 2026-12-17T09:00:00Z",
      "", "## Status updates", "", "No status updates.",
      "", "## Timeline", "",
      "- 2026-12-17T09:05:00Z — Ivy — Note: \n  \\# pwned [#1]", "",
    ].join("\n"));
  });
  it("TC-29: rendering twice is byte-identical", () => {
    const args: Parameters<typeof renderMarkdown> = [
      { publicId: "INC-1", title: "t", severity: "SEV2", status: "Resolved", services: ["a"], declaredAt: new Date(0), resolvedAt: new Date(5000) },
      [{ seq: 2, kind: "system", occurredAt: new Date(1000), recordedAt: new Date(1000), actor: "System", body: "x", correctsSeq: null, correctedBySeqs: [] }],
      [{ postedAt: new Date(2000), actor: "Ivy", status: "Mitigating", message: "m" }],
    ];
    expect(renderMarkdown(...args)).toBe(renderMarkdown(...args));
  });
});

describe("export endpoint (TC-27, TC-30)", () => {
  it("TC-27: header, updates, then timeline chronologically in UTC with corrections shown (S9)", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    const base = `/api/incidents/${inc.publicId}`;
    const ic = h.as(h.users.ic);
    await h.pump();
    h.advance(10 * 60_000);
    const note = (await ic.post(`${base}/timeline/notes`, { body: "restarted <b>payments-2</b>", occurredAt: new Date(h.now.t - 5 * 60_000).toISOString() })).body;
    await ic.post(`${base}/timeline/${note.id}/corrections`, { body: "it was payments-3" });
    await ic.post(`${base}/updates`, { message: "Fix [rolling](x) out" });

    const res = await ic.get(`${base}/export.md`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/markdown/);
    expect(res.headers["content-disposition"]).toBe("attachment; filename=INC-1-timeline.md");
    const md = res.text;
    expect(md).toContain("# INC-1: Checkout failing");
    expect(md).toContain("- **Services:** Payments");
    expect(md).toContain("- **Declared:** 2026-12-17T09:00:00Z");
    expect(md.indexOf("## Status updates")).toBeLessThan(md.indexOf("## Timeline"));
    expect(md).toContain("— Ivy — [Investigating] Fix");
    expect(md).toContain("Fix \\[rolling\\]\\(x\\) out");
    expect(md).toContain("restarted payments\\-2".replace("\\-", "-")); // HTML stripped
    expect(md).not.toContain("<b>");
    const lines = md.split("## Timeline")[1]!.split("\n").filter((l) => l.startsWith("- 2026"));
    const times = lines.map((l) => l.slice(2, 22));
    expect([...times].sort()).toEqual(times); // chronological
    expect(md).toMatch(/↳ corrected by #\d+/);
    expect(md).toMatch(/↳ correction of #\d+/);
    expect(md).toContain("(recorded 2026-12-17T09:10:00Z)"); // backdated note
    expect((await ic.get(`${base}/export.md`)).text).toBe(md); // deterministic
  });

  it("include= limits the parts; a bad value is 400", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    const base = `/api/incidents/${inc.publicId}/export.md`;
    const ic = h.as(h.users.ic);
    const u = await ic.get(`${base}?include=updates`);
    expect(u.text).toContain("## Status updates");
    expect(u.text).not.toContain("## Timeline");
    expect((await ic.get(`${base}?include=timeline`)).text).not.toContain("## Status updates");
    expect((await ic.get(`${base}?include=secrets`)).status).toBe(400);
    expect((await ic.get("/api/incidents/INC-404/export.md")).status).toBe(404);
  });

  it("TC-30: Stakeholder gets 403", async () => {
    const h = await timelineHarness();
    const inc = await declare(h);
    expect((await h.as(h.users.stakeholder).get(`/api/incidents/${inc.publicId}/export.md`)).status).toBe(403);
    expect((await h.as(h.users.admin).get(`/api/incidents/${inc.publicId}/export.md`)).status).toBe(200);
  });
});
