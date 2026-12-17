/** Search helpers shared by both stores so the SQL and in-memory behaviour cannot drift. */

/** `INC-123`, `inc-123` or `123` (case-insensitive) means "this incident id". */
export function parseIdQuery(q: string): string | null {
  const m = /^(?:inc-)?(\d{1,9})$/i.exec(q.trim());
  return m ? `INC-${Number(m[1])}` : null;
}

/** Escapes LIKE wildcards so user text is matched literally (the value is also always a bound parameter). */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
