// The shared error handler (access-control/http.ts) only formats this AppError class, so it is reused rather than duplicated.
import { AppError } from "../access-control/errors.js";

export { AppError };
export const notFound = (what = "Not found") => new AppError(404, "not_found", what);
export const forbidden = (message: string) => new AppError(403, "forbidden", message);
export const invalid = (code: string, message: string, fields?: Record<string, string>) => new AppError(422, code, message, fields);

/** Thrown when a write is based on an old `version`. The route answers 409 with the current incident (REQ-16). */
export class StaleVersionError extends Error {
  constructor(public publicId: string) { super("stale version"); }
}
