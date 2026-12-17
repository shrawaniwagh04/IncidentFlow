import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "./errors.js";
import type { Runtime } from "./runtime.js";

export const SESSION_COOKIE = "if_session";
export const CSRF_COOKIE = "if_csrf";
export const TX_COOKIE = "if_login_tx";
export const CSRF_HEADER = "x-csrf-token";

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip bad cookie */ }
  }
  return out;
}

export function setCookie(
  res: Response, rt: Runtime, name: string, value: string,
  o: { maxAgeMs?: number; httpOnly?: boolean; path?: string } = {},
) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${o.path ?? "/"}`, "SameSite=Lax"];
  if (o.httpOnly !== false) parts.push("HttpOnly");
  if (rt.config.cookieSecure) parts.push("Secure");
  if (o.maxAgeMs !== undefined) parts.push(`Max-Age=${Math.floor(o.maxAgeMs / 1000)}`);
  res.append("Set-Cookie", parts.join("; "));
}

export const clearCookie = (res: Response, rt: Runtime, name: string, httpOnly = true) =>
  setCookie(res, rt, name, "", { maxAgeMs: 0, httpOnly });

// Signed login transaction cookie (state / nonce / PKCE verifier) so the callback can verify it.
export function sign(rt: Runtime, payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", rt.config.cookieSecret).update(body).digest("base64url");
  return `${body}.${mac}`;
}
export function unsign<T>(rt: Runtime, value: string | undefined): T | null {
  if (!value) return null;
  const [body, mac] = value.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", rt.config.cookieSecret).update(body).digest("base64url");
  const a = Buffer.from(mac), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString()) as T; } catch { return null; }
}

export const newCsrfToken = () => randomBytes(24).toString("base64url");

/** Double-submit CSRF check for cookie-authenticated, state-changing calls (REQ-14). */
export function csrfOk(req: Request): boolean {
  const cookie = parseCookies(req.headers.cookie)[CSRF_COOKIE];
  const header = req.header(CSRF_HEADER);
  if (!cookie || !header) return false;
  const a = Buffer.from(cookie), b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function securityHeaders(rt: () => Runtime | undefined): RequestHandler {
  return (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    if (rt()?.config.cookieSecure) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    next();
  };
}

/** Fixed-window in-memory limiter per key (single instance in v1). */
export function rateLimit(opts: { limit: number; windowMs: number; now?: () => number }): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const now = opts.now ?? Date.now;
  return (req, _res, next) => {
    const t = now();
    const key = req.ip ?? "unknown";
    let h = hits.get(key);
    if (!h || t >= h.resetAt) { h = { count: 0, resetAt: t + opts.windowMs }; hits.set(key, h); }
    if (++h.count > opts.limit) return next(new AppError(429, "rate_limited", "Too many attempts. Try again in a minute."));
    if (hits.size > 10_000) for (const [k, v] of hits) if (t >= v.resetAt) hits.delete(k);
    next();
  };
}

export function errorHandler(rt: () => Runtime | undefined) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ code: err.code, message: err.message, ...(err.fields ? { fields: err.fields } : {}) });
      return;
    }
    const issues = (err as { issues?: { path: (string | number)[]; message: string }[] })?.issues;
    if (Array.isArray(issues)) {
      const fields: Record<string, string> = {};
      for (const i of issues) fields[i.path.join(".") || "body"] = i.message;
      res.status(400).json({ code: "validation_failed", message: "Some fields are invalid.", fields });
      return;
    }
    if ((err as { type?: string })?.type === "entity.parse.failed") {
      res.status(400).json({ code: "bad_request", message: "Malformed JSON." });
      return;
    }
    rt()?.log("unhandled_error", { message: err instanceof Error ? err.message : "unknown" });
    res.status(500).json({ code: "internal_error", message: "Something went wrong." });
  };
}
