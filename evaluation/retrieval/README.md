# Retrieval and answer-check benchmark

46 questions over the synthetic corpus (`evaluation/unfamiliar/fixtures/` plus two conflicting policy copies made
by `corpus.ts`) and four questions over supplied fixtures already processed in a local stack. It calls the same
database functions (`chat_read_cache`, `chat_retrieve`) as the chat route, as a named owner, then the same evidence
assembly and answer checks. **It makes no model call.** Retrieval is scored separately from answer validation:

- **Retrieval**: the rank at which evidence from the right file and page, containing the gold text, is shown (at most
  8 items are shown).
- **Answer checks**: an *oracle* selection, the fact or whole sentence a careful reader would pick from the evidence
  shown, must be accepted; for unanswerable questions, each of the top three items selected on its own must be
  refused. This measures the server's checks, not a model's choices.
- **Deterministic answers**: questions answered from published facts without any model (see LLD), and whether any
  of them was wrong.

Questions are in [`questions.ts`](questions.ts): 9 tuning, 27 held-out, and 10 in a second held-out set written after
the first held-out run had shown two answer-check gaps and before the fixes were scored.

## Running it

It needs a Practice Desk database holding the corpus: upload the nine files to a client named "Retrieval Benchmark
(synthetic)" (any upload path works; the scan needs its saved model answer or a live call). Then:

```bash
BENCH_SUPABASE_URL=… BENCH_SUPABASE_SECRET=… BENCH_PEOPLE=setup.json npm run eval:retrieval
```

`setup.json` holds the owner ids and the workspace and document ids by name (the server key may call the functions
but not read the tables). The four fixture questions need the supplied fixtures in the demo clients; without them
those rows are reported as missed. These figures are from the local disposable stack, not production.

## Results

[`results/before-answer-fixes.md`](results/before-answer-fixes.md)
is the same harness with the answer-check changes below reverted. The table below compares it with the run after those changes, before the ranking change described further down.

| | Held-out (27) before | after | Held-out 2 (10) before | after |
|---|---|---|---|---|
| Recall@1 | 13/22 | 13/22 | 3/7 | 3/7 |
| Recall@3 | 17/22 | 17/22 | 3/7 | 4/7 |
| Recall@5 | 18/22 | 19/22 | 5/7 | 6/7 |
| Recall@8 (all shown) | 20/22 | 21/22 | 5/7 | 6/7 |
| Mean reciprocal rank | 0.699 | 0.710 | 0.493 | 0.564 |
| First evidence from the right document / page | 21/22 / 21/22 | 21/22 / 21/22 | 7/7 / 7/7 | 7/7 / 7/7 |
| Correct selection accepted (oracle) | 7/22 | 13/22 | 3/7 | 5/7 |
| Wrong selection accepted, unanswerable questions | **2/5** | **0/5** | **2/3** | **0/3** |
| Answered without a model | 3/22 | 3/22 | 2/7 | 2/7 |
| Deterministic answers that were wrong | 0 | 0 | 0 | 0 |
| Median retrieval time, warm, local | 24 ms | 20 ms | 27 ms | 20 ms |

Authorization in the same run: another practice's client and another client's document named as the scope are both
refused with `PD404`, and a question whose answer exists only in another client of the same practice shows none of
that client's documents.

## What changed because of it

The first held-out run found two ways a plausible wrong fact passed the checks:

1. "Who is the seller on invoice NST-441?", asked in a client that does not hold NST-441, accepted the seller of a
   *different* invoice. Now a fact answers a question that names a document number only if that document (or, for a
   linked registration, the document that links to it) prints the number in the evidence.
2. "Why was invoice BW-5520 cancelled?" accepted "invoice number · BW-5520". A document number the question already
   states is now never its answer.

Two more general fixes: a clause sentence that starts with its number ("9.1 Damage … must be reported …") can now
be quoted (a full stop between digits no longer ends the sentence), and "Who issued invoice X?" now asks for the
seller (only for invoices, bills and credit notes; "issued to" is the buyer). The 11 earlier grounding regressions,
the 23 compatibility tests and the 17 cases replayed from the retrieval experiment still pass.

## After the capacity run

The 50-invoice capacity run (`evaluation/capacity/`) showed that the ranker treated each passage alone. A question
naming invoice CAP-0037 found that invoice's number, but other invoices' totals filled the slots for "total".
Migration `20261219020000_retrieve_named_document.sql` adds one ranking term: passages from a document that prints
a number or code the question names get +3. `RETRIEVAL_VERSION` is now `bm25-4`, so cached evidence from the old
ranking is not reused. [`results/benchmark.md`](results/benchmark.md) is the run after this change. Compared with
the run before it:

| | Held-out (27) | Held-out 2 (10) | Tuning (9) |
|---|---|---|---|
| Recall@8 | 21/22 → 21/22 | 6/7 → 7/7 | 8/8 → 8/8 |
| Correct selection accepted (oracle) | 13/22 → 15/22 | 5/7 → 5/7 | 6/8 → 6/8 |
| Wrong selection accepted | 0/5 → 0/5 | 0/3 → 0/3 | 0/1 → 0/1 |
| Answered without a model | 3/22 → 4/22 | 2/7 → 2/7 | 1/8 → 1/8 |
| Deterministic answers that were wrong | 0 → 0 | 0 → 0 | 0 → 0 |

Questions whose rank changed:

- B20, "Who is the buyer on invoice LCR-2231?", moved from rank 7 to rank 2 and is now answered from facts.
- B22, "Who issued invoice BW-5520?", moved from rank 4 to rank 2.
- B36 moved from rank 5 to rank 2, and B34 moved from unranked to rank 7.
- F01, the Juniper steel supplier, moved from rank 3 to rank 7. It is still within the evidence shown.

## Decisions

- **Keep BM25 and structured facts; no embeddings.** Held-out recall@8 is 21/22 here and median retrieval 20 ms. The
  one held-out miss (B05, "How much does Tamarind Hotels owe for the ceramics bill?") shares no word with "Amount
  payable" and is the kind of question semantic retrieval would help. The earlier experiment measured hybrid
  retrieval at +10.9 points on its 55-question regression set, at about 3.5 times the latency, with an embedding
  model, vectors and backfills to run on the free tier. Neither benchmark shows a gain large enough to justify that
  here, and neither measured whether hybrid retrieval raises false acceptance. It stays the documented next step.
- **No diversity change.** No question showed one long document crowding out another: every gold item of the two
  multi-document questions is shown, and the one gold item ranked just past the eighth slot (B34, rank 9) lost to
  other documents' seller facts reserved for the requested role, not to a long document. Assembly already keeps one
  slot for a second document.
- **"Who issued invoice X?"** is now answered as a seller question, narrowly, as above.

## Limitations

46 questions over 9 synthetic documents is small, and the documents, questions and application share an author.
Oracle acceptance shows what the checks allow, not what a model would choose. Many refusals are deliberate: the
gold value is in a table row or an address line, which the checks do not quote as a sentence, so the evidence is
shown without a sentence answer. The supplied-fixture rows depend on the local stack's demo data.

## After the first real-model release check

The release check (`scripts/verify-release.mjs`), run locally against real Gemini, found three general gaps. The
answer checks refused every wrong selection, so the gaps cost answers but caused no wrong answers:

- **Role facts from the named document.** "Who is the seller on invoice NST-441?" got another invoice's seller,
  because evidence took the first seller in result order and page spreading had moved the named invoice's seller
  down. Evidence assembly now takes a requested role from a document that prints the named term first. Migration
  `20261219030000_retrieve_named_roles.sql` exempts that fact from page spreading, so it reaches the best 32.
- **A role asked in other words.** "Who sold…" and "who issued invoice X" asked for the seller but did not search
  for seller wording. They now add the role's terms.
- **The printed total's wordings.** An invoice that prints "Amount payable" was not found by "invoice total". The
  wordings that extraction already reads as a total are now one vocabulary group.

`RETRIEVAL_VERSION` is `bm25-5`. Against the `bm25-4` run, no question's rank, acceptance or false acceptance got
worse. F01 moved from rank 7 to 2 and is now answered from facts; B34 moved from 7 to 2; B33's candidate rank
moved from 15 to 4. `tests/unit/chat-fixtures.test.ts` has a busy-page case that fails on the old ranking (it
returns another invoice's seller) and passes on the new one.
