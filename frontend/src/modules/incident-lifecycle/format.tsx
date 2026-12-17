/** Timestamps are UTC ISO-8601 from the API (REQ-14). Show the viewer's local time with UTC on hover. */
export function formatLocal(iso: string, tz?: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", ...(tz ? { timeZone: tz } : {}) }).format(new Date(iso));
}

export function Time({ iso }: { iso: string }) {
  return <time dateTime={iso} title={`${iso.replace(/\.\d+Z$/, "Z")} (UTC)`}>{formatLocal(iso)}</time>;
}
