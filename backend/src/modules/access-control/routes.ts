import type { Application, Request, Response } from "express";
import { z } from "zod";
import { writeAudit } from "./audit.js";
import { AppError, GENERIC_DENIAL, notFound } from "./errors.js";
import { authenticated, getCurrentUser, getRequestContext, guard } from "./guard.js";
import {
  CSRF_COOKIE, SESSION_COOKIE, TX_COOKIE, clearCookie, newCsrfToken, parseCookies, rateLimit, setCookie, sign, unsign,
} from "./http.js";
import { getUser, lookupUsers, runtime } from "./identity.js";
import { IdpUnavailableError, IdpValidationError, safeReturnTo, type LoginTx } from "./idp.js";
import { completeLogin } from "./loginService.js";
import type { Runtime } from "./runtime.js";
import { inviteUser, updateUser } from "./userService.js";
import { AUDIT_TYPES, ROLES, type Rule, type User } from "./types.js";

const PREFIX = "/api";
const ADMIN: Rule = { roles: ["admin"], noPrincipal: true };
const rtOf = (req: Request) => (req.app.locals.accessControl as Runtime | undefined) ?? runtime();
const wantsHtml = (req: Request) => (req.header("accept") ?? "").includes("text/html");

const userDto = (u: User) => ({
  id: u.id, email: u.email, displayName: u.displayName, role: u.role, status: u.status,
  lastLoginAt: u.lastLoginAt?.toISOString() ?? null, version: u.version, inviteEmailStatus: u.inviteEmailStatus,
});

const emailSchema = z.email().max(254);
const inviteBody = z.object({
  email: emailSchema, role: z.enum(ROLES), displayName: z.string().trim().min(1).max(100).optional(),
});
const patchBody = z.object({
  version: z.number().int().positive(),
  role: z.enum(ROLES).optional(),
  status: z.enum(["active", "deactivated"]).optional(),
});
const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};

/**
 * Registers the module's routes straight on the app (full paths) so the route-coverage test can see every guard.
 * `limiter` throttles the unauthenticated auth endpoints per IP (REQ-14).
 */
export function registerRoutes(app: Application, opts: { authRateLimit?: { limit: number; windowMs: number } } = {}) {
  const limiter = rateLimit(opts.authRateLimit ?? { limit: 20, windowMs: 60_000 });
  const pub = guard({ public: true });

  // ---- SSO ----
  app.get(`${PREFIX}/auth/login`, pub, limiter, async (req, res, next) => {
    const rt = rtOf(req);
    try {
      if (!rt.idp) throw new AppError(503, "sso_disabled", "Single sign-on is not configured.");
      const { url, tx } = await rt.idp.start(safeReturnTo(req.query.returnTo));
      setCookie(res, rt, TX_COOKIE, sign(rt, tx), { maxAgeMs: 10 * 60_000, path: `${PREFIX}/auth` });
      res.redirect(302, url);
    } catch (e) {
      if (e instanceof IdpUnavailableError) return failLogin(req, res, rt, "idp_unavailable", 503);
      next(e);
    }
  });

  app.get(`${PREFIX}/auth/callback`, pub, limiter, async (req, res, next) => {
    const rt = rtOf(req);
    try {
      const tx = unsign<LoginTx>(rt, parseCookies(req.headers.cookie)[TX_COOKIE]);
      clearCookie(res, rt, TX_COOKIE); // single use: a replayed callback has no transaction
      const url = new URL(req.originalUrl, "http://localhost");
      if (!rt.idp) throw new AppError(503, "sso_disabled", "Single sign-on is not configured.");
      if (!tx || tx.exp < rt.clock().getTime() || url.searchParams.get("state") !== tx.state) {
        return failLogin(req, res, rt, "invalid_login", 400, "invalid_state");
      }
      let identity;
      try {
        identity = await rt.idp.complete(url, tx);
      } catch (e) {
        if (e instanceof IdpUnavailableError) return failLogin(req, res, rt, "idp_unavailable", 503, "idp_unavailable");
        if (e instanceof IdpValidationError) return failLogin(req, res, rt, "invalid_login", 400, "validation_failed");
        throw e;
      }
      const result = await completeLogin(rt, identity);
      if (!result.ok) {
        // One generic denial for every reason (R-C2, decided 2026-12-17); the reason is in auth_audit only.
        if (wantsHtml(req)) return res.redirect(302, `${rt.config.appBaseUrl}/login?error=denied`);
        return res.status(403).json({ code: "access_denied", message: GENERIC_DENIAL });
      }
      setCookie(res, rt, SESSION_COOKIE, result.token, { maxAgeMs: result.maxAgeMs });
      setCookie(res, rt, CSRF_COOKIE, newCsrfToken(), { maxAgeMs: result.maxAgeMs, httpOnly: false });
      const dest = `${rt.config.appBaseUrl}${safeReturnTo(tx.returnTo)}`;
      if (wantsHtml(req)) return res.redirect(302, dest);
      res.json({ ok: true, returnTo: safeReturnTo(tx.returnTo) });
    } catch (e) {
      next(e);
    }
  });

  app.post(`${PREFIX}/auth/logout`, authenticated(), async (req, res, next) => {
    const rt = rtOf(req);
    try {
      const ctx = getRequestContext();
      if (ctx.sessionHash) await rt.store.revokeSession(ctx.sessionHash, rt.clock());
      await writeAudit(rt.store, rt.clock(), { type: "logout", actorId: ctx.user.id, subjectEmail: ctx.user.email, via: ctx.via });
      clearCookie(res, rt, SESSION_COOKIE);
      clearCookie(res, rt, CSRF_COOKIE, false);
      res.status(204).end();
    } catch (e) { next(e); }
  });

  app.get(`${PREFIX}/me`, authenticated(), (req, res) => {
    const rt = rtOf(req);
    const u = getCurrentUser();
    if (!parseCookies(req.headers.cookie)[CSRF_COOKIE] && getRequestContext().kind === "session") {
      setCookie(res, rt, CSRF_COOKIE, newCsrfToken(), { maxAgeMs: rt.config.sessionAbsoluteMs, httpOnly: false });
    }
    res.json({ id: u.id, email: u.email, displayName: u.displayName, role: u.role });
  });

  // ---- User admin (Admin only; never reachable through a service principal) ----
  app.get(`${PREFIX}/users`, guard(ADMIN), async (req, res, next) => {
    try {
      const q = z.object({
        q: z.string().trim().max(100).optional(), role: z.enum(ROLES).optional(),
        status: z.enum(["invited", "active", "deactivated"]).optional(), ...pageQuery,
      }).parse(req.query);
      const { items, total } = await rtOf(req).store.listUsers(q);
      res.json({ items: items.map(userDto), total, page: q.page, pageSize: q.pageSize });
    } catch (e) { next(e); }
  });

  app.post(`${PREFIX}/users`, guard(ADMIN), async (req, res, next) => {
    try {
      // `actorId` (or anything else) in the body is ignored: the actor is the session user (REQ-11).
      const body = inviteBody.parse(req.body);
      res.status(201).json(userDto(await inviteUser(rtOf(req), getCurrentUser(), body)));
    } catch (e) { next(e); }
  });

  // Registered before /users/:id so "lookup" and "audit" are not read as ids.
  app.get(`${PREFIX}/users/lookup`, authenticated(), async (req, res, next) => {
    try {
      const q = z.object({ q: z.string().trim().max(100).default(""), activeOnly: z.enum(["true", "false"]).default("true") }).parse(req.query);
      res.json({ items: await lookupUsers(q.q, { activeOnly: q.activeOnly === "true" }) });
    } catch (e) { next(e); }
  });

  app.get(`${PREFIX}/users/audit`, guard(ADMIN), async (req, res, next) => {
    try {
      const q = z.object({
        email: emailSchema.optional(), type: z.enum(AUDIT_TYPES).optional(), ...pageQuery,
      }).parse(req.query);
      const { items, total } = await rtOf(req).store.listAudit({
        userEmail: q.email?.toLowerCase(), type: q.type, page: q.page, pageSize: q.pageSize,
      });
      res.json({
        items: items.map((e) => ({ ...e, at: e.at.toISOString() })), total, page: q.page, pageSize: q.pageSize,
      });
    } catch (e) { next(e); }
  });

  app.get(`${PREFIX}/users/:id`, authenticated(), async (req, res, next) => {
    try {
      const id = z.uuid().safeParse(req.params.id);
      const u = id.success ? await getUser(id.data) : null;
      if (!u) throw notFound("User not found");
      res.json({ id: u.id, displayName: u.displayName, email: u.email, status: u.status });
    } catch (e) { next(e); }
  });

  app.patch(`${PREFIX}/users/:id`, guard(ADMIN), async (req, res, next) => {
    try {
      const id = z.uuid().safeParse(req.params.id);
      if (!id.success) throw notFound("User not found");
      const body = patchBody.parse(req.body);
      res.json(userDto(await updateUser(rtOf(req), getCurrentUser(), id.data, body)));
    } catch (e) { next(e); }
  });
}

async function failLogin(
  req: Request, res: Response, rt: Runtime, code: "idp_unavailable" | "invalid_login", status: number, reason?: string,
) {
  await writeAudit(rt.store, rt.clock(), { type: "login_error", detail: reason ?? code });
  if (wantsHtml(req)) return res.redirect(302, `${rt.config.appBaseUrl}/login?error=${code}`);
  const message = code === "idp_unavailable"
    ? `${rt.config.providerName} sign-in is unavailable right now. Try again in a moment.`
    : "The sign-in could not be verified. Start again.";
  res.status(status).json({ code, message });
}

