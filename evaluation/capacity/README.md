# Capacity run: 50 PDFs in one client

The brief sets a limit of 50 PDFs per client workspace. This run fills one new client to that limit with unique
synthetic invoices through the real upload screen, then checks that the 51st is refused and that questions over
the full client still find the right invoice.

```bash
node evaluation/capacity/make.ts <folder>          # writes cap-01.pdf … cap-51.pdf (Node 22.6+ strips the types)
PD_PLAYWRIGHT=<playwright package> PD_CHROME=<chromium> node evaluation/capacity/run.mjs <seed.json> <folder> <report.json>
```

`seed.json` holds a practice owner's local test login and the practice id. Run it only against a local stack.

## Result (local stack, 18 December 2026)

[`results/capacity.json`](results/capacity.json):

- 50 files were accepted in three selections of 20, 20 and 10, which is the most the browser allows at once. All
  50 were Ready 21.7 s after the first selection, with no failures.
- The 51st PDF was refused, and the client still held 50 documents.
- Four questions were asked over the full client, and each one ranked the named invoice first. "What is the
  invoice total of CAP-0037?" and "Who is the seller on invoice CAP-0012?" were answered from extracted fields
  without a model call (183 ms and 128 ms). Both answers match the values the generator printed.
- The other two questions need a model, and model calls were blocked in this run, so they returned the evidence
  only. One of them, the bank-account question, has no answer in the documents.

The first attempt found a ranking gap that only appears with many similar documents. The evidence held
CAP-0037's invoice number but other invoices' totals, so the question about CAP-0037's total was not answered.
The fix is migration `20261219020000_retrieve_named_document.sql`, which ranks passages from a document that prints
the named number above other documents' passages, and retrieval version `bm25-4`. It is measured in the retrieval
benchmark.

This run covers digital PDFs on one machine. It is not a production load test.
