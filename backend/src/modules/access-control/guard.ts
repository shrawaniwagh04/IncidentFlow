import { AsyncLocalStorage } from "node:async_hooks";
import type { Application, NextFunction, Request, RequestHandler, Response } from "express";
import { AppError, forbidden, unauthenticated } from "./errors.js";
import { csrfOk, parseCookies, SESSION_COOKIE } from "./http.js";
import { runtime, toCurrentUser } from "./identity.js";
import { actAs } from "./principals.js";
import type { Runtime } from "./runtime.js";
import { validateSession } from "./sessions.js";
import { ANY_ROLE, type CurrentUser, type RequestContext, type Role, type Rule } from "./types.js";

const als = new AsyncLocalStorage<RequestContext>();

export function getRequestContext(): RequestContext {
  const c = als.getStore();
  if (!c) throw unauthenticated();
  return c;
}
/** The authenticated actor of the current request; never taken from the client (REQ-11). */
export const getCurrentUser = (): CurrentUser => getRequestContext().user;

export interface GuardHandler extends RequestHandler { __rule: Rule }

const rt = (req: Request): Runtime => (req.app.locals.accessControl as Runtime | undefined) ?? runtime();

async function authenticate(req: Request, run: Runtime, rule: Extract<Rule, { roles: readonly Role[] }>): Promise<RequestContext> {
  const principal = req.header("x-principal");
  const auth = req.header("authorization");
  if (principal || auth?.startsWith("Bearer ")) {
    // Service principal acting on behalf of a user (REQ-18). Never for admin routes.
    if (rule.noPrincipal) throw forbidden("This action cannot be performed on behalf of a user.");
    const userId = req.header("x-act-as-user");
    // A malformed id is just another refusal (and must never reach a uuid column).
    if (!principal || !auth || !userId || !UUID.test(userId)) throw unauthenticated();
    return actAs(run, principal, auth.slice(7), userId);
  }
  if (run.config.devIdentityStub) {
    const email = req.header("x-dev-user")?.toLowerCase();
    if (email) {
      const u = await run.store.findUserByEmail(email);
      if (u && u.status !== "deactivated") return { user: toCurrentUser(u), via: null, kind: "dev", sessionHash: null };
      throw unauthenticated();
    }
  }
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) throw unauthenticated();
  const s = await validateSession(run, token);
  if (!s) throw unauthenticated();
  return { user: toCurrentUser(s.user), via: null, kind: "session", sessionHash: s.idHash };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** The single enforcement point: authentication, CSRF, role check, actor injection (REQ-9, 11, 14). */
export function guard(rule: Rule): GuardHandler {
  const handler = (async (req: Request, res: Response, next: NextFunction) => {
    try {
      if ("public" in rule) return next();
      const ctx = await authenticate(req, rt(req), rule);
      if (ctx.kind === "session" && !SAFE.has(req.method) && !csrfOk(req)) {
        throw new AppError(403, "csrf", "Missing or invalid CSRF token.");
      }
      if (!rule.roles.includes(ctx.user.role)) {
        throw forbidden(`Your role is ${ctx.user.role}, which cannot do this.`);
      }
      (req as Request & { ctx?: RequestContext }).ctx = ctx;
      als.run(ctx, () => next());
    } catch (e) {
      next(e);
    }
  }) as GuardHandler;
  handler.__rule = rule;
  return handler;
}

/** For other modules: `router.post("/incidents", requireRole("admin","responder"), handler)`. */
export const requireRole = (...roles: Role[]) => guard({ roles });
export const authenticated = () => guard({ roles: ANY_ROLE });
export const publicRoute = () => guard({ public: true });

/** Lists every route and whether it has a guard; used by the deny-by-default coverage test (TC-22). */
export function listRoutes(app: Application): { method: string; path: string; rule: Rule | null }[] {
  const out: { method: string; path: string; rule: Rule | null }[] = [];
  const walk = (stack: any[], prefix: string) => {
    for (const layer of stack) {
      if (layer.route) {
        const g = layer.route.stack.map((l: any) => l.handle).find((h: any) => h?.__rule);
        for (const method of Object.keys(layer.route.methods)) {
          out.push({ method: method.toUpperCase(), path: prefix + layer.route.path, rule: g?.__rule ?? null });
        }
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack, prefix);
      }
    }
  };
  walk((app as any).router.stack, "");
  return out;
}

/** Unmatched paths get a plain 404 (e.g. there is no password route, TC-2). */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, "not_found", "Not found"));
};
