import type { EmailSender } from "./email.js";
import type { IdpAdapter } from "./idp.js";
import type { Logger } from "./scrub.js";
import type { Store } from "./store.js";

export interface RuntimeConfig {
  appBaseUrl: string;
  cookieSecret: string;
  cookieSecure: boolean;
  sessionIdleMs: number;
  sessionAbsoluteMs: number;
  devIdentityStub: boolean;
  providerName: string;
}

/** Everything the module needs; built once at startup (or by tests) and put in app.locals. */
export interface Runtime {
  store: Store;
  config: RuntimeConfig;
  clock: () => Date;
  idp: IdpAdapter | null;
  email: EmailSender;
  /** Secret store lookup by reference (env by default). Never logged. */
  secrets: (ref: string) => string | undefined;
  log: Logger;
}
