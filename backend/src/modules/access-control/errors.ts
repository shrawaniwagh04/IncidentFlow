export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const unauthenticated = () => new AppError(401, "unauthenticated", "Sign in to continue.");
export const forbidden = (message = "You do not have permission to do this.") =>
  new AppError(403, "forbidden", message);
export const notFound = (what = "Not found") => new AppError(404, "not_found", what);
export const conflict = (code: string, message: string) => new AppError(409, code, message);
export const lastAdmin = () =>
  new AppError(
    422,
    "last_admin",
    "At least one active Admin must remain. Make another user an Admin first.",
  );
export const GENERIC_DENIAL = "You don't have access; ask an Admin.";
