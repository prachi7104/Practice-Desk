import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashInviteToken, newInviteToken } from "@/lib/invites/token";
import { createFirmBody, createInviteBody, redeemInviteBody, setRoleBody } from "@/lib/tenancy/schemas";

const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("invite tokens", () => {
  it("are unique, 256-bit and accepted by the redeem schema", () => {
    const tokens = Array.from({ length: 200 }, newInviteToken);
    expect(new Set(tokens).size).toBe(200);
    for (const token of tokens) {
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
      expect(accepts(redeemInviteBody, { token })).toBe(true);
    }
  });

  it("are stored as SHA-256", () => {
    expect(hashInviteToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("request schemas", () => {
  const workspaceId = randomUUID();

  it("never accept the owner role", () => {
    expect(accepts(setRoleBody, { role: "owner" })).toBe(false);
    expect(accepts(createInviteBody, { role: "owner", workspaceId: null })).toBe(false);
  });

  it("tie invite roles to the right scope", () => {
    expect(accepts(createInviteBody, { role: "client" })).toBe(false);
    expect(accepts(createInviteBody, { role: "client", workspaceId })).toBe(true);
    expect(accepts(createInviteBody, { role: "admin", workspaceId })).toBe(false);
    expect(accepts(createInviteBody, { role: "admin" })).toBe(true);
    expect(accepts(createInviteBody, { role: "accountant" })).toBe(true);
  });

  it("refuse fields the caller may not set", () => {
    expect(accepts(createFirmBody, { name: "Firm", created_by: randomUUID() })).toBe(false);
  });

  it("trim names before measuring them", () => {
    expect(createFirmBody.parse({ name: "  Firm  " })).toEqual({ name: "Firm" });
    expect(accepts(createFirmBody, { name: "   a  " })).toBe(false);
  });
});
