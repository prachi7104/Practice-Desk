import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "../../scripts/world";
import { admin, anonymous, cleanUp, createTestWorld, emailFor, newPassword, rows, signIn, sql, type Session } from "./support";

// Numbers in brackets refer to the Phase 1 security test list. Every "user" below is an ordinary
// signed-in session holding the public key; the privileged client is only used to set things up.

let world: World;
const as = {} as Record<"ownerA" | "adminA" | "accountant" | "client" | "ownerB" | "fresh", Session>;
const TABLES = ["profiles", "firms", "firm_memberships", "workspaces", "workspace_memberships"] as const;
const DOCUMENT_TABLES = ["documents", "document_pages", "chunks"] as const;
const hash = () => randomBytes(32).toString("hex");
const names = (rows: { name: string }[] | null) => rows?.map((row) => row.name).sort();

beforeAll(async () => {
  world = await createTestWorld();
  for (const person of ["ownerA", "adminA", "accountant", "client", "ownerB"] as const) as[person] = await signIn(world.people[person]);

  // A genuine public sign-up that claims, in metadata it controls, to own Firm A.
  const login = { email: emailFor("fresh"), password: newPassword() };
  const { error } = await anonymous().auth.signUp({ ...login, options: { data: { role: "owner", firm_id: world.firms.a, display_name: "Fresh" } } });
  if (error) throw error;
  as.fresh = await signIn(login);
});
afterAll(cleanUp);

describe("[1] a fresh signup", () => {
  it("has no access to any firm, whatever its metadata claims", async () => {
    for (const table of ["firms", "firm_memberships", "workspaces", "workspace_memberships"] as const) {
      expect((await as.fresh.db.from(table).select("*")).data).toEqual([]);
    }
    expect((await as.fresh.db.from("profiles").select("display_name")).data).toEqual([{ display_name: "Fresh" }]);
  });

  it("gains nothing by editing its own metadata", async () => {
    await as.fresh.db.auth.updateUser({ data: { role: "owner", firm_id: world.firms.a, app_metadata: { role: "owner" } } });
    expect((await as.fresh.db.from("firms").select("*")).data).toEqual([]);
  });
});

it("[2] creating a practice also makes its creator the owner; an unknown creator gets nothing", async () => {
  const { data } = await as.ownerA.db.from("firm_memberships").select("role").eq("firm_id", world.firms.a).eq("user_id", world.people.ownerA.id);
  expect(data).toEqual([{ role: "owner" }]);
  const name = `Orphan ${randomUUID()}`;
  expect((await admin.rpc("create_firm", { p_actor: randomUUID(), p_name: name })).error).toBeTruthy();
  expect(await rows(`select id from public.firms where name = '${name}'`)).toEqual([]);
});

describe("[3-6, 7] reads follow row-level security", () => {
  it.each([
    ["ownerA", ["Document Intake", "Juniper Transit", "Meridian Venue Works"]],
    ["adminA", ["Document Intake", "Juniper Transit", "Meridian Venue Works"]],
    ["accountant", ["Juniper Transit"]],
    ["client", ["Juniper Transit"]],
    ["ownerB", ["Cedar Fulfilment"]],
  ] as const)("%s sees exactly their own workspaces", async (person, expected) => {
    expect(names((await as[person].db.from("workspaces").select("name")).data)).toEqual(expected);
  });

  it("[5] an accountant cannot fetch an unassigned workspace in their own firm by id", async () => {
    expect((await as.accountant.db.from("workspaces").select("*").eq("id", world.workspaces.meridian)).data).toEqual([]);
  });

  it("[6] another firm is invisible, even by id", async () => {
    for (const person of ["ownerA", "adminA", "accountant", "client"] as const) {
      const { db } = as[person];
      expect((await db.from("firms").select("*").eq("id", world.firms.b)).data).toEqual([]);
      expect((await db.from("workspaces").select("*").eq("id", world.workspaces.cedar)).data).toEqual([]);
      expect((await db.from("firm_memberships").select("*").eq("firm_id", world.firms.b)).data).toEqual([]);
      expect((await db.from("profiles").select("*").eq("id", world.people.ownerB.id)).data).toEqual([]);
    }
  });

  it("accountants and clients cannot list colleagues or other clients' users", async () => {
    for (const person of ["accountant", "client"] as const) {
      for (const [table, column] of [["firm_memberships", "user_id"], ["workspace_memberships", "user_id"], ["profiles", "id"]] as const) {
        const { data } = await as[person].db.from(table as "profiles").select("*");
        expect(data?.map((row) => (row as unknown as Record<string, string>)[column])).toEqual([world.people[person].id]);
      }
    }
  });

  it("anonymous callers cannot read any table", async () => {
    for (const table of [...TABLES, ...DOCUMENT_TABLES, "invites"] as const) expect((await anonymous().from(table).select("*")).error?.code).toBe("42501");
  });

  it("nobody can read invites through the Data API", async () => {
    for (const { db } of Object.values(as)) expect((await db.from("invites").select("*")).error?.code).toBe("42501");
  });
});

describe("[8, 11] direct writes are refused", () => {
  it("for every role on every table", async () => {
    const snapshot = () => rows(`select role::text, user_id from public.firm_memberships where firm_id = '${world.firms.a}' order by user_id`);
    const before = await snapshot();
    for (const { db } of Object.values(as)) {
      for (const table of [...TABLES, ...DOCUMENT_TABLES, "invites"] as const) {
        // firm_id or id exists on every one, so only permissions can refuse.
        const column = table === "profiles" || table === "firms" ? "id" : "firm_id";
        const anyTable = db.from(table as "profiles");
        expect((await anyTable.insert({ [column]: randomUUID() } as never)).error?.code).toBe("42501");
        expect((await anyTable.update({ [column]: randomUUID() } as never).eq(column as "id", randomUUID())).error?.code).toBe("42501");
        expect((await anyTable.delete().eq(column as "id", randomUUID())).error?.code).toBe("42501");
      }
    }
    const self = world.people.accountant.id;
    expect((await as.accountant.db.from("firm_memberships").update({ role: "owner" }).eq("user_id", self)).error?.code).toBe("42501");
    expect((await as.accountant.db.from("firm_memberships").upsert({ firm_id: world.firms.a, user_id: self, role: "owner" })).error?.code).toBe("42501");
    expect((await as.fresh.db.from("firm_memberships").insert({ firm_id: world.firms.a, user_id: world.people.ownerB.id, role: "admin" })).error?.code).toBe("42501");
    expect((await as.client.db.from("workspace_memberships").insert({ firm_id: world.firms.a, workspace_id: world.workspaces.meridian, user_id: world.people.client.id })).error?.code).toBe("42501");
    expect(await snapshot()).toEqual(before);
  });

  it("because the only table permission anyone holds is a filtered read", async () => {
    // Read from the catalogue, so a grant added by mistake fails here even if a policy hides it.
    expect(await rows(`select grantee::text, table_name::text as "table", privilege_type::text as can
      from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role') order by 2`),
    ).toEqual([...TABLES, "document_pages", "chunks", "extractions", "facts"].sort().map((table) => ({ grantee: "authenticated", table, can: "SELECT" })));
    // documents is granted column by column, so the storage path and hash never reach a browser.
    expect(await rows(`select distinct grantee::text, privilege_type::text as can from information_schema.role_column_grants
      where table_schema = 'public' and table_name = 'documents' and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')`)).toEqual([{ grantee: "authenticated", can: "SELECT" }]);
    for (const column of ["storage_path", "sha256"]) expect((await as.ownerA.db.from("documents").select(column as "id")).error?.code).toBe("42501");
    expect(await rows(`select table_name::text from information_schema.role_table_grants
      where table_schema = 'private' and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')`)).toEqual([]);
    expect(await rows(`select relname::text from pg_class where relnamespace in ('public'::regnamespace, 'private'::regnamespace) and relkind = 'r' and not relrowsecurity`)).toEqual([]);
    expect(await rows(`select policyname::text from pg_policies where schemaname in ('public', 'storage') and cmd <> 'SELECT'`)).toEqual([]);
    expect(await rows(`select p.proname::text from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])`)).toEqual([]);
    expect(await rows(`select p.proname::text from pg_proc p where p.pronamespace = 'public'::regnamespace
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`)).toEqual([]);
    // Row-level security helpers are the only private functions a signed-in user may run, and the server key runs none.
    expect(await rows(`select p.proname::text as f from pg_proc p where p.pronamespace = 'private'::regnamespace
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute')) order by 1`),
    ).toEqual(["i_can_access_workspace", "i_can_read_output", "i_manage_firm", "i_manage_user", "my_firm_role"].map((f) => ({ f })));
  });

  it("even for the server's privileged key", async () => {
    for (const table of [...TABLES, "invites"] as const) {
      expect((await admin.from(table as "profiles").insert({ created_at: new Date().toISOString() } as never)).error?.code).toBe("42501");
    }
  });
});

it("[9] ordinary users cannot call the privileged functions, even naming a real owner as actor", async () => {
  const p_actor = world.people.ownerA.id;
  const p_firm = world.firms.a;
  for (const { db } of [...Object.values(as), { db: anonymous() }]) {
    const attempts = await Promise.all([
      db.rpc("create_firm", { p_actor, p_name: "Forged" }),
      db.rpc("create_workspace", { p_actor, p_firm, p_name: "Forged" }),
      db.rpc("assign_workspace_member", { p_actor, p_workspace: world.workspaces.meridian, p_user: world.people.accountant.id }),
      db.rpc("unassign_workspace_member", { p_actor, p_workspace: world.workspaces.juniper, p_user: world.people.client.id }),
      db.rpc("set_member_role", { p_actor, p_firm, p_user: world.people.accountant.id, p_role: "admin" }),
      db.rpc("create_invite", { p_actor, p_firm, p_role: "admin", p_workspace: null as unknown as string, p_token_hash_hex: hash() }),
      db.rpc("list_invites", { p_actor, p_firm }),
      db.rpc("revoke_invite", { p_actor, p_firm, p_invite: randomUUID() }),
      db.rpc("redeem_invite", { p_actor, p_token_hash_hex: hash() }),
      db.rpc("init_upload", { p_actor, p_workspace: world.workspaces.juniper, p_filename: "a.pdf", p_media_type: "application/pdf", p_size: 1 }),
      db.rpc("finalize_upload", { p_actor, p_workspace: world.workspaces.juniper, p_upload: randomUUID(), p_path: "x", p_sha256_hex: hash(), p_size: 1, p_media_type: "application/pdf" }),
      db.rpc("get_document_source", { p_actor, p_document: randomUUID() }),
      db.rpc("retry_document", { p_actor, p_document: randomUUID() }),
      db.rpc("get_page_source", { p_actor, p_document: randomUUID(), p_page: 1 }),
      db.rpc("claim_job", { p_page_version: 2 }),
      db.rpc("claim_cleanup", { p_limit: 1 }),
      db.rpc("save_extraction", { p_job: randomUUID(), p_lease: randomUUID(), p_type: "invoice", p_data: {}, p_facts: [] }),
      db.rpc("publish_document", { p_job: randomUUID(), p_lease: randomUUID(), p_chunk_count: 1, p_fact_count: 0 }),
      db.rpc("reserve_model_call", { p_job: randomUUID(), p_lease: randomUUID(), p_purpose: "page", p_model: "m", p_page: 1 }),
      db.rpc("reserve_chat_call", { p_actor, p_workspace: world.workspaces.juniper, p_model: "m" }),
      db.rpc("finish_model_call", { p_call: randomUUID(), p_outcome: "ok", p_status: 200, p_tokens_in: 1, p_tokens_out: 1, p_ms: 1, p_retry_seconds: 0 }),
      db.rpc("practice_metrics", { p_actor, p_firm }),
    ]);
    expect(attempts.map(({ error }) => error?.code)).toEqual(Array(22).fill("42501"));
    // The internal tables are in a schema the Data API does not serve at all.
    for (const table of ["jobs", "uploads", "storage_cleanup", "limits", "output_usage", "model_calls"]) expect((await db.schema("private" as "public").from(table as "profiles").select("*")).error).toBeTruthy();
  }
});

describe("[10] the database itself refuses cross-firm links", () => {
  // Run as the table owner, so only the constraints stand in the way.
  it.each([
    ["another firm's workspace", () => [world.firms.a, world.workspaces.cedar, world.people.accountant.id]],
    ["a user from another firm", () => [world.firms.a, world.workspaces.juniper, world.people.ownerB.id]],
    ["a mismatched firm id", () => [world.firms.b, world.workspaces.meridian, world.people.accountant.id]],
  ])("%s", async (_name, ids) => {
    const [firm, workspace, user] = ids();
    await expect(sql(`insert into public.workspace_memberships (firm_id, workspace_id, user_id) values ('${firm}', '${workspace}', '${user}')`)).rejects.toThrow("violates foreign key constraint");
  });

  it("an invite pointing at another firm's workspace", async () => {
    await expect(sql(`insert into public.invites (firm_id, workspace_id, role, token_hash, created_by)
      values ('${world.firms.a}', '${world.workspaces.cedar}', 'client', decode('${hash()}', 'hex'), '${world.people.ownerA.id}')`)).rejects.toThrow("violates foreign key constraint");
  });

  it("a second owner, or an owner invite", async () => {
    await expect(sql(`insert into public.firm_memberships values ('${world.firms.a}', '${world.people.ownerB.id}', 'owner')`)).rejects.toThrow("violates unique constraint");
    await expect(sql(`insert into public.invites (firm_id, role, token_hash, created_by)
      values ('${world.firms.a}', 'owner', decode('${hash()}', 'hex'), '${world.people.ownerA.id}')`)).rejects.toThrow("violates check constraint");
  });
});

describe("[11] the mutation functions check the actor's role themselves", () => {
  it("refuses people without the role, and hides firms they are not in", async () => {
    const actors = { accountant: "PD403", client: "PD403", ownerB: "PD404" } as const;
    for (const [person, code] of Object.entries(actors) as [keyof typeof actors, string][]) {
      const p_actor = world.people[person].id;
      const p_firm = world.firms.a;
      expect((await admin.rpc("create_workspace", { p_actor, p_firm, p_name: "Nope" })).error?.code).toBe(code);
      expect((await admin.rpc("assign_workspace_member", { p_actor, p_workspace: world.workspaces.meridian, p_user: world.people.accountant.id })).error?.code).toBe(code);
      expect((await admin.rpc("set_member_role", { p_actor, p_firm, p_user: world.people.accountant.id, p_role: "admin" })).error?.code).toBe(code);
      expect((await admin.rpc("unassign_workspace_member", { p_actor, p_workspace: world.workspaces.juniper, p_user: world.people.client.id })).error?.code).toBe(code);
      expect((await admin.rpc("revoke_invite", { p_actor, p_firm, p_invite: randomUUID() })).error).toMatchObject({ code, message: code === "PD403" ? "forbidden" : "not_found" });
      expect((await admin.rpc("create_invite", { p_actor, p_firm, p_role: "client", p_workspace: world.workspaces.juniper, p_token_hash_hex: hash() })).error?.code).toBe(code);
      expect((await admin.rpc("list_invites", { p_actor, p_firm })).error?.code).toBe(code);
      expect((await admin.rpc("practice_metrics", { p_actor, p_firm })).error?.code).toBe(code);
    }
  });

  it("stops an admin from creating an owner or another admin, or changing roles", async () => {
    const p_actor = world.people.adminA.id;
    const p_firm = world.firms.a;
    for (const p_role of ["owner", "admin"] as const) {
      expect((await admin.rpc("create_invite", { p_actor, p_firm, p_role, p_workspace: null as unknown as string, p_token_hash_hex: hash() })).error?.code).toBe("PD403");
    }
    expect((await admin.rpc("set_member_role", { p_actor, p_firm, p_user: p_actor, p_role: "owner" })).error?.code).toBe("PD403");
    expect((await admin.rpc("set_member_role", { p_actor, p_firm, p_user: world.people.accountant.id, p_role: "admin" })).error?.code).toBe("PD403");
  });

  it("stops even the owner from granting ownership or demoting themselves", async () => {
    const p_actor = world.people.ownerA.id;
    const p_firm = world.firms.a;
    expect((await admin.rpc("set_member_role", { p_actor, p_firm, p_user: world.people.adminA.id, p_role: "owner" })).error?.code).toBe("PD403");
    expect((await admin.rpc("set_member_role", { p_actor, p_firm, p_user: p_actor, p_role: "client" })).error?.code).toBe("PD403");
  });
});

describe("practice metrics", () => {
  it("refuse a forged practice or actor the same way as a practice the actor is not in", async () => {
    const owner = world.people.ownerA.id;
    expect((await admin.rpc("practice_metrics", { p_actor: owner, p_firm: randomUUID() })).error?.code).toBe("PD404");
    expect((await admin.rpc("practice_metrics", { p_actor: randomUUID(), p_firm: world.firms.a })).error?.code).toBe("PD404");
    expect((await admin.rpc("practice_metrics", { p_actor: owner, p_firm: world.firms.b })).error?.code).toBe("PD404");
  });

  it("count only the practice's own documents, and hold numbers and a timestamp only", async () => {
    const counts = async (firm: string) => JSON.parse(await sql(`select status::text, count(*)::int as n from public.documents where firm_id = '${firm}' group by 1`)) as { status: string; n: number }[];
    for (const [actor, firm] of [[world.people.ownerA.id, world.firms.a], [world.people.adminA.id, world.firms.a], [world.people.ownerB.id, world.firms.b]] as const) {
      const { data, error } = await admin.rpc("practice_metrics", { p_actor: actor, p_firm: firm });
      expect(error).toBeNull();
      const metrics = data as { generatedAt: string; documents: Record<string, unknown> };
      for (const status of ["queued", "processing", "ready", "failed"]) {
        expect(metrics.documents[status]).toBe((await counts(firm)).find((row) => row.status === status)?.n ?? 0);
      }
      const leaves: unknown[] = [];
      const walk = (value: unknown): void => { if (value && typeof value === "object") Object.values(value).forEach(walk); else leaves.push(value); };
      walk({ ...metrics, generatedAt: undefined });
      expect(leaves.every((leaf) => leaf === undefined || leaf === null || typeof leaf === "number")).toBe(true);
      expect(JSON.stringify(data)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-|@|\.pdf/i);
    }
  });
});

describe("[14] private storage", () => {
  const path = `security-test/${randomUUID()}.png`;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

  beforeAll(async () => {
    const { error } = await admin.storage.from("documents").upload(path, png, { contentType: "image/png" });
    if (error) throw error;
  });
  afterAll(() => admin.storage.from("documents").remove([path]));

  it("cannot be read, listed, signed, written or deleted by users or anonymous callers", async () => {
    for (const db of [as.ownerA.db, as.client.db, as.fresh.db, anonymous()]) {
      const bucket = db.storage.from("documents");
      expect((await bucket.download(path)).error).toBeTruthy();
      expect((await bucket.list("security-test")).data ?? []).toEqual([]);
      expect((await bucket.createSignedUrl(path, 60)).error).toBeTruthy();
      expect((await bucket.createSignedUploadUrl(`security-test/${randomUUID()}.png`)).error).toBeTruthy();
      expect((await bucket.upload(`security-test/${randomUUID()}.png`, png, { contentType: "image/png" })).error).toBeTruthy();
      await bucket.remove([path]);
      const publicUrl = bucket.getPublicUrl(path).data.publicUrl;
      expect((await fetch(publicUrl)).ok).toBe(false);
    }
    expect((await admin.storage.from("documents").download(path)).error).toBeNull(); // still there
  });
});
