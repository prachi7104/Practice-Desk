// Release check against a running deployment, signed in as the five demo people. Run it yourself: it needs their
// passwords, which stay in a file outside the repository and are never printed.
//
//   node scripts/verify-release.mjs <config.json> [--model | --model-only] [--out <report.json>]
//
// --model-only signs in, repeats the account checks (no model calls) and asks only the real-model questions, using
// the newest release-check client that holds the Ready scan. It needs one earlier full run.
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
const modelOnly = args.includes("--model-only");
const withModel = modelOnly || args.includes("--model");
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "release-check.json";
const app = config.appUrl.replace(/\/$/, "");
const repo = new URL("..", import.meta.url);
const fixture = (path) => readFileSync(new URL(path, repo));

const results = [];
const t0 = Date.now();
const at = () => +((Date.now() - t0) / 1000).toFixed(1);
// pass === null records a check whose condition could not be observed in this run; it is neither passed nor failed.
function check(group, name, pass, detail = {}) {
  results.push({ group, name, pass: pass === null ? null : !!pass, at: at(), detail });
  console.log(`${pass === null ? "UNOBSERVED" : pass ? "PASS" : "FAIL"}  [${group}] ${name}`);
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
async function ask(session, workspace, question, documentId) {
  const started = Date.now();
  const r = await session.call(`/api/workspaces/${workspace}/chat`, { method: "POST", body: { question, ...(documentId ? { documentId } : {}) } });
  const result = r.data?.message?.result;
  return { http: r.status, ms: Date.now() - started, status: result?.status, unavailable: result?.unavailable, retrieval: result?.retrieval,
    generation: result?.generation, ready: result?.ready, processing: result?.processing, failed: result?.failed,
    missing: result?.answer?.missing ?? [], printed: [...new Set((result?.evidence ?? []).filter((e) => e.fact?.role === "invoice number").map((e) => `${e.filename}: ${e.fact.value}`))],
    files: [...new Set((result?.evidence ?? []).map((e) => e.filename))], claims: result?.answer?.claims?.map((c) => c.text) ?? [],
    cited: (result?.answer?.claims ?? []).map((c) => ({ text: c.text, sources: c.sources.map((source) => {
      const item = (result?.evidence ?? []).find((e) => e.id === source.evidenceId);
      return { file: item?.filename ?? null, page: item?.page ?? null };
    }) })), uncertainty: result?.answer?.uncertainty ?? null,
    citation: result?.evidence?.[0] ? { documentId: result.evidence[0].documentId, page: result.evidence[0].page } : null,
    code: r.data?.error?.code, createdAt: r.data?.message?.createdAt };
}
const digits = (text) => String(text).replace(/\D/g, "");
// A claim that states the text (or, for an amount, its digits) and cites the given file, and page if given.
const cited = (reply, text, file, page = null, { amount = false } = {}) => reply.cited.some((claim) =>
  (amount ? digits(claim.text).includes(digits(text)) : claim.text.toLowerCase().includes(text.toLowerCase()))
  && claim.sources.some((source) => file.test(source.file ?? "") && (page === null || source.page === page)));
// The app allows a fixed number of model calls a minute across the service, and answers "busy" without calling the
// model when they are used up. A busy answer is retried after the minute has passed, at most twice; the report
// records the wait. Nothing is retried for any other reason.
async function askModel(session, workspace, question, documentId) {
  let reply = await ask(session, workspace, question, documentId);
  let waited = 0;
  for (let attempt = 0; attempt < 2 && reply.unavailable === "busy"; attempt += 1) {
    await wait(62_000); waited += 62;
    reply = await ask(session, workspace, question, documentId);
  }
  return { ...reply, waited };
}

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

  let A;
  if (modelOnly) {
    // The newest release-check client in which the scan is Ready.
    const practiceA = (await firmsOf("ownerA")).find((f) => f.name === "Release check A" && f.role === "owner");
    const clients = practiceA ? (await spaces("ownerA", practiceA.id)).sort((x, y) => y.name.localeCompare(x.name)) : [];
    for (const client of clients) {
      if ((await documents(people.ownerA, client.id)).some((d) => d.filename === "u2-scanned-invoice.jpg" && d.status === "ready")) { A = { firm: practiceA.id, workspace: client.id }; break; }
    }
    check("model", "setup: a release-check client with the Ready scan", !!A);
  } else {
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
  A = await practice("ownerA", "Release check A");
  const B = await practice("ownerB", "Release check B");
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
  // Overlap: questions answered while a multi-page scan is still being read ---------------------------------------
  // A fresh client keeps the earlier damaged file out of scope, so answers can be reused there. The proof does not
  // rest on a successful response: the scan is seen in Processing, with pages left, before the questions are sent and
  // again after every answer has returned, and each question's server time precedes the scan's server Ready time.
  const overlapSpace = await people.ownerA.call(`/api/firms/${A.firm}/workspaces`, { method: "POST", body: { name: `Overlap client ${stamp}` } });
  const O = overlapSpace.data?.id;
  const base = await upload(people.ownerA, O, "u1-ceramics-invoice.pdf", invoice, pdf);
  const baseDoc = await settle(people.ownerA, O, base.id);
  const RUN = "DR-8803", SCAN = "overlap-delivery-register.pdf";
  const prepared = [
    { who: "ownerA", workspace: O, question: "What is the invoice total of LCR-2231?" },
    { who: "ownerA", workspace: O, question: `Which vehicle made delivery run ${RUN}?` },
    { who: "ownerB", workspace: B.workspace, question: "Under clause 5.1, how much notice is needed to end the agreement?" },
  ];
  const timeline = [];
  const mark = (event, data = {}) => timeline.push({ event, clientTime: new Date().toISOString(), ...data });
  const register = await upload(people.ownerA, O, SCAN, fixture("evaluation/release/fixtures/" + SCAN), pdf);
  mark("scan uploaded", { http: register.status });
  const scanState = async () => (await documents(people.ownerA, O)).find((d) => d.id === register.id);
  let before = null;
  for (const end = Date.now() + 120_000; Date.now() < end;) {
    const doc = await scanState();
    if (doc?.status === "processing" && (doc.pageCount === null || doc.pagesDone < doc.pageCount)) { before = doc; break; }
    if (doc && ["ready", "failed"].includes(doc.status)) break;
    await wait(200);
  }
  mark("processing observed", { status: before?.status, pagesDone: before?.pagesDone, pageCount: before?.pageCount });
  let answers = [], afterDoc = null;
  if (before) {
    answers = await Promise.all(prepared.map(async ({ who, workspace, question }) => {
      const sentAt = new Date().toISOString();
      const answer = await ask(people[who], workspace, question);
      return { ...answer, who, sentAt, receivedAt: new Date().toISOString() };
    }));
    afterDoc = await scanState();
    mark("processing re-checked after all answers", { status: afterDoc?.status, pagesDone: afterDoc?.pagesDone, pageCount: afterDoc?.pageCount });
  }
  const progress = [];
  let published = null;
  // A busy model sends a page back to the queue with a retry time, and the scheduler resumes it within minutes.
  for (const end = Date.now() + 420_000; Date.now() < end;) {
    const doc = await scanState();
    const last = progress.at(-1);
    if (doc && (!last || last.status !== doc.status || last.pagesDone !== doc.pagesDone)) progress.push({ status: doc.status, pagesDone: doc.pagesDone, clientTime: new Date().toISOString() });
    if (doc && ["ready", "failed"].includes(doc.status)) { published = doc; break; }
    await wait(500);
  }
  const [sameReady, sameScan, otherFirmQ] = answers;
  const overlapped = !!before && afterDoc?.status === "processing";
  // Each question's server time must precede the scan's server Ready time; if the scan is still not Ready, it does.
  const serverOrdered = answers.length === 3 && answers.every((a) => a.createdAt
    && (!published?.readyAt || Date.parse(a.createdAt) < Date.parse(published.readyAt)));
  report.overlap = {
    observed: overlapped && serverOrdered, scanCreatedAt: published?.createdAt ?? null, scanReadyAt: published?.readyAt ?? null,
    timeline, progress,
    questions: answers.map((a) => ({ who: a.who, sentAt: a.sentAt, receivedAt: a.receivedAt, serverCreatedAt: a.createdAt, ms: a.ms,
      snapshot: { ready: a.ready, processing: a.processing, failed: a.failed }, retrieval: a.retrieval, generation: a.generation, status: a.status, files: a.files })),
  };
  check("overlap", "questions ran while the scan was Processing (seen before sending and after all answers; server times before Ready)",
    overlapped && serverOrdered ? true : null, { before: before?.pagesDone ?? null, after: afterDoc?.status ?? null, pages: before?.pageCount ?? null, serverOrdered });
  if (answers.length === 3) {
    check("overlap", "same-practice question used only the Ready document, with the scan counted as Processing",
      baseDoc?.status === "ready" && sameReady.http === 201 && sameReady.processing === 1 && sameReady.files.length > 0 && sameReady.files.every((f) => f === "u1-ceramics-invoice.pdf"),
      { processing: sameReady.processing, ready: sameReady.ready, status: sameReady.status, files: sameReady.files });
    check("overlap", "a question about the unpublished scan found none of its text", sameScan.http === 201 && sameScan.processing === 1 && !sameScan.files.includes(SCAN),
      { processing: sameScan.processing, status: sameScan.status, files: sameScan.files });
    check("overlap", "the other practice's concurrent question used only its own documents", otherFirmQ.http === 201 && otherFirmQ.processing === 0
      && otherFirmQ.files.length > 0 && otherFirmQ.files.every((f) => f === "u4-services-agreement.pdf"), { processing: otherFirmQ.processing, files: otherFirmQ.files });
  }
  if (published?.status === "ready") {
    const fresh = await ask(people.ownerA, O, `Which vehicle made delivery run ${RUN}?`);
    check("overlap", "after publication the scan is searchable and the earlier evidence is not reused", fresh.files.includes(SCAN) && fresh.retrieval === "fresh" && fresh.processing === 0,
      { retrieval: fresh.retrieval, status: fresh.status, generation: fresh.generation, ready: fresh.ready, files: fresh.files });
    const repeat = await ask(people.ownerA, O, `Which vehicle made delivery run ${RUN}?`);
    check("overlap", "asking again reuses the new evidence" + (fresh.status === "answered" ? " and answer" : ""),
      repeat.retrieval === "reused" && (fresh.status !== "answered" || repeat.generation === "reused"), { retrieval: repeat.retrieval, generation: repeat.generation, ms: repeat.ms });
  } else check("overlap", "the scan was published", false, { status: published?.status, problem: published?.problem?.code });

  const health2 = await people.ownerA.call(`/api/firms/${A.firm}/metrics`);
  report.disposableMetrics = health2.data?.metrics;
  // The steps above use most of a minute's model calls; let the per-minute budget recover before the questions.
  if (withModel) await wait(62_000);
  }

  // Real model questions on the demo clients ---------------------------------------------------------------------
  if (withModel) {
    // Each check names every part the question asks for, and the file (and page) its claim must cite.
    const cedarQ = await askModel(people.ownerB, cedar.id, "How long does Cedar have to file a claim if a cold-chain delivery arrives late?");
    check("model", "Cedar late-page clause", cedarQ.status === "answered" && cited(cedarQ, "14 calendar days", /agreement/i, 13),
      { status: cedarQ.status, generation: cedarQ.generation, unavailable: cedarQ.unavailable, waited: cedarQ.waited, files: cedarQ.files, cited: cedarQ.cited.map((c) => c.sources) });
    const paraphrase = await askModel(people.ownerB, cedar.id, "If a refrigerated shipment is delayed, what is the window to ask for compensation?");
    check("model", "Cedar paraphrase", paraphrase.status === "answered" && cited(paraphrase, "14 calendar days", /agreement/i, 13),
      { status: paraphrase.status, generation: paraphrase.generation, unavailable: paraphrase.unavailable, waited: paraphrase.waited, cited: paraphrase.cited.map((c) => c.sources) });
    const juniperQ = await askModel(people.ownerA, juniper.id, "Who is the seller on invoice NST-441?");
    check("model", "Juniper steel supplier", juniperQ.status === "answered" && cited(juniperQ, "Northforge Steelworks", /steel[ _]tax[ _]invoice/i),
      { status: juniperQ.status, generation: juniperQ.generation, unavailable: juniperQ.unavailable, waited: juniperQ.waited });
    const meridianQ = await askModel(people.ownerA, meridian.id, "Who sold the steel on invoice RM-071, who manufactured it, and what is the manufacturer's GSTIN?");
    const parts = { seller: cited(meridianQ, "Rivetlane", /steel[ _]distributor[ _]invoice/i), manufacturer: cited(meridianQ, "Arcbeam", /steel[ _]distributor[ _]invoice|manufacturer[ _]registration/i),
      gstin: cited(meridianQ, "05DEMOX0105A1ZX", /manufacturer[ _]registration/i), wrongGstin: meridianQ.claims.some((c) => (c.match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]\b/g) ?? []).some((g) => g !== "05DEMOX0105A1ZX")) };
    check("model", "Meridian seller, manufacturer and registration", meridianQ.status === "answered" && parts.seller && parts.manufacturer && parts.gstin && !parts.wrongGstin,
      { status: meridianQ.status, generation: meridianQ.generation, unavailable: meridianQ.unavailable, waited: meridianQ.waited, claims: meridianQ.claims.length, missing: meridianQ.missing, parts });
    const unsupported = await askModel(people.ownerA, juniper.id, "What is Juniper Transit's bank account number?");
    check("model", "unsupported question is not answered", unsupported.status !== "answered", { status: unsupported.status, generation: unsupported.generation, waited: unsupported.waited });
    const scanQ = await askModel(people.ownerA, A?.workspace, "What does the handwritten note on invoice PCS-7714 say, and what is its total?");
    const scanParts = { note: cited(scanQ, "rate with Ravi", /u2-scanned-invoice/), total: cited(scanQ, "21,971.00", /u2-scanned-invoice/, null, { amount: true }) };
    check("model", "question on the newly uploaded scan", ["answered", "partial"].includes(scanQ.status) && scanParts.note && scanParts.total,
      { status: scanQ.status, generation: scanQ.generation, unavailable: scanQ.unavailable, waited: scanQ.waited, uncertainty: scanQ.uncertainty, missing: scanQ.missing, parts: scanParts, files: scanQ.files,
        // The number is read from a blurred scan. If it was misread, no document prints PCS-7714 and a refusal is correct.
        printed: scanQ.printed });
    // The same two parts, asked about the opened document instead of by its number.
    const scanDoc = (await documents(people.ownerA, A?.workspace)).find((d) => d.filename === "u2-scanned-invoice.jpg" && d.status === "ready");
    const openQ = await askModel(people.ownerA, A?.workspace, "What does the handwritten note on this invoice say, and what is its total?", scanDoc?.id);
    const openParts = { note: cited(openQ, "rate with Ravi", /u2-scanned-invoice/), total: cited(openQ, "21,971.00", /u2-scanned-invoice/, null, { amount: true }) };
    check("model", "the same scan asked about as the opened document", !!scanDoc && openQ.status === "partial" && openQ.uncertainty === "review_required" && openParts.note && openParts.total,
      { status: openQ.status, generation: openQ.generation, unavailable: openQ.unavailable, waited: openQ.waited, uncertainty: openQ.uncertainty, missing: openQ.missing, parts: openParts });
    const cite = cedarQ.citation;
    const page = cite ? await people.ownerB.call(`/api/documents/${cite.documentId}/pages/${cite.page}/image`) : { status: 0 };
    check("model", "citation opens the cited page", page.status === 200 && /image\//.test(page.type), { page: cite?.page, status: page.status });
    const reuse = await ask(people.ownerB, cedar.id, "How long does Cedar have to file a claim if a cold-chain delivery arrives late?");
    check("model", "the same question reuses the answer without a model call", reuse.generation === "reused" && reuse.status === "answered" && reuse.claims.join() === cedarQ.claims.join(),
      { generation: reuse.generation, ms: reuse.ms, firstAnswer: cedarQ.status });
  }
} catch (error) {
  check("script", "ran to the end", false, { error: String(error.message).slice(0, 300) });
} finally {
  report.finishedAt = new Date().toISOString();
  report.passed = results.filter((r) => r.pass === true).length;
  report.unobserved = results.filter((r) => r.pass === null).length;
  report.total = results.length;
  report.results = results;
  writeFileSync(out, JSON.stringify(report, null, 1));
  console.log(`${report.passed}/${report.total} passed${report.unobserved ? `, ${report.unobserved} unobserved` : ""}; build ${report.build}; report written to ${out}`);
}
