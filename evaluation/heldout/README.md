# Held-out extraction documents

Four original synthetic documents, written **before** the spatial label-value change in
`src/lib/extraction/reading.ts` and never used to tune it. The documents that the change was tuned on are the
unfamiliar set (`evaluation/unfamiliar/`, especially `u2`, `u5` and `u6b`). Every company, identifier and amount
here is invented.

```bash
npm run eval:heldout        # digital PDFs only: no fixture pack, no network, no keys, no model calls
```

| File | What it tests |
|---|---|
| `h1-registration-certificate.pdf` | Registration certificate: labels at the left margin, values in a column far to the right |
| `h2-registration-right-aligned.pdf` | Registration certificate: values right-aligned at the page edge |
| `h3-invoice-header-columns.pdf` | Invoice number and date in a label column beside the title, with right-aligned values |
| `h4-invoice-party-panels.pdf` | Supplier and recipient panels side by side: a label must not take the other panel's value |

**Ground truth** (`expected.ts`) is the printed values in `documents.ts`, never the application's output. The
scorer is `evaluation/score.ts`, the one used for the supplied fixtures. The test also checks that every structured
fact and passage is printed on the page it cites. If the reader ever calls a model, the test fails.

## Results

- [`results/before-spatial.md`](results/before-spatial.md): **first contact**, the reader as it was before the change.
  It is kept as recorded and is the only blind result for this set.
- [`results/heldout.md`](results/heldout.md): the current reader. `npm run eval:heldout` rewrites this file.

| Measure | First contact | After the change |
|---|---|---|
| Document type | 2/4 | 4/4 |
| Fields | 12/25 (48%) | 20/25 (80%) |
| Wrong values (a field filled with something not printed for it) | 0 | 0 |
| Rows found | 2/3 | 2/3 |
| Possible false alarms | 7 | 5 |
| Facts on their cited page | 12/12 | 20/20 |
| Model calls | 0 | 0 |

Still missed after the change: `h2`'s registration status, and both parties and the single item row of `h4`. `h4`'s side-by-side panels are
read as one table with two label-value pairs per row. The reader leaves them empty rather than give one party the
other's name or GSTIN. Both misses are recorded, not tuned away: this set stays held out.
