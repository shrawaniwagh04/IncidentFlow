import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatAge, RelativeTime } from "./components";
import { LiveRegionProvider, useAnnounce } from "./LiveRegion";
import { DEFAULT_SORT, emptyQuery, filterCount, parseQuery, toParams } from "./listQuery";
import { MAX_BACKOFF_MS, nextDelay, RefreshController } from "./refresh";

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("nextDelay (REQ-9)", () => {
  it("is 10 s ± 2 s when healthy and 20, 40, 60, 60 s after failures", () => {
    expect(nextDelay(0, () => 0)).toBe(8000);
    expect(nextDelay(0, () => 0.5)).toBe(10_000);
    expect(nextDelay(0, () => 1)).toBe(12_000);
    expect([1, 2, 3, 4, 9].map((n) => nextDelay(n))).toEqual([20_000, 40_000, MAX_BACKOFF_MS, MAX_BACKOFF_MS, MAX_BACKOFF_MS]);
  });
});

describe("RefreshController", () => {
  let hidden = false;
  beforeEach(() => { vi.useFakeTimers(); hidden = false; });
  const make = (tick: () => Promise<void>, onFailure?: () => void) =>
    new RefreshController({ tick, onFailure, random: () => 0.5, isHidden: () => hidden });

  it("polls every 10 s and stops cleanly", async () => {
    const tick = vi.fn(async () => undefined);
    const c = make(tick);
    c.start();
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tick).toHaveBeenCalledTimes(2);
    c.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it("TC-23 makes no poll while hidden and polls at once when shown", async () => {
    const tick = vi.fn(async () => undefined);
    const c = make(tick);
    c.start();
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tick).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(tick).toHaveBeenCalledTimes(1);
    c.stop();
  });

  it("TC-27 backs off 20, 40, 60, 60 s after failures and recovers to the normal rhythm", async () => {
    let fail = true;
    const tick = vi.fn(async () => { if (fail) throw new Error("offline"); });
    const onFailure = vi.fn();
    const c = make(tick, onFailure);
    c.start(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(tick).toHaveBeenCalledTimes(1);
    for (const [wait, calls] of [[19_999, 1], [1, 2], [39_999, 2], [1, 3], [59_999, 3], [1, 4]] as const) {
      await vi.advanceTimersByTimeAsync(wait);
      expect(tick).toHaveBeenCalledTimes(calls);
    }
    expect(onFailure).toHaveBeenCalledTimes(4);
    fail = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(c.failures).toBe(0);
    const n = tick.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tick).toHaveBeenCalledTimes(n + 1);
    c.stop();
  });

  it("never runs two polls at once and refreshNow() works for the user's own change", async () => {
    let release!: () => void;
    const tick = vi.fn(() => new Promise<void>((r) => { release = r; }));
    const c = make(tick);
    c.start(true);
    await c.refreshNow();
    expect(tick).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    c.stop();
  });

  it("polls at once when the browser comes back online", async () => {
    const tick = vi.fn(async () => undefined);
    const c = make(tick);
    c.start();
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(tick).toHaveBeenCalledTimes(1);
    c.stop();
  });
});

describe("time display (REQ-14, TC-39)", () => {
  it("formats ages", () => {
    expect([0, 59_000, 12 * 60_000, 135 * 60_000, (3 * 24 + 4) * 3_600_000].map(formatAge)).toEqual(["<1m", "<1m", "12m", "2h 15m", "3d 4h"]);
  });
  it("renders the relative age with the UTC instant on hover", () => {
    render(<RelativeTime iso="2026-12-17T09:00:00.000Z" now={Date.parse("2026-12-17T11:15:00.000Z")} />);
    const t = document.querySelector("time")!;
    expect(t.textContent).toBe("2h 15m");
    expect(t.getAttribute("datetime")).toBe("2026-12-17T09:00:00.000Z");
    expect(t.getAttribute("title")).toBe("2026-12-17T09:00:00Z (UTC)");
  });
});

describe("LiveRegion (REQ-10, TC-28)", () => {
  function Fire({ messages }: { messages: string[] }) {
    const announce = useAnnounce();
    return <button onClick={() => messages.forEach(announce)}>fire</button>;
  }
  it("batches announcements into one polite region and never uses assertive", async () => {
    vi.useFakeTimers();
    render(<LiveRegionProvider><Fire messages={["INC-7 status is now Mitigating", "INC-7 status is now Mitigating", "INC-8 severity is now SEV1"]} /></LiveRegionProvider>);
    act(() => { screen.getByText("fire").click(); });
    expect(screen.getByTestId("live-region").textContent).toBe("");
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(screen.getByTestId("live-region").textContent).toBe("INC-7 status is now Mitigating. INC-8 severity is now SEV1");
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(1);
    expect(document.querySelector("[aria-live]")!.getAttribute("aria-live")).toBe("polite");
    expect(document.querySelector('[aria-live="assertive"], [role="alert"]')).toBeNull();
  });
});

describe("list URL state (TC-13, REQ-5)", () => {
  it("round-trips every field and omits defaults", () => {
    const q = { ...emptyQuery(), status: ["resolved", "monitoring"] as never, severity: ["SEV1"] as never, service: [2, 5], ic: "me", from: "2026-11-17", to: "2026-12-17", q: "timeout", sort: "-severity", page: 3, includeArchived: true };
    const url = toParams(q);
    expect(url.toString()).toContain("status=resolved%2Cmonitoring");
    expect(parseQuery(new URLSearchParams(url.toString()))).toEqual(q);
    expect(toParams(emptyQuery()).toString()).toBe("");
    expect(parseQuery(new URLSearchParams(""))).toEqual(emptyQuery());
  });
  it("drops invalid values instead of passing them on", () => {
    const q = parseQuery(new URLSearchParams("status=bogus,resolved&severity=SEV9&service=x,3&from=yesterday&sort=title&page=-2&q=" + "x".repeat(200)));
    expect(q).toMatchObject({ status: ["resolved"], severity: [], service: [3], from: "", sort: DEFAULT_SORT, page: 1 });
    expect(q.q).toHaveLength(100);
  });
  it("counts filters, not sort or page", () => {
    expect(filterCount({ ...emptyQuery(), status: ["resolved"] as never, q: " x ", page: 4, sort: "severity" })).toBe(2);
  });
});
