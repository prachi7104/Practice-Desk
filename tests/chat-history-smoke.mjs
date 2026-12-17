// Opt-in Chromium regression. Use a disposable local Supabase stack seeded with the Cedar fixtures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const local = "http://127.0.0.1:3159";
const api = "http://127.0.0.1:54321";
const connection = new URL(process.env.PHASE4_DATABASE);
assert.equal(connection.hostname, "127.0.0.1");
assert.equal(connection.port, "54322");
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, api);
const { accountant, firm, cedar, agreement } = JSON.parse(readFileSync(process.env.PHASE4_ACTORS, "utf8"));
const { chromium } = createRequire(import.meta.url)(process.env.PHASE4_PLAYWRIGHT_CORE);
const db = (statement) => execFileSync(process.env.PHASE4_PSQL ?? "psql",
  [connection.href, "-XqAt", "-v", "ON_ERROR_STOP=1"], { input: statement, encoding: "utf8", timeout: 10_000 }).trim();
const q = (text) => "'" + String(text).replaceAll("'", "''") + "'";
const json = (value) => q(JSON.stringify(value)) + "::jsonb";
const generation = Number(db("select index_generation from public.documents where id=" + q(agreement)));
assert.ok(generation > 0, "The test needs a Ready agreement");
const snapshot = JSON.parse(db("select private.chat_snapshot(" + q(cedar) + "," + q(firm) + ",null);"));
const question = "History regression " + randomUUID();
const original = "The filing deadline is 14 calendar days.";
const evidence = { id: "history-proof", documentId: agreement, filename: "vendor agreement.pdf", generation, page: 13,
  lineStart: 10, lineEnd: 10, box: null, approx: false, kind: "clause", section: "13.2",
  text: original, context: null, fact: null };
const answer = { status: "answered", uncertainty: null, claims: [{ text: original, sources: [{ evidenceId: evidence.id, quote: original }] }] };
const result = { answerVersion: "source-bound-3", status: "answered", ready: snapshot.ready, processing: snapshot.processing,
  failed: snapshot.failed, answer, evidence: [evidence], unavailable: null, retrieval: "fresh", generation: "fresh", elapsedMs: 1 };
db("select public.chat_finish(" + [q(accountant.id), q(cedar), "null", json(snapshot),
  q("review"), q("review"), q(question), json(result), "null", "null"].join(",") + ");");

const browser = await chromium.launch({ executablePath: process.env.PHASE4_CHROME, args: ["--disable-background-networking"] });
let generationChanged = false;
try {
  const context = await browser.newContext();
  await context.route("**/*", (route) => [local, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(local + "/signin");
  await page.locator("#email").fill(accountant.email);
  await page.locator("#password").fill(accountant.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/firms");
  await page.goto(local + "/w/" + cedar + "/chat");
  const exchange = page.getByRole("region", { name: "Selected question" }).filter({ has: page.getByRole("heading", { name: question }) });
  const citation = exchange.getByRole("link", { name: /vendor agreement/ }).first();
  await citation.waitFor();
  const href = await citation.getAttribute("href");
  assert.equal(new URL(href, local).searchParams.get("generation"), String(generation));

  db("begin; update public.documents set index_generation = index_generation + 1 where id=" + q(agreement) +
    "; update public.workspaces set index_version = index_version + 1 where id=" + q(cedar) + "; commit;");
  generationChanged = true;
  await exchange.getByText("This answer is superseded. Ask again to see current evidence.").waitFor({ timeout: 20_000 });
  assert.equal(await exchange.getByRole("link", { name: /vendor agreement/ }).count(), 0);
  await exchange.getByRole("button", { name: "Use this question" }).click();
  assert.equal(await page.getByLabel("Question").inputValue(), question);

  const image = await context.request.get(local + "/api/documents/" + agreement + "/pages/13/image?v=" + generation);
  assert.equal(image.status(), 404);
  await page.goto(new URL(href, local).href);
  await page.getByRole("heading", { name: "Citation superseded" }).waitFor();
  console.info("Mounted polling refreshed stale history, hid citations, restored the question, and refused the stale inspector and page image.");
} finally {
  await browser.close();
  if (generationChanged) db("update public.documents set index_generation = " + generation + " where id=" + q(agreement) +
    " and index_generation = " + (generation + 1));
  db("delete from private.chat_messages where workspace_id=" + q(cedar) + " and question=" + q(question));
}
