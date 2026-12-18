// Release check against a running deployment, signed in as the five demo people. Run it yourself: it needs their
// passwords, which stay in a file outside the repository and are never printed.
//
//   node scripts/verify-release.mjs <config.json> [--model] [--out <report.json>]
//
// config.json: { "appUrl", "supabaseUrl", "publishableKey",
//                "people": { "ownerA", "adminA", "accountant", "client", "ownerB": { "email", "password" } } }
//
// What it changes: on its first run it creates one practice for ownerA and one for ownerB, named "Release check A" and
// "Release check B"; every run adds one new client to each and uploads synthetic files there. It never uploads to, or changes, the demo practices. Without
// --model it makes no question that needs the model beyond what the concurrency steps ask (about 3 model calls and 1
// page read); with --model it also asks the demo questions (about 8 more). The report holds statuses, counts,
// file names and timings, never logins, answers' source text or ids of people.
import { readFileSync, writeFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";

const args = process.argv.slice(2);
const config = JSON.parse(readFileSync(args[0], "utf8"));
const withModel = args.includes("--model");
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "release-check.json";
const app = config.appUrl.replace(/\/$/, "");
const repo = new URL("..", import.meta.url);
const fixture = (path) => readFileSync(new URL(path, repo));

const results = [];
const t0 = Date.now();
const at = () => +((Date.now() - t0) / 1000).toFixed(1);
function check(group, name, pass, detail = {}) {
  results.push({ group, name, pass: !!pass, at: at(), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  [${group}] ${name}`);
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function signIn(who) {
  const jar = new Map();
  const db = createServerClient(config.supabaseUrl, config.publishableKey, { cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (updates) => updates.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
  } });
  const { error } = await db.auth.signInWithPassword(config.people[who]);
  if (error) throw new Error(`${who} could not sign in (${error.code ?? error.status})`);
  const call = async (path, { method = "GET", body } = {}) => {
    const headers = { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), origin: app };
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(app + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, type: response.headers.get("content-type") ?? "" };
  };
  return { call };
}

async function upload(session, workspace, name, bytes, mediaType) {
  const init = await session.call(`/api/workspaces/${workspace}/uploads/init`, { method: "POST", body: { filename: name, mediaType, size: bytes.length } });
  if (init.status !== 201) return { status: init.status, code: init.data?.error?.code };
  const put = await fetch(init.data.uploadUrl, { method: "PUT", headers: { "content-type": mediaType }, body: bytes });
  if (!put.ok) return { status: put.status, code: "storage" };
  const done = await session.call(`/api/workspaces/${workspace}/uploads/finalize`, { method: "POST", body: { uploadId: init.data.uploadId } });
  return { status: done.status, duplicate: done.data?.duplicate, id: done.data?.document?.id, code: done.data?.error?.code };
}
const documents = async (session, workspace) => (await session.call(`/api/workspaces/${workspace}/documents`)).data?.documents ?? [];
async function settle(session, workspace, id, limitMs = 170_000) {
  const end = Date.now() + limitMs;
  for (;;) {
    const doc = (await documents(session, workspace)).find((d) => d.id === id);
    if (!doc || ["ready", "failed"].includes(doc.status) || Date.now() > end) return doc;
    await wait(1500);
  }
}
async function ask(session, workspace, question) {
  const started = Date.now();
  const r = await session.call(`/api/workspaces/${workspace}/chat`, { method: "POST", body: { question } });
  const result = r.data?.message?.result;
  return { http: r.status, ms: Date.now() - started, status: result?.status, unavailable: result?.unavailable, retrieval: result?.retrieval,
    generation: result?.generation, ready: result?.ready, processing: result?.processing, failed: result?.failed,
    files: [...new Set((result?.evidence ?? []).map((e) => e.filename))], claims: result?.answer?.claims?.map((c) => c.text) ?? [],
    citation: result?.evidence?.[0] ? { documentId: result.evidence[0].documentId, page: result.evidence[0].page } : null,
    code: r.data?.error?.code };
}
const said = (reply, text) => reply.claims.some((claim) => claim.toLowerCase().includes(text.toLowerCase()));

const people = {};
const report = { app, startedAt: new Date().toISOString(), withModel };
try {
  // Release identity ---------------------------------------------------------------------------------------------
  const health = await fetch(app + "/api/health").then(async (r) => ({ status: r.status, ...(await r.json()) }));
  report.build = health.build;
  check("release", "health check reaches the database and names its build", health.status === 200 && health.ok && /^[0-9a-f]{12}$/.test(health.build ?? ""), { build: health.build });

  // The five accounts --------------------------------------------------------------------------------------------
  for (const who of ["ownerA", "adminA", "accountant", "client", "ownerB"]) people[who] = await signIn(who);
  const firmsOf = async (who) => (await people[who].call("/api/firms")).data?.firms ?? [];
  const lists = Object.fromEntries(await Promise.all(Object.keys(people).map(async (who) => [who, await firmsOf(who)])));
  const firmA = lists.ownerA.find((f) => f.role === "owner" && lists.adminA.some((g) => g.id === f.id && g.role === "admin"));
  const firmB = lists.ownerB.find((f) => f.role === "owner" && !f.name.startsWith("Release check") && !lists.ownerA.some((g) => g.id === f.id));
  check("accounts", "owner, admin, accountant and client belong to one practice with their own roles",
    firmA && lists.accountant.some((f) => f.id === firmA.id && f.role === "accountant") && lists.client.some((f) => f.id === firmA.id && f.role === "client"));
  check("accounts", "the second practice's owner is not in the first practice", firmB && !lists.ownerB.some((f) => f.id === firmA?.id));
  const spaces = async (who, firm) => (await people[who].call(`/api/firms/${firm}/workspaces`)).data?.workspaces ?? [];
  const all = await spaces("ownerA", firmA.id);
  const juniper = all.find((w) => /juniper/i.test(w.name)), meridian = all.find((w) => /meridian/i.test(w.name));
  const cedar = (await spaces("ownerB", firmB.id)).find((w) => /cedar/i.test(w.name));
  check("accounts", "demo clients found", juniper && meridian && cedar);
  const accountantSees = (await spaces("accountant", firmA.id)).map((w) => w.id), clientSees = (await spaces("client", firmA.id)).map((w) => w.id);
  check("accounts", "accountant and client see only their assigned clients",
    accountantSees.includes(juniper.id) && !accountantSees.includes(meridian.id) && clientSees.length === 1 && clientSees[0] === juniper.id,
    { accountantClients: accountantSees.length, clientClients: clientSees.length });
  const status = async (who, path, init) => (await people[who].call(path, init)).status;
  const firmPath = `/api/firms/${firmA.id}`;
  check("accounts", "managers see processing health; accountant and client get 403; another practice gets 404", [
    await status("ownerA", `${firmPath}/metrics`), await status("adminA", `${firmPath}/metrics`), await status("accountant", `${firmPath}/metrics`),
    await status("client", `${firmPath}/metrics`), await status("ownerB", `${firmPath}/metrics`)].join() === "200,200,403,403,404");
  check("accounts", "only managers see team management", [await status("adminA", `${firmPath}/members`), await status("accountant", `${firmPath}/members`), await status("client", `${firmPath}/members`)].join() === "200,403,403");
  check("accounts", "client-level denial: an unassigned client of the same practice is 404 for accountant and client",
    [await status("accountant", `/api/workspaces/${meridian.id}`), await status("client", `/api/workspaces/${meridian.id}/documents`)].join() === "404,404");
  check("accounts", "cross-firm denial: the other practice's owner gets 404 for documents and questions", [
    await status("ownerB", `/api/workspaces/${juniper.id}/documents`),
    await status("ownerB", `/api/workspaces/${juniper.id}/chat`, { method: "POST", body: { question: "Who is the seller?" } }),
    await status("ownerA", `/api/workspaces/${cedar.id}/documents`)].join() === "404,404,404");

  // Concurrency in disposable release-check practices ---------------------------------------------------------------
  // Each run adds a fresh client to the person's "Release check" practice, made on the first run. Reusing the practice
  // keeps repeated runs inside the per-person practice limit; the fresh client keeps every step's starting state clean.
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  let created = 0;
  const practice = async (who, name) => {
    let firm = (await firmsOf(who)).find((f) => f.name === name && f.role === "owner");
    if (!firm) {
      const made = await people[who].call("/api/firms", { method: "POST", body: { name } });
      if (made.status !== 201) throw new Error(`${who} could not create the release-check practice (${made.status} ${made.data?.error?.code ?? ""})`);
      firm = made.data;
      created += 1;
    }
    const space = await people[who].call(`/api/firms/${firm.id}/workspaces`, { method: "POST", body: { name: `Synthetic client ${stamp}` } });
    if (space.status !== 201) throw new Error(`${who} could not add a release-check client (${space.status} ${space.data?.error?.code ?? ""})`);
    return { firm: firm.id, workspace: space.data.id };
  };
  const A = await practice("ownerA", "Release check A"), B = await practice("ownerB", "Release check B");
  report.disposable = { practicesCreated: created, clients: 2 };
  const pdf = "application/pdf";
  const invoice = fixture("evaluation/unfamiliar/fixtures/u1-ceramics-invoice.pdf"), agreement = fixture("evaluation/unfamiliar/fixtures/u4-services-agreement.pdf");
  const scan = fixture("evaluation/unfamiliar/fixtures/u2-scanned-invoice.jpg");
  const first = await Promise.all([upload(people.ownerA, A.workspace, "u1-ceramics-invoice.pdf", invoice, pdf), upload(people.ownerA, A.workspace, "u4-services-agreement.pdf", agreement, pdf),
    upload(people.ownerB, B.workspace, "u4-services-agreement.pdf", agreement, pdf)]);
  const settled = await Promise.all([settle(people.ownerA, A.workspace, first[0].id), settle(people.ownerA, A.workspace, first[1].id), settle(people.ownerB, B.workspace, first[2].id)]);
  check("concurrency", "setup: Ready documents in both practices", settled.every((d) => d?.status === "ready"), { statuses: settled.map((d) => d?.status) });

  const sent = await upload(people.ownerA, A.workspace, "u2-scanned-invoice.jpg", scan, "image/jpeg");
  let scanDoc = (await documents(people.ownerA, A.workspace)).find((d) => d.id === sent.id);
  check("concurrency", "1. a new document is accepted while Ready documents exist", sent.status === 202 && ["queued", "processing"].includes(scanDoc?.status), { http: sent.status, status: scanDoc?.status });
  const [readyQ, unprocessedQ, otherFirm] = await Promise.all([
    ask(people.ownerA, A.workspace, "What is the invoice total of LCR-2231?"),
    ask(people.ownerA, A.workspace, "Who is the buyer on invoice PCS-7714?"),
    ask(people.ownerB, B.workspace, "Under clause 5.1, how much notice is needed to end the agreement?"),
  ]);
  scanDoc = (await documents(people.ownerA, A.workspace)).find((d) => d.id === sent.id);
  report.whileProcessing = { scan: scanDoc?.status };
  check("concurrency", "2. questions about Ready documents are served while the upload processes", readyQ.http === 201 && readyQ.files[0] === "u1-ceramics-invoice.pdf",
    { status: readyQ.status, generation: readyQ.generation, ms: readyQ.ms, files: readyQ.files });
  check("concurrency", "3. the unprocessed document is not searchable", unprocessedQ.http === 201 && !unprocessedQ.files.includes("u2-scanned-invoice.jpg"),
    { scanStatus: scanDoc?.status, processing: unprocessedQ.processing, files: unprocessedQ.files });
  check("concurrency", "4. another practice's question is served meanwhile, from its own documents only", otherFirm.http === 201
    && otherFirm.files.every((f) => f === "u4-services-agreement.pdf") && otherFirm.files.length > 0, { status: otherFirm.status, generation: otherFirm.generation, files: otherFirm.files });

  scanDoc = await settle(people.ownerA, A.workspace, sent.id);
  check("concurrency", "5. the new document is published", scanDoc?.status === "ready", { status: scanDoc?.status, problem: scanDoc?.problem?.code });
  const after = await ask(people.ownerA, A.workspace, "Who is the buyer on invoice PCS-7714?");
  check("concurrency", "6. once Ready it is searchable", after.files.includes("u2-scanned-invoice.jpg"), { status: after.status, generation: after.generation, files: after.files });
  const again = await ask(people.ownerA, A.workspace, "Who is the buyer on invoice PCS-7714?");
  check("concurrency", "7. the same question again reuses the evidence", again.retrieval === "reused", { retrieval: again.retrieval, generation: again.generation, ms: again.ms });

  const copy = await upload(people.ownerA, A.workspace, "renamed-copy.jpg", scan, "image/jpeg");
  const listed = await documents(people.ownerA, A.workspace);
  const dupQ = await ask(people.ownerA, A.workspace, "Who is the buyer on invoice PCS-7714?");
  check("concurrency", "8-9. identical bytes under another name make no new document and no second search hit",
    copy.duplicate === true && listed.length === 3 && !listed.some((d) => d.filename === "renamed-copy.jpg") && !dupQ.files.includes("renamed-copy.jpg"),
    { http: copy.status, duplicate: copy.duplicate, documents: listed.length });

  const damaged = await upload(people.ownerA, A.workspace, "damaged-statement.pdf", Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog >>\nthis file stops here"), pdf);
  const failed = await settle(people.ownerA, A.workspace, damaged.id);
  const stillWorks = await ask(people.ownerA, A.workspace, "What is the invoice total of LCR-2231?");
  check("concurrency", "10-11. a damaged file fails alone and search keeps working", failed?.status === "failed" && stillWorks.http === 201 && stillWorks.failed >= 1
    && !stillWorks.files.includes("damaged-statement.pdf"), { status: failed?.status, problem: failed?.problem?.code, question: stillWorks.status });
  const retried = await people.ownerA.call(`/api/documents/${damaged.id}/retry`, { method: "POST" });
  const afterRetry = await settle(people.ownerA, A.workspace, damaged.id);
  const others = (await documents(people.ownerA, A.workspace)).filter((d) => d.id !== damaged.id);
  check("concurrency", "12. retry runs again, fails the same way, and leaves the other documents Ready", retried.status === 202 && retried.data?.document?.status === "queued" && afterRetry?.status === "failed" && afterRetry.attempts >= 1
    && others.every((d) => d.status === "ready"), { retry: retried.status, status: afterRetry?.status, attempts: afterRetry?.attempts });
  check("concurrency", "13. same-practice unassigned client is denied", (await status("accountant", `/api/workspaces/${meridian.id}/documents`)) === 404);
  check("concurrency", "14. cross-practice access is denied", [await status("ownerB", `/api/workspaces/${A.workspace}/documents`),
    await status("ownerB", `/api/workspaces/${A.workspace}/chat`, { method: "POST", body: { question: "buyer" } }), await status("ownerB", `/api/documents/${sent.id}`)].join() === "404,404,404");
  const health2 = await people.ownerA.call(`/api/firms/${A.firm}/metrics`);
  report.disposableMetrics = health2.data?.metrics;

  // Real model questions on the demo clients ---------------------------------------------------------------------
  if (withModel) {
    const cedarQ = await ask(people.ownerB, cedar.id, "How long does Cedar have to file a claim if a cold-chain delivery arrives late?");
    check("model", "Cedar late-page clause", cedarQ.status === "answered" && said(cedarQ, "14 calendar days") && cedarQ.files.some((file) => /agreement/i.test(file)), { status: cedarQ.status, generation: cedarQ.generation, unavailable: cedarQ.unavailable, files: cedarQ.files });
    const paraphrase = await ask(people.ownerB, cedar.id, "If a refrigerated shipment is delayed, what is the window to ask for compensation?");
    check("model", "Cedar paraphrase", paraphrase.status === "answered" && said(paraphrase, "14 calendar days"), { status: paraphrase.status, generation: paraphrase.generation, unavailable: paraphrase.unavailable });
    const juniperQ = await ask(people.ownerA, juniper.id, "Who is the seller on invoice NST-441?");
    check("model", "Juniper steel supplier", juniperQ.status === "answered" && said(juniperQ, "Northforge Steelworks"), { status: juniperQ.status, generation: juniperQ.generation, unavailable: juniperQ.unavailable });
    const meridianQ = await ask(people.ownerA, meridian.id, "Who sold the steel on invoice RM-071, who manufactured it, and what is the manufacturer's GSTIN?");
    check("model", "Meridian seller, manufacturer and registration", meridianQ.status === "answered" && said(meridianQ, "Arcbeam"), { status: meridianQ.status, generation: meridianQ.generation, unavailable: meridianQ.unavailable, claims: meridianQ.claims.length });
    const unsupported = await ask(people.ownerA, juniper.id, "What is Juniper Transit's bank account number?");
    check("model", "unsupported question is not answered", unsupported.status !== "answered", { status: unsupported.status, generation: unsupported.generation });
    const scanQ = await ask(people.ownerA, A.workspace, "What does the handwritten note on invoice PCS-7714 say, and what is its total?");
    check("model", "question on the newly uploaded scan", scanQ.files.includes("u2-scanned-invoice.jpg") && ["answered", "partial"].includes(scanQ.status), { status: scanQ.status, generation: scanQ.generation, unavailable: scanQ.unavailable });
    const cite = cedarQ.citation;
    const page = cite ? await people.ownerB.call(`/api/documents/${cite.documentId}/pages/${cite.page}/image`) : { status: 0 };
    check("model", "citation opens the cited page", page.status === 200 && /image\//.test(page.type), { page: cite?.page, status: page.status });
    const reuse = await ask(people.ownerB, cedar.id, "How long does Cedar have to file a claim if a cold-chain delivery arrives late?");
    check("model", "the same question reuses the answer without a model call", reuse.generation === "reused" && reuse.status === "answered", { generation: reuse.generation, ms: reuse.ms });
  }
} catch (error) {
  check("script", "ran to the end", false, { error: String(error.message).slice(0, 300) });
} finally {
  report.finishedAt = new Date().toISOString();
  report.passed = results.filter((r) => r.pass).length;
  report.total = results.length;
  report.results = results;
  writeFileSync(out, JSON.stringify(report, null, 1));
  console.log(`${report.passed}/${report.total} passed; build ${report.build}; report written to ${out}`);
}
