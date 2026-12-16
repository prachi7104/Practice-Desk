import { z } from "zod";
import { isPlainText } from "@/lib/text";

const name = z.string().trim().min(2).max(120).refine(isPlainText);
const grantableRole = z.enum(["admin", "accountant", "client"]);

// Strict: a request that also carries userId, ownerId or similar is refused.
export const createFirmBody = z.strictObject({ name });
export const createWorkspaceBody = z.strictObject({ name });
export const assignMemberBody = z.strictObject({ userId: z.uuid() });
export const setRoleBody = z.strictObject({ role: grantableRole });
export const redeemInviteBody = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export const createInviteBody = z
  .strictObject({ role: grantableRole, workspaceId: z.uuid().nullable().default(null) })
  .refine((body) => body.role !== "client" || body.workspaceId !== null, "A client user needs a workspace")
  .refine((body) => body.role !== "admin" || body.workspaceId === null, "Admins already reach every workspace");
