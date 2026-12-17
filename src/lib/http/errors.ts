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
  limit_firms: "You've reached the number of practices one person can create.",
  limit_workspaces: "This practice has reached its client limit.",
  limit_invites: "This practice has too many open invites. Withdraw some, or wait for them to expire.",
  limit_active_uploads: "You have too many uploads in progress. Let some finish, then try again.",
  limit_documents: "This client has reached its limit of 50 PDFs or 50 images.",
  limit_firm_storage: "This practice has no storage room right now. Space held by unfinished uploads frees up within 30 minutes.",
  limit_total_storage: "Practice Desk has no storage room right now. Try again later.",
  unsupported_type: "Only PDF, PNG and JPEG files can be uploaded.",
  file_too_large: "Files can be up to 10 MB.",
  upload_not_found: "That upload doesn't exist. Upload the file again.",
  upload_expired: "That upload took too long and has expired. Upload the file again.",
  not_finished: "This document is already waiting or being read.",
};

const STATUS: Record<string, 403 | 404 | 409 | 410 | 413 | 415 | undefined> = {
  PD403: 403, PD404: 404, PD409: 409, PD410: 410, PD413: 413, PD415: 415,
};
// Failed check, malformed value, and text Postgres cannot store: all caused by the request.
const BAD_INPUT = ["23514", "22P02", "22021", "22P05"];
// Deadlock, serialisation failure, statement timeout, and a connection or schema cache that is not ready.
const BUSY = ["40P01", "40001", "57014", "PGRST000", "PGRST001", "PGRST002", "PGRST003"];

/** Maps a database error to a response. Unrecognised errors become a 500 with no detail. */
export function fromDatabase(error: { code?: string; message?: string }): AppError {
  const status = STATUS[error.code ?? ""];
  if (status) {
    const code = error.message ?? "not_found";
    return new AppError(status, code, MESSAGES[code] ?? "The request could not be completed.");
  }
  if (error.code === "23505") return new AppError(409, "conflict", "That name is already in use.");
  // No code at all means the request never reached the database, or timed out.
  if (!error.code || BUSY.includes(error.code)) return new AppError(503, "database_unavailable", "Try again in a moment.");
  if (BAD_INPUT.includes(error.code ?? "")) return new AppError(400, "invalid_request", "Check the details and try again.");
  return new AppError(500, "internal", "Something went wrong. Try again.");
}
