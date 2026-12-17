# Unfamiliar-document evaluation

Seven original synthetic documents in layouts the application was not built around. They test whether the reading
rules generalise beyond the supplied fixture pack. Every company, identifier and amount is invented, and nothing is
copied from the assignment's files, so this folder can be published and run by anyone.

```bash
npm run eval:unfamiliar        # no fixture pack, no network, no keys
```

The run writes the documents to `fixtures/` (so they can also be uploaded by hand) and the scores to
[`results/unfamiliar.md`](results/unfamiliar.md).

| File | What it tests | How it is made |
|---|---|---|
| `u1-ceramics-invoice.pdf` | Serif type, quantity column first, decimal quantities (2.5 kg, 12.75 m), "Bill No.", "Dated", "Value of supply", "Amount payable", separate delivery address | Digital PDF, rebuilt byte for byte on every run |
| `u2-scanned-invoice.jpg` | Turned 2.2°, blurred, speckled; no buyer GSTIN; a pen note; an unreadable scribble; printed total 200.00 more than rows plus tax | A PDF built here, rendered by the app's own PDF renderer, then turned and degraded with a seeded generator. Saved, because rasterising differs between machines |
| `u3-purchase-register.pdf` | Three pages, repeated header, IGST beside CGST and SGST, blank tax cells, 34 rows that must keep their page | Digital PDF; rows from a seeded generator |
| `u4-services-agreement.pdf` | A general damage rule (page 2), a narrower rule on page 3 that states it prevails, two negated provisions, an invoice-dispute period that is not a damage deadline | Digital PDF |
| `u5-credit-note.pdf` | Credit note against u1's bill, negative line and totals, "Against Bill No." | Digital PDF |
| `u6a-distributor-invoice.pdf`, `u6b-manufacturer-registration.pdf` | Seller, buyer and manufacturer are three companies; the manufacturer's GSTIN is only on its own certificate | Digital PDFs |

**Ground truth** (`expected.ts`) is the printed values from `documents.ts`, written as printed (dates as ISO). It is
never taken from the application's output. The scorer is the same one used for the supplied fixtures
(`evaluation/score.ts`). The test also checks that every structured fact and every search passage is printed on the
page it cites.

**The scan** is replayed from one saved model answer (`answers/`), keyed by the image's hash. To record it again
(one Gemini call; needs `GEMINI_API_KEY`): `RECORD=1 npm run eval:unfamiliar`. A run without a matching saved answer
lists the scan as not scored rather than failing.

## Results

[`results/first-contact.md`](results/first-contact.md) is the first run, before any change made because of these
documents. That is the honest generalisation measure. [`results/unfamiliar.md`](results/unfamiliar.md) is the
current run. The difference comes from general rules added afterwards, listed below, so the current run is no longer
blind for those labels.

| Digital documents (6) | First contact | After general fixes |
|---|---|---|
| Fields | 21/32 | 26/32 |
| Item and register rows | 41/42 | 41/42 |
| Table cells | 25/25 | 25/25 |
| Register rows, every cell on the right page | 34/34 | 34/34 |
| Text snippets on their page | 9/9 | 9/9 |
| Facts and passages on the page they cite | all | all |

**The scan**, first scored after the changes below (none of which concern it), so this is its first contact: type,
rows 4/4, cells 16/16, both handwritten marks (the note as written, the scribble as unreadable), and all three
expected warnings, including the 200.00 total mismatch. The reported total is kept as printed, not replaced by the
recalculated one. Fields 7/9: the invoice number and date, printed far to the right of their labels, were not paired
with them, so both are reported missing for review. The buyer's absent GSTIN is correctly left blank.

Changes made because of these documents, each for a general class of documents and none naming these files:

- "Value of supply" (the GST Act's term for the taxable value) is read as the net total; "Credit amount" and
  "Total credit" as a credit note's total; "Issued to" as the buyer.
- "Certificate of GST Registration" is recognised as a registration title.
- A party name ends at the end of its sentence, and a town after a company suffix is an address
  ("Halcyon Pumps Limited, Coimbatore. Supplied by us…" → "Halcyon Pumps Limited").
- On a credit note, a negative line amount against a positive quantity and price is not an arithmetic error.
- "Against Bill No." and similar original-invoice labels pair with a value in the next column.

One generator bug was fixed: the long "Against Bill No." value overlapped its label, which no real document would
print. It is now two lines.

## Still not read, and why

- **u6b, the registration certificate**: labels and values sit in two columns far apart, and the page is read as two
  separate text columns, so no label meets its value. Fixing this means changing how columns are detected, which
  risks every other layout; it is left as a known limitation. The certificate is still searchable as text.
- **u5, the credit note**: the net line starts under the quantity column and is read as a second table row, so the
  net total is missing and the row count is 2 where 1 is printed. The checks flag the mismatch for review.
- **u6a's date "03/12/2026"** could be 3 December or 12 March. It is kept as printed and marked unsure by design.
- **Review warnings counted as possible false alarms**: a seller known only from the letterhead is marked for
  review, and u6a prints no currency. Both warnings are true; the expected lists simply do not name them.

## Limitations

The documents and the application were written by the same author, so they may share blind spots that an outside
document would expose. Seven documents is a small sample. The extraction version was not raised, so documents
already processed keep their earlier reading until read again.
