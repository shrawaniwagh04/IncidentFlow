import { AppError, forbidden, notFound } from "../access-control/errors.js";

export { AppError, forbidden, notFound };
export const badRequest = (message: string, fields?: Record<string, string>) => new AppError(400, "validation_failed", message, fields);
