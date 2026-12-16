import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "../../scripts/world";
import { admin, cleanUp, createTestWorld, emailFor, http, newPassword, signIn, sql, type Session } from "./support";

// Drives the running app over HTTP with real session cookies.

let world: World;
const as = {} as Record<"ownerA" | "adminA" | "accountant" | "client" | "ownerB" | "outsider1" | "outsider2", Session>;

async function newUser(who: string) {
  const login = { email: emailFor(who), password: newPassword() };
  const { error } = await admin.auth.admin.createUser({ ...login, email_confirm: true });
  if (error) throw error;
  return signIn(login);
}
const invite = async (by: Session, body: unknown) => {
  const response = await by.http(`/api/firms/${world.firms.a}/invites`, { method: "POST", body });
  expect(response.status).toBe(201);
  return (response.data.path as string).split("#")[1]!;
};
const redeem = (who: Session, token: string) => who.http("/api/invites/redeem", { method: "POST", body: { token } });
const hashOf = async (token: string) => Buffer.from(await crypto.subtle.digest("SHA-256", Buffer.from(token))).toString("hex");

beforeAll(async () => {
  world = await createTestWorld();
  for (const person of ["ownerA", "adminA", "accountant", "client", "ownerB"] as const) as[person] = await signIn(world.people[person]);
  as.outsider1 = await newUser("outsider1");
  as.outsider2 = await newUser("outsider2");
});
afterAll(cleanUp);

describe("status codes", () => {
  it("401 when signed out, and pages go to sign-in", async () => {
    for (const path of ["/api/firms", `/api/firms/${world.firms.a}/workspaces`, `/api/workspaces/${world.workspaces.juniper}`]) {
      expect((await http(path)).status).toBe(401);
    }
    const page = await http(`/w/${world.workspaces.juniper}`);
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toMatch(/\/signin$/);
  });

  it("a made-up session cookie is refused", async () => {
    const [name] = as.ownerA.cookie().split("=");
    const forged = Buffer.from(JSON.stringify({ access_token: "a.b.c", refresh_token: "x", expires_at: 9e9, token_type: "bearer", user: { id: world.people.ownerA.id } })).toString("base64url");
    expect((await http("/api/firms", { cookie: `${name}=base64-${forged}` })).status).toBe(401);
  });

  it("404 is identical for another firm's workspace, an unassigned one and one that does not exist", async () => {
    const bodies = [];
    for (const id of [world.workspaces.cedar, world.workspaces.meridian, crypto.randomUUID(), "not-a-uuid"]) {
      const { status, data } = await as.accountant.http(`/api/workspaces/${id}`);
      expect(status).toBe(404);
      bodies.push({ code: data.error.code, message: data.error.message });
    }
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
  });

  it("403 when the caller belongs but lacks the role", async () => {
    const firm = `/api/firms/${world.firms.a}`;
    for (const who of [as.accountant, as.client]) {
      expect((await who.http(`${firm}/workspaces`, { method: "POST", body: { name: "Nope" } })).status).toBe(403);
      expect((await who.http(`${firm}/members`)).status).toBe(403);
      expect((await who.http(`${firm}/invites`, { method: "POST", body: { role: "client", workspaceId: world.workspaces.juniper } })).status).toBe(403);
      expect((await who.http(`/api/workspaces/${world.workspaces.juniper}/members`, { method: "POST", body: { userId: world.people.client.id } })).status).toBe(403);
      expect((await who.http(`/api/workspaces/${world.workspaces.juniper}/members/${world.people.client.id}`, { method: "DELETE" })).status).toBe(403);
      expect((await who.http(`${firm}/invites/${crypto.randomUUID()}`, { method: "DELETE" })).status).toBe(403);
    }
    expect((await as.adminA.http(`${firm}/members/${world.people.accountant.id}`, { method: "PATCH", body: { role: "admin" } })).status).toBe(403);
    expect((await as.adminA.http(`${firm}/invites`, { method: "POST", body: { role: "admin" } })).status).toBe(403);
  });

  it("members-only pages render a 404 page for people without access", async () => {
    for (const [who, path] of [[as.client, `/firms/${world.firms.a}/members`], [as.ownerB, `/firms/${world.firms.a}`], [as.accountant, `/w/${world.workspaces.meridian}`]] as const) {
      const page = await who.http(path);
      expect(page.status).toBe(404);
      expect(page.text).not.toMatch(/Meridian|Rao &/);
    }
  });
});

describe("[3, 4] allowed access works", () => {
  it("managers open every workspace; assigned people open theirs", async () => {
    for (const id of [world.workspaces.juniper, world.workspaces.meridian, world.workspaces.intake]) {
      expect((await as.ownerA.http(`/api/workspaces/${id}`)).status).toBe(200);
      expect((await as.adminA.http(`/api/workspaces/${id}`)).status).toBe(200);
    }
    for (const who of [as.accountant, as.client]) {
      const page = await who.http(`/w/${world.workspaces.juniper}`);
      expect(page.status).toBe(200);
      expect(page.text).toContain("Juniper Transit");
      expect(page.text).not.toContain("Meridian");
    }
  });
});

describe("[2] practices and clients through the API", () => {
  it("creates a practice owned by the caller, ignoring nobody's claims", async () => {
    const forged = await as.outsider1.http("/api/firms", { method: "POST", body: { name: "Mine", userId: world.people.ownerA.id } });
    expect(forged.status).toBe(400);
    const created = await as.outsider1.http("/api/firms", { method: "POST", body: { name: "Outsider Practice" } });
    expect(created.status).toBe(201);
    expect((await as.outsider1.http("/api/firms")).data.firms).toEqual([{ id: created.data.id, name: "Outsider Practice", role: "owner" }]);
    const workspace = await as.outsider1.http(`/api/firms/${created.data.id}/workspaces`, { method: "POST", body: { name: "First client" } });
    expect(workspace.status).toBe(201);
    expect((await as.outsider1.http(`/api/firms/${created.data.id}/workspaces`, { method: "POST", body: { name: "FIRST CLIENT" } })).status).toBe(409);
  });

  it("refuses cross-site requests even with a valid session", async () => {
    for (const origin of ["https://evil.example", null]) {
      expect((await as.ownerA.http("/api/firms", { method: "POST", body: { name: "CSRF" }, origin })).status).toBe(403);
    }
  });

  it("will not assign someone from another firm", async () => {
    expect((await as.ownerA.http(`/api/workspaces/${world.workspaces.juniper}/members`, { method: "POST", body: { userId: world.people.ownerB.id } })).status).toBe(404);
    expect((await as.ownerA.http(`/api/workspaces/${world.workspaces.cedar}/members`, { method: "POST", body: { userId: world.people.accountant.id } })).status).toBe(404);
  });
});

describe("[12] invites", () => {
  it("work once, for the role and client they were made for", async () => {
    const token = await invite(as.adminA, { role: "client", workspaceId: world.workspaces.meridian });
    const joined = await redeem(as.outsider1, token);
    expect(joined.data).toEqual({ firmId: world.firms.a, workspaceId: world.workspaces.meridian, role: "client" });
    expect((await as.outsider1.http(`/api/workspaces/${world.workspaces.meridian}`)).data.role).toBe("client");
    expect((await as.outsider1.http(`/api/workspaces/${world.workspaces.juniper}`)).status).toBe(404);
    expect((await redeem(as.outsider2, token)).data.error.code).toBe("invite_used");
  });

  it("fail when unknown, expired, withdrawn or signed out", async () => {
    expect((await redeem(as.outsider2, randomBytes(32).toString("base64url"))).status).toBe(404);
    expect((await redeem(as.outsider2, "short")).status).toBe(400);

    const expired = await invite(as.ownerA, { role: "accountant" });
    await sql(`update public.invites set expires_at = now() - interval '1 second' where token_hash = decode('${await hashOf(expired)}', 'hex')`);
    expect((await redeem(as.outsider2, expired)).data.error.code).toBe("invite_expired");

    const withdrawn = await invite(as.ownerA, { role: "accountant" });
    const { data } = await as.ownerA.http(`/api/firms/${world.firms.a}/invites`);
    expect(JSON.stringify(data)).not.toContain(withdrawn);
    expect((await as.ownerB.http(`/api/firms/${world.firms.b}/invites/${data.invites[0].id}`, { method: "DELETE" })).status).toBe(404);
    expect((await as.ownerA.http(`/api/firms/${world.firms.a}/invites/${data.invites[0].id}`, { method: "DELETE" })).status).toBe(200);
    expect((await redeem(as.outsider2, withdrawn)).data.error.code).toBe("invite_revoked");

    const live = await invite(as.ownerA, { role: "accountant" });
    expect((await http("/api/invites/redeem", { method: "POST", body: { token: live } })).status).toBe(401);
    expect((await as.outsider2.http("/api/firms")).data.firms).toEqual([]);
  });

  it("never change an existing member's role, and a refused attempt does not use the invite up", async () => {
    const token = await invite(as.ownerA, { role: "admin" });
    expect((await redeem(as.ownerA, token)).data.error.code).toBe("already_member");
    expect((await redeem(as.client, token)).data.error.code).toBe("already_member");
    expect((await as.client.http(`/api/workspaces/${world.workspaces.juniper}`)).data.role).toBe("client");
    const fresh = await newUser("outsider3");
    expect((await redeem(fresh, token)).data.role).toBe("admin");
  });

  it("stop working when the admin who made them loses that role", async () => {
    const temporary = await newUser("outsider4");
    await redeem(temporary, await invite(as.ownerA, { role: "admin" }));
    const token = await invite(temporary, { role: "accountant" });
    const { data } = await temporary.db.auth.getUser();
    expect((await as.ownerA.http(`/api/firms/${world.firms.a}/members/${data.user!.id}`, { method: "PATCH", body: { role: "accountant" } })).status).toBe(200);
    expect((await redeem(as.outsider2, token)).data.error.code).toBe("invite_revoked");
  });

  it("[13] concurrent redemptions of one link let exactly one person in", async () => {
    const rivals = await Promise.all(Array.from({ length: 6 }, (_, index) => newUser(`rival${index}`)));
    const token = await invite(as.ownerA, { role: "accountant", workspaceId: world.workspaces.intake });
    const results = await Promise.all(rivals.map((rival) => redeem(rival, token)));
    expect(results.map((result) => result.status).sort()).toEqual([200, 410, 410, 410, 410, 410]);
    const firms = await Promise.all(rivals.map((rival) => rival.http("/api/firms")));
    expect(firms.filter((firm) => firm.data.firms.length === 1)).toHaveLength(1);
  });

  it("[13] redemptions queue behind a lock on the invite, so overlap is certain", async () => {
    const rivals = await Promise.all([newUser("queued1"), newUser("queued2"), newUser("queued3")]);
    const ids = await Promise.all(rivals.map(async (rival) => (await rival.db.auth.getUser()).data.user!.id));
    const token = await invite(as.ownerA, { role: "accountant" });
    const p_token_hash_hex = await hashOf(token);
    // Another transaction holds the invite row while three people try to use it. Six seconds stays
    // under the API's 8-second statement limit, so nobody times out waiting.
    const held = sql(`with held as (select id from public.invites where token_hash = decode('${p_token_hash_hex}', 'hex') for update) select pg_sleep(6) from held`);
    const waiting = (condition: string) => sql(`select count(*)::int as n from pg_stat_activity where pid <> pg_backend_pid() and ${condition}`).then((text) => JSON.parse(text).rows[0].n as number);
    while ((await waiting("wait_event = 'PgSleep' and query like '%public.invites%'")) === 0);
    const attempts = Promise.all(ids.map((p_actor) => admin.rpc("redeem_invite", { p_actor, p_token_hash_hex }).then((result) => result)));
    expect(await waiting("wait_event_type = 'Lock' and query like '%redeem_invite%'")).toBe(3);
    await held;
    const results = await attempts;
    expect(results.map((result) => result.error?.message ?? "joined").sort()).toEqual(["invite_used", "invite_used", "joined"]);
  });

  it("store no token, only its hash", async () => {
    const token = await invite(as.ownerA, { role: "accountant" });
    const rows = await sql(`select encode(token_hash, 'hex') as h from public.invites where firm_id = '${world.firms.a}'`);
    expect(rows).toContain(await hashOf(token));
    expect(rows).not.toContain(token);
  });
});

describe("role changes", () => {
  it("drop old client assignments, so a later demotion does not restore them", async () => {
    const person = await newUser("promoted");
    await redeem(person, await invite(as.ownerA, { role: "accountant", workspaceId: world.workspaces.intake }));
    const userId = (await person.db.auth.getUser()).data.user!.id;
    const path = `/api/workspaces/${world.workspaces.intake}`;
    const become = (role: string) => as.ownerA.http(`/api/firms/${world.firms.a}/members/${userId}`, { method: "PATCH", body: { role } });
    expect((await person.http(path)).data.role).toBe("accountant");
    await become("accountant"); // no change, so nothing is lost
    expect((await person.http(path)).status).toBe(200);
    await become("admin");
    expect((await person.http(path)).data.role).toBe("admin");
    await become("client");
    expect((await person.http(path)).status).toBe(404);
  });
});

it("the invite page never sends its address to other sites", async () => {
  expect((await http("/invite")).headers.get("referrer-policy")).toBe("no-referrer");
});

describe("[15] nothing is cached or stale across users", () => {
  it("the same URL answers each caller for themselves, in any order", async () => {
    const path = `/api/firms/${world.firms.a}/workspaces`;
    const page = `/firms/${world.firms.a}`;
    for (let round = 0; round < 2; round += 1) {
      expect((await as.ownerA.http(path)).data.workspaces.length).toBeGreaterThanOrEqual(3);
      expect((await as.accountant.http(path)).data.workspaces).toHaveLength(1);
      expect((await as.ownerB.http(path)).status).toBe(404);
      expect((await http(path)).status).toBe(401);
      expect((await as.ownerA.http(page)).text).toContain("Meridian Venue Works");
      expect((await as.accountant.http(page)).text).not.toContain("Meridian Venue Works");
      expect((await http(page)).status).toBe(307);
    }
  });

  it("responses tell browsers and CDNs not to store them", async () => {
    for (const path of ["/api/firms", `/api/workspaces/${world.workspaces.juniper}`, `/w/${world.workspaces.juniper}`, "/firms"]) {
      const { headers } = await as.ownerA.http(path);
      expect(headers.get("cache-control")).toMatch(/no-store/);
      expect(headers.get("x-vercel-cache") ?? "MISS").not.toBe("HIT");
    }
  });

  it("removing access takes effect on the next request", async () => {
    const path = `/api/workspaces/${world.workspaces.juniper}`;
    expect((await as.client.http(path)).status).toBe(200);
    expect((await as.ownerA.http(`${path}/members/${world.people.client.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await as.client.http(path)).status).toBe(404);
    expect((await as.client.db.from("workspaces").select("id")).data).toEqual([]);
  });

  it("signing out ends the session for the app", async () => {
    const cookie = as.ownerB.cookie();
    expect((await http("/api/firms", { cookie })).status).toBe(200);
    const out = await as.ownerB.http("/api/auth/signout", { method: "POST" });
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect((await http("/api/firms", { cookie })).status).toBe(401);
  });
});
