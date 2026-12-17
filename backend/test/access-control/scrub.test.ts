import { describe, expect, it } from "vitest";
import { createLogger, scrub } from "../../src/modules/access-control/scrub.js";

describe("log scrubber (T-24, TC-28)", () => {
  it("redacts sensitive keys and known secret values", () => {
    const out = scrub({ user: "u1", authorization: "Bearer abc", nested: { client_secret: "zzz", msg: "token is hunter2-secret ok" } }, ["hunter2-secret"]) as any;
    expect(out.user).toBe("u1");
    expect(out.authorization).toBe("[redacted]");
    expect(out.nested.client_secret).toBe("[redacted]");
    expect(out.nested.msg).not.toContain("hunter2-secret");
  });

  it("never writes secrets to the sink", () => {
    const lines: string[] = [];
    createLogger(["my-client-secret"], (l) => lines.push(l))("login", { detail: "used my-client-secret here", cookie: "if_session=abc" });
    expect(lines.join()).not.toContain("my-client-secret");
    expect(lines.join()).not.toContain("if_session=abc");
  });
});
