import { randomUUID } from "node:crypto";
import type { Store } from "./store.js";
import type { AuditType } from "./types.js";

export async function writeAudit(
  store: Store,
  at: Date,
  e: { type: AuditType; actorId?: string | null; subjectEmail?: string | null; before?: unknown; after?: unknown; detail?: string | null; via?: string | null },
) {
  await store.insertAudit({
    id: randomUUID(), at, type: e.type, actorId: e.actorId ?? null, subjectEmail: e.subjectEmail ?? null,
    before: e.before ?? null, after: e.after ?? null, detail: e.detail ?? null, via: e.via ?? null,
  });
}
