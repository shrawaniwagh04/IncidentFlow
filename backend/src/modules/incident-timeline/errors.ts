import { AppError } from "../access-control/errors.js";

export { AppError };
export const notFound = (what = "Not found") => new AppError(404, "not_found", what);
export const invalid = (code: string, message: string, fields?: Record<string, string>) => new AppError(422, code, message, fields);
export const badRequest = (message: string, fields?: Record<string, string>) => new AppError(400, "validation_failed", message, fields);
