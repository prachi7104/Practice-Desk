export class AppError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 500 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const unauthenticated = () => new AppError(401, "unauthenticated", "Sign in to continue.");
export const forbidden = () => new AppError(403, "forbidden", "Your role does not allow this.");
/** Used both when something does not exist and when the caller may not know that it does. */
export const notFound = () => new AppError(404, "not_found", "Not found.");

const MESSAGES: Record<string, string> = {
  forbidden: "Your role does not allow this.",
  not_found: "Not found.",
  member_not_found: "That person is not a member of this practice.",
  workspace_not_found: "That client workspace does not exist.",
  already_has_access: "Owners and admins already have access to every client.",
  already_member: "You already have this access, or belong to this practice with a different role.",
  invite_invalid: "This invite link is not valid.",
  invite_expired: "This invite link has expired. Ask for a new one.",
  invite_used: "This invite link has already been used.",
  invite_revoked: "This invite link has been withdrawn.",
};

/** Maps a database error to a response. Unrecognised errors become a 500 with no detail. */
export function fromDatabase(error: { code?: string; message?: string }): AppError {
  const status = { PD403: 403, PD404: 404, PD409: 409, PD410: 410 }[error.code ?? ""] as 403 | 404 | 409 | 410 | undefined;
  if (status) {
    const code = error.message ?? "not_found";
    return new AppError(status, code, MESSAGES[code] ?? "The request could not be completed.");
  }
  if (error.code === "23505") return new AppError(409, "conflict", "That name is already in use.");
  if (error.code === "23514" || error.code === "22P02") return new AppError(400, "invalid_request", "Check the details and try again.");
  return new AppError(500, "internal", "Something went wrong. Try again.");
}
