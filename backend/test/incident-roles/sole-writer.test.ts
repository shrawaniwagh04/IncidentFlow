import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../../src");
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
});
const rel = (p: string) => relative(SRC, p).replaceAll("\\", "/");

describe("TC-21 sole writer of incident.commander_id", () => {
  it("only the declare insert (lifecycle) and incident-roles write the column after declaration", () => {
    const sql: string[] = [];
    const setCalls: string[] = [];
    for (const f of files(SRC)) {
      const text = readFileSync(f, "utf8");
      if (/\.update\(\s*\{[^}]*commander_id/.test(text) || /SET\s+commander_id/i.test(text)) sql.push(rel(f));
      if (/\bsetCommander\(/.test(text)) setCalls.push(rel(f));
    }
    expect([...new Set(sql)]).toEqual(["modules/incident-roles/store.knex.ts"]);
    expect(setCalls.sort()).toEqual([
      "modules/incident-roles/service.ts", "modules/incident-roles/store.knex.ts", "modules/incident-roles/store.memory.ts", "modules/incident-roles/store.ts",
    ]);
  });
  it("lifecycle's update patch type cannot carry commanderId", () => {
    const types = readFileSync(join(SRC, "modules/incident-lifecycle/types.ts"), "utf8");
    const patch = types.match(/export type IncidentPatch = [\s\S]*?>;/)?.[0] ?? "";
    expect(patch).toContain("Pick<Incident");
    expect(patch).not.toMatch(/commander/i);
  });
});
