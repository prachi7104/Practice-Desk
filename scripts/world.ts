import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/supabase/database.types.ts";

type Admin = SupabaseClient<Database>;
type Account = { id: string; email: string; password: string };
export type Person = "ownerA" | "adminA" | "accountant" | "client" | "ownerB";
const PEOPLE: Record<Person, string> = {
  ownerA: "Asha Rao", adminA: "Dev Menon", accountant: "Neha Iyer", client: "Juniper Finance", ownerB: "Kabir Shah",
};

async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

/** Two practices, used by both the demo seed and the security tests. */
export async function createWorld(admin: Admin, emailFor: (person: Person) => string, newPassword: () => string) {
  const people = {} as Record<Person, Account>;
  for (const [person, display_name] of Object.entries(PEOPLE) as [Person, string][]) {
    const login = { email: emailFor(person), password: newPassword() };
    const { data, error } = await admin.auth.admin.createUser({ ...login, email_confirm: true, user_metadata: { display_name } });
    if (error) throw error;
    people[person] = { id: data.user.id, ...login };
  }
  const firm = (owner: Person, name: string) => must(admin.rpc("create_firm", { p_actor: people[owner].id, p_name: name }));
  const workspace = (owner: Person, p_firm: string, p_name: string) =>
    must(admin.rpc("create_workspace", { p_actor: people[owner].id, p_firm, p_name }));

  const firmA = await firm("ownerA", "Rao & Menon Accountants");
  const firmB = await firm("ownerB", "Shah Ledger Partners");
  const juniper = await workspace("ownerA", firmA, "Juniper Transit");
  const meridian = await workspace("ownerA", firmA, "Meridian Venue Works");
  const intake = await workspace("ownerA", firmA, "Document Intake");
  const cedar = await workspace("ownerB", firmB, "Cedar Fulfilment");

  // Members join the same way real ones do: by redeeming an invite.
  for (const [person, role, target] of [["adminA", "admin", null], ["accountant", "accountant", juniper], ["client", "client", juniper]] as const) {
    const hash = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    await must(admin.rpc("create_invite", {
      p_actor: people.ownerA.id, p_firm: firmA, p_role: role, p_workspace: target as string, p_token_hash_hex: hash,
    }));
    await must(admin.rpc("redeem_invite", { p_actor: people[person].id, p_token_hash_hex: hash }));
  }
  return { people, firms: { a: firmA, b: firmB }, workspaces: { juniper, meridian, intake, cedar } };
}

export type World = Awaited<ReturnType<typeof createWorld>>;
