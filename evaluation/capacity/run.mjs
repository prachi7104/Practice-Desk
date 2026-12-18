// Local capacity run: 50 unique PDFs into one new client through the real UI (20 per selection, as the browser
// allows), the 51st refused, then questions over the full client. Prints timings and outcomes only.
import { createRequire } from "node:module";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)(process.env.PD_PLAYWRIGHT);
const [seedPath, dir, out] = process.argv.slice(2);
const { people, firms } = JSON.parse(readFileSync(seedPath, "utf8"));
const local = "http://127.0.0.1:3167";
const files = readdirSync(dir).sort().map((f) => join(dir, f));
const browser = await chromium.launch({ executablePath: process.env.PD_CHROME });
const report = { files: 50, batches: [], ready: 0, failed: 0 };
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(local + "/signin");
  await page.locator("#email").fill(people.ownerA.email);
  await page.locator("#password").fill(people.ownerA.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/firms");
  const name = `Capacity run ${new Date().toISOString().slice(0, 16)}`;
  const ws = await page.evaluate(async ([firm, name]) => {
    const r = await fetch(`/api/firms/${firm}/workspaces`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    const body = await r.json(); return body.workspace?.id ?? body.id;
  }, [firms.a, name]);
  report.workspace = ws;
  await page.goto(`${local}/w/${ws}`);
  await page.waitForLoadState("networkidle");
  const started = Date.now();
  for (const batch of [files.slice(0, 20), files.slice(20, 40), files.slice(40, 50)]) {
    const t = Date.now();
    await page.locator('input[type="file"]').setInputFiles(batch);
    await page.getByRole("row").filter({ hasText: batch.at(-1).split(/[\\/]/).pop() }).first().waitFor({ timeout: 120000 });
    report.batches.push({ files: batch.length, acceptedMs: Date.now() - t });
  }
  const status = async () => page.evaluate(async (ws) => (await (await fetch(`/api/workspaces/${ws}/documents`)).json()), ws);
  let docs;
  for (;;) {
    docs = (await status()).documents;
    const done = docs.filter((d) => d.status === "ready" || d.status === "failed").length;
    if (done === docs.length && docs.length >= 50) break;
    if (Date.now() - started > 15 * 60000) { report.timedOut = true; break; }
    await new Promise((r) => setTimeout(r, 2000));
  }
  report.ready = docs.filter((d) => d.status === "ready").length;
  report.failed = docs.filter((d) => d.status === "failed").length;
  report.allReadyMs = Date.now() - started;
  // The 51st PDF must be refused before anything is stored.
  const before = docs.length;
  await page.locator('input[type="file"]').setInputFiles(files[50]);
  await page.waitForTimeout(4000);
  report.fiftyFirst = { documentsAfter: (await status()).documents.length, before, message: ((await page.locator("body").innerText()).split("\n").find((line) => /limit|full|no more|at most|50/i.test(line) && !/cap-\d/.test(line)) ?? "").slice(0, 200) };
  // Questions over the full client: exact numbers, a party, and one the documents cannot answer.
  report.questions = [];
  for (const question of ["What is the invoice total of CAP-0037?", "Who is the seller on invoice CAP-0012?", "Which invoice is for packing crates type 44?", "What is the bank account for invoice CAP-0005?"]) {
    const t = Date.now();
    const r = await page.evaluate(async ([ws, question]) => { const r = await fetch(`/api/workspaces/${ws}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question }) }); return { status: r.status, body: await r.json() }; }, [ws, question]);
    const result = r.body.message?.result ?? r.body.result ?? null;
    report.questions.push({ question, http: r.status, ms: Date.now() - t, status: result?.status, generation: result?.generation, retrieval: result?.retrieval,
      answer: result?.answer?.claims?.map((c) => c.text) ?? null, firstEvidence: result?.evidence?.[0] ? `${result.evidence[0].filename} p${result.evidence[0].page}` : null });
  }
} finally { await browser.close(); }
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
