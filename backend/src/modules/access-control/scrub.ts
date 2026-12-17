// Log scrubber (REQ-13, TC-28): auth logs never carry tokens, assertions, codes or secrets.
const SENSITIVE_KEY = /secret|token|authorization|cookie|password|assertion|code|verifier|nonce|state|key|cert/i;

export function scrub(value: unknown, secrets: readonly string[] = [], depth = 0): unknown {
  if (depth > 5) return "[truncated]";
  if (typeof value === "string") {
    let s = value;
    for (const sec of secrets) if (sec && sec.length >= 6) s = s.split(sec).join("[redacted]");
    return s;
  }
  if (Array.isArray(value)) return value.map((v) => scrub(v, secrets, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE_KEY.test(k) ? "[redacted]" : scrub(v, secrets, depth + 1);
    return out;
  }
  return value;
}

export type Logger = (event: string, fields?: Record<string, unknown>) => void;

export function createLogger(secrets: readonly string[] = [], sink: (line: string) => void = (l) => console.log(l)): Logger {
  return (event, fields = {}) => {
    sink(JSON.stringify({ at: new Date().toISOString(), event, ...(scrub(fields, secrets) as object) }));
  };
}
