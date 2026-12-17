import { randomUUID } from "node:crypto";
import express, { type Express } from "express";
import request from "supertest";
import { MemoryEmailSender } from "../../src/modules/access-control/email.js";
import { notFoundHandler, errorHandler, publicRoute, registerAccessControl, securityHeaders } from "../../src/modules/access-control/index.js";
import {
  IdpUnavailableError, IdpValidationError, type IdpAdapter, type IdpIdentity, type LoginTx,
} from "../../src/modules/access-control/idp.js";
import type { Runtime } from "../../src/modules/access-control/runtime.js";
import { MemoryStore } from "../../src/modules/access-control/store.memory.js";
import type { Role, User, UserStatus } from "../../src/modules/access-control/types.js";

export class FakeIdp implements IdpAdapter {
  clock: () => number = Date.now;
  next: IdpIdentity | "validation" | "unavailable" = { subject: "s", email: "x@x.com", emailVerified: true, name: "X" };
  async start(returnTo: string) {
    const tx: LoginTx = { state: randomUUID(), nonce: randomUUID(), codeVerifier: randomUUID(), returnTo, exp: this.clock() + 600_000 };
    return { url: `https://idp.example/auth?state=${tx.state}`, tx };
  }
  async complete(): Promise<IdpIdentity> {
    if (this.next === "validation") throw new IdpValidationError("bad");
    if (this.next === "unavailable") throw new IdpUnavailableError("down");
    return this.next;
  }
}

export interface Harness {
  rt: Runtime; store: MemoryStore; idp: FakeIdp; email: MemoryEmailSender; app: Express; now: { t: number };
  secrets: Record<string, string>;
  logs: string[];
}

export function harness(opts: { cookieSecure?: boolean; extra?: (app: Express) => void; limit?: number } = {}): Harness {
  const store = new MemoryStore();
  const idp = new FakeIdp();
  const email = new MemoryEmailSender();
  const now = { t: Date.UTC(2026, 11, 17, 9, 0, 0) };
  idp.clock = () => now.t;
  const secrets: Record<string, string> = {};
  const logs: string[] = [];
  const rt: Runtime = {
    store, idp, email, clock: () => new Date(now.t), secrets: (r) => secrets[r], log: (e, f) => logs.push(JSON.stringify({ e, f })),
    config: {
      appBaseUrl: "http://app.test", cookieSecret: "c".repeat(40), cookieSecure: opts.cookieSecure ?? false,
      sessionIdleMs: 8 * 3_600_000, sessionAbsoluteMs: 24 * 3_600_000, devIdentityStub: false, providerName: "Google",
    },
  };
  const app = express();
  app.disable("x-powered-by");
  app.use(securityHeaders(() => rt));
  app.use(express.json());
  app.get("/health", publicRoute(), (_q, r) => { r.json({ status: "ok" }); });
  registerAccessControl(app, rt, { authRateLimit: { limit: opts.limit ?? 1000, windowMs: 60_000 } });
  opts.extra?.(app);
  app.use(notFoundHandler);
  app.use(errorHandler(() => rt));
  return { rt, store, idp, email, app, now, secrets, logs };
}

let n = 0;
export async function seedUser(h: Harness, p: { email?: string; role?: Role; status?: UserStatus; subject?: string | null; name?: string } = {}): Promise<User> {
  n++;
  const email = p.email ?? `user${n}@org.com`;
  return h.store.insertUser({
    id: randomUUID(), email, displayName: p.name ?? `User ${n}`, role: p.role ?? "responder",
    status: p.status ?? "active", idpSubject: p.subject === undefined ? `sub-${n}` : p.subject, invitedBy: null,
    createdAt: new Date(h.now.t), lastLoginAt: null, inviteEmailStatus: null,
  });
}

/** Minimal cookie-jar client that also sends the CSRF header on unsafe methods. */
export class Client {
  jar: Record<string, string> = {};
  constructor(private app: Express) {}
  private apply(res: request.Response) {
    for (const c of (res.headers["set-cookie"] as unknown as string[] | undefined) ?? []) {
      const [pair] = c.split(";");
      const i = pair!.indexOf("=");
      const name = pair!.slice(0, i), value = decodeURIComponent(pair!.slice(i + 1));
      if (/Max-Age=0/i.test(c) || value === "") delete this.jar[name]; else this.jar[name] = value;
    }
    return res;
  }
  private req(method: "get" | "post" | "patch", path: string, body?: object, headers: Record<string, string> = {}, csrf = true) {
    let r = request(this.app)[method](path).set("Accept", "application/json");
    const cookie = Object.entries(this.jar).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; ");
    if (cookie) r = r.set("Cookie", cookie);
    if (method !== "get" && csrf && this.jar.if_csrf) r = r.set("x-csrf-token", this.jar.if_csrf);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return (body ? r.send(body) : r).then((res) => this.apply(res));
  }
  get = (p: string, h?: Record<string, string>) => this.req("get", p, undefined, h);
  post = (p: string, b?: object, h?: Record<string, string>, csrf = true) => this.req("post", p, b ?? {}, h, csrf);
  patch = (p: string, b: object, h?: Record<string, string>) => this.req("patch", p, b, h);

  /** Full SSO round trip with the fake IdP. */
  async signIn(h: Harness, identity: IdpIdentity) {
    h.idp.next = identity;
    const start = await this.get("/api/auth/login");
    const state = new URL(start.headers.location!).searchParams.get("state")!;
    return this.get(`/api/auth/callback?code=abc&state=${state}`);
  }
}

export async function signedInClient(h: Harness, u: User) {
  const c = new Client(h.app);
  const res = await c.signIn(h, { subject: u.idpSubject ?? "sub-x", email: u.email, emailVerified: true, name: u.displayName });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status}`);
  return c;
}
