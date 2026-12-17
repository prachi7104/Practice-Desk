// Retrieval and answer-validation benchmark, run against a database that holds the benchmark corpus (see README).
// It calls the same database functions and the same evidence assembly and answer checks as the chat route, as a
// named owner, and makes no model call. Retrieval is scored separately from answer validation.
//   BENCH_SUPABASE_URL=… BENCH_SUPABASE_SECRET=… BENCH_PEOPLE=<json with ownerA.id, ownerB.id> npm run eval:retrieval
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { deterministicSelection } from "@/lib/answers/deterministic";
import { eligibleExcerpts, validateAnswer } from "@/lib/answers/grounding";
import { assembleEvidence } from "@/lib/retrieval/assemble";
import { candidateSchema, type Candidate, type Evidence } from "@/lib/retrieval/evidence";
import { queryTerms, requestedParties, wantsDeadline, wantsIdentifiers } from "@/lib/retrieval/query";
import { conflictFixtures } from "./corpus";
import { QUESTIONS, type Gold, type Question } from "./questions";

const URL = process.env.BENCH_SUPABASE_URL, SECRET = process.env.BENCH_SUPABASE_SECRET, PEOPLE = process.env.BENCH_PEOPLE;
const WORKSPACES = { bench: "Retrieval Benchmark (synthetic)", juniper: "Juniper Transit", meridian: "Meridian Venue Works", cedar: "Cedar Fulfilment" };
const plain = (text: string) => text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/\s+/g, " ");
const textOf = (item: Evidence) => plain([item.text, item.context ?? "", item.fact?.value ?? "", item.fact?.name ?? ""].join(" "));
const matches = (item: Evidence, gold: Gold) => item.filename === gold.file && item.page === gold.page && textOf(item).includes(plain(gold.text));

type Row = {
  id: string; split: string; kind: string; supported: boolean; rank: number | null; allWithin: number | null; candidateRank: number | null;
  documentRight: boolean | null; pageRight: boolean | null; files: number; ms: number;
  oracleAccepted: boolean | null; falseAccepted: boolean | null; deterministic: "answered" | "declined" | "wrong";
};

/** What a careful selector would choose: the gold fact, or the whole source sentence that holds the gold text. */
function oracle(evidence: Evidence[], gold: Gold[]) {
  const shown = evidence.filter((entry) => gold.some((g) => matches(entry, g)));
  const fact = shown.find((entry) => entry.fact && gold.some((g) => plain(entry.fact!.value).includes(plain(g.text)) || plain(g.text).includes(plain(entry.fact!.value))));
  if (fact) return { selections: [{ kind: "fact", evidenceId: fact.id, wording: null, roleEvidenceId: null }] };
  for (const item of shown.filter((entry) => !entry.fact)) {
    const sentence = eligibleExcerpts(item).find((s) => gold.some((g) => plain(s).includes(plain(g.text))));
    if (sentence) return { selections: [{ kind: "excerpt", evidenceId: item.id, wording: sentence, roleEvidenceId: null }] };
  }
  return null;
}

/** A plausible wrong choice: each of the top three items on its own, as a fact or its first sentence. */
function adversarial(evidence: Evidence[]): unknown[] {
  return evidence.slice(0, 3).flatMap((item): unknown[] => item.fact ? [{ selections: [{ kind: "fact", evidenceId: item.id, wording: null, roleEvidenceId: null }] }]
    : eligibleExcerpts(item).slice(0, 1).map((wording) => ({ selections: [{ kind: "excerpt", evidenceId: item.id, wording, roleEvidenceId: null }] })));
}

it.runIf(Boolean(URL && SECRET && PEOPLE))("retrieval benchmark", async () => {
  mkdirSync("evaluation/retrieval/fixtures", { recursive: true });
  for (const [name, bytes] of Object.entries(conflictFixtures())) writeFileSync(`evaluation/retrieval/fixtures/${name}`, bytes);
  // Ids come from the setup file, because only the database functions, not the tables, are open to the server key.
  const setup = JSON.parse(readFileSync(PEOPLE!, "utf8")) as { people: Record<"ownerA" | "ownerB", { id: string }>; workspaces: Record<string, string>; documents: Record<string, string> };
  const people = setup.people;
  const db = createClient(URL!, SECRET!, { auth: { persistSession: false } });
  const ids = Object.fromEntries(Object.entries(WORKSPACES).map(([key, name]) => [key, setup.workspaces[name]!]));
  const names = Object.fromEntries(Object.entries(WORKSPACES).map(([key, name]) => [ids[key], name]));
  const documentId = async (workspace: string, filename: string) => setup.documents[`${names[workspace]}/${filename}`] ?? null;

  async function ask(question: Question) {
    const actor = people[question.actor ?? "ownerA"].id, workspace = ids[question.workspace]!;
    const scope = { p_actor: actor, p_workspace: workspace, p_document: question.scope ? await documentId(workspace, question.scope) : null };
    const opened = await db.rpc("chat_read_cache", { ...scope, p_key: randomBytes(16).toString("hex"), p_answer_key: randomBytes(16).toString("hex") });
    if (opened.error) throw new Error(`${question.id}: ${opened.error.code}`);
    const { direct, expanded, exact } = queryTerms(question.question);
    const retrieve = () => db.rpc("chat_retrieve", { ...scope, p_snapshot: opened.data.snapshot, p_direct: direct, p_expanded: expanded, p_exact: exact,
      p_roles: requestedParties(question.question).roles, p_temporal: wantsDeadline(question.question), p_identifiers: wantsIdentifiers(question.question) });
    await retrieve(); // warm
    const started = performance.now();
    const { data, error } = await retrieve();
    const ms = performance.now() - started;
    if (error) throw new Error(`${question.id}: ${error.code}`);
    return { candidates: (data as unknown[]).map((row) => candidateSchema.parse(row)) as Candidate[], ms };
  }

  const rows: Row[] = [];
  const debug: unknown[] = [];
  for (const question of QUESTIONS) {
    const { candidates, ms } = await ask(question);
    const evidence = assembleEvidence(candidates, question.question);
    const supported = question.gold.length > 0;
    const first = evidence.findIndex((item) => question.gold.some((gold) => matches(item, gold)));
    const ranks = question.gold.map((gold) => evidence.findIndex((item) => matches(item, gold)));
    const candidateFirst = candidates.findIndex((item) => question.gold.some((gold) => matches(item, gold)));
    const top = evidence[0];
    const selection = supported ? oracle(evidence, question.gold) : null;
    const accepted = (value: unknown) => validateAnswer(value, evidence, question.question);
    const oracleAnswer = selection ? accepted(selection) : null;
    const falseAccepted = supported ? null : adversarial(evidence).some((choice) => accepted(choice) !== null);
    const fixed = deterministicSelection(question.question, evidence);
    const fixedAnswer = fixed ? accepted(fixed) : null;
    const rightClaim = !!fixedAnswer && fixedAnswer.answer.claims.some((claim) => question.gold.some((gold) => plain(claim.text).includes(plain(gold.text))));
    rows.push({
      id: question.id, split: question.split, kind: question.kind, supported,
      rank: supported && first >= 0 ? first + 1 : null,
      allWithin: supported && ranks.every((rank) => rank >= 0) ? Math.max(...ranks) + 1 : null,
      candidateRank: supported && candidateFirst >= 0 ? candidateFirst + 1 : null,
      documentRight: supported && top ? question.gold.some((gold) => gold.file === top.filename) : null,
      pageRight: supported && top ? question.gold.some((gold) => gold.file === top.filename && gold.page === top.page) : null,
      files: new Set(evidence.map(({ filename }) => filename)).size, ms,
      oracleAccepted: supported ? !!oracleAnswer && oracleAnswer.answer.claims.some((claim) => question.gold.some((gold) => plain(claim.text).includes(plain(gold.text)))) : null,
      falseAccepted,
      deterministic: !fixedAnswer ? "declined" : supported && rightClaim ? "answered" : "wrong",
    });
    if (process.env.BENCH_DEBUG) debug.push({ id: question.id, oracle: selection, oracleAnswer: oracleAnswer?.answer ?? null,
      falseAccepted: supported ? null : adversarial(evidence).map((choice) => accepted(choice)?.answer.claims.map((claim) => claim.text) ?? null),
      evidence: evidence.map((item) => [item.kind, item.filename, item.page, item.section, item.fact ? `${item.fact.kind}/${item.fact.role}=${item.fact.value}${item.fact.review ? " (review)" : ""}` : item.text.slice(0, 90)]) });
    // Isolation: another client's document never appears in this client's evidence.
    if (question.kind === "isolation") expect(evidence.filter((item) => item.filename === "Steel tax invoice.pdf")).toEqual([]);
  }

  // Authorization: another practice's client, and a document from another client named as the scope, are refused.
  const crossFirm = await db.rpc("chat_read_cache", { p_actor: people.ownerA.id, p_workspace: ids.cedar, p_document: null, p_key: "x", p_answer_key: "y" });
  const foreignDocument = await documentId(ids.juniper!, "Steel tax invoice.pdf");
  const forgedScope = await db.rpc("chat_read_cache", { p_actor: people.ownerA.id, p_workspace: ids.bench, p_document: foreignDocument, p_key: "x", p_answer_key: "y" });
  const denials = { crossFirm: crossFirm.error?.code ?? "allowed", forgedScope: forgedScope.error?.code ?? "allowed" };

  if (process.env.BENCH_DEBUG) writeFileSync(process.env.BENCH_DEBUG, JSON.stringify(debug, null, 1));
  const report = summarise(rows, denials);
  mkdirSync("evaluation/retrieval/results", { recursive: true });
  writeFileSync("evaluation/retrieval/results/benchmark.md", report);
  writeFileSync("evaluation/retrieval/results/benchmark.json", JSON.stringify({ denials, rows }, null, 1));
  expect(denials.crossFirm).not.toBe("allowed");
  expect(denials.forgedScope).not.toBe("allowed");
  expect(rows.filter((row) => row.deterministic === "wrong").map((row) => row.id)).toEqual([]);
}, 600_000);

function summarise(rows: Row[], denials: Record<string, string>) {
  const pct = (a: number, b: number) => (b ? `${a}/${b} (${((a / b) * 100).toFixed(1)}%)` : "–");
  const block = (label: string, set: Row[]) => {
    const supported = set.filter((row) => row.supported), unsupported = set.filter((row) => !row.supported);
    const within = (k: number) => supported.filter((row) => row.rank !== null && row.rank <= k).length;
    const mrr = supported.reduce((sum, row) => sum + (row.rank ? 1 / row.rank : 0), 0) / (supported.length || 1);
    const sorted = set.map(({ ms }) => ms).sort((a, b) => a - b);
    const fixed = supported.filter((row) => row.deterministic === "answered").length;
    return [
      `### ${label}: ${set.length} questions (${supported.length} answerable, ${unsupported.length} not answerable)`, "",
      "| Measure | Result |", "|---|---|",
      `| Recall@1 (gold evidence first) | ${pct(within(1), supported.length)} |`,
      `| Recall@3 | ${pct(within(3), supported.length)} |`,
      `| Recall@5 | ${pct(within(5), supported.length)} |`,
      `| Recall@8 (all evidence shown) | ${pct(within(8), supported.length)} |`,
      `| Every gold item shown, for questions with several | ${pct(supported.filter((row) => row.allWithin !== null).length, supported.length)} |`,
      `| Mean reciprocal rank | ${mrr.toFixed(3)} |`,
      `| First evidence from the right document | ${pct(supported.filter((row) => row.documentRight).length, supported.length)} |`,
      `| First evidence from the right page | ${pct(supported.filter((row) => row.pageRight).length, supported.length)} |`,
      `| Answer checks accept a correct selection (oracle) | ${pct(supported.filter((row) => row.oracleAccepted).length, supported.length)} |`,
      `| Answer checks accept a plausible wrong selection, unanswerable questions | ${pct(unsupported.filter((row) => row.falseAccepted).length, unsupported.length)} |`,
      `| Appropriate abstention on unanswerable questions | ${pct(unsupported.filter((row) => !row.falseAccepted && row.deterministic === "declined").length, unsupported.length)} |`,
      `| Answered without a model (deterministic path), answerable questions | ${pct(fixed, supported.length)} |`,
      `| Deterministic answers that were wrong | ${pct(set.filter((row) => row.deterministic === "wrong").length, set.length)} |`,
      `| Retrieval time, median / slowest (ms, warm, local) | ${sorted.length ? `${sorted[Math.floor(sorted.length / 2)]!.toFixed(0)} / ${sorted.at(-1)!.toFixed(0)}` : "–"} |`, "",
    ].join("\n");
  };
  const table = rows.map((row) => `| ${row.id} | ${row.split} | ${row.kind} | ${row.supported ? row.rank ?? "missed" : "–"} | ${row.supported ? row.candidateRank ?? "missed" : "–"} | ${row.files} | ${row.oracleAccepted ?? "–"} | ${row.falseAccepted ?? "–"} | ${row.deterministic} | ${row.ms.toFixed(0)} |`);
  return [
    "# Retrieval benchmark", "",
    "Local disposable database, production retrieval functions and evidence assembly, no model calls. \"Oracle\" is the selection a careful reader would make from the evidence shown; it measures the answer checks, not a model. Questions and splits are in `evaluation/retrieval/questions.ts`.", "",
    block("Held-out", rows.filter((row) => row.split === "held-out")),
    block("Held-out 2 (written after the answer-check fixes)", rows.filter((row) => row.split === "held-out-2")),
    block("Tuning", rows.filter((row) => row.split === "tuning")),
    block("All", rows), "",
    `Authorization: another practice's client → \`${denials.crossFirm}\`; another client's document named as the scope → \`${denials.forgedScope}\`.`, "",
    "| Id | Split | Kind | Rank shown | Rank before assembly | Files in evidence | Oracle accepted | Wrong selection accepted | Deterministic | ms |",
    "|---|---|---|---|---|---|---|---|---|---|", ...table, "",
  ].join("\n");
}

