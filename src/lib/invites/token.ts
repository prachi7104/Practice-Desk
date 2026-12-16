import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** 256 random bits. Shown once to the person who creates the invite, then only its hash is kept. */
export const newInviteToken = () => randomBytes(32).toString("base64url");
export const hashInviteToken = (token: string) => createHash("sha256").update(token).digest("hex");
