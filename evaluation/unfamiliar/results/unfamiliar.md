# Unfamiliar synthetic documents

Original synthetic documents (see `evaluation/unfamiliar/README.md`) read by the production reader, extraction, checks, passages and facts, run locally. The scan uses one saved model answer recorded from a live call, so this run makes no calls. Results are recorded as they are: a miss is a finding, not a test failure.

| File | Outcome | Type | Fields | Rows | Rows add up | Cells | Text | Handwriting | Warnings | False alarms | Pictures | Turn | Calls | Seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| u1-ceramics-invoice.pdf | yes | yes | 11/11 (100.0%) | 5/5 (100.0%) | yes | 25/25 (100.0%) | 1/1 (100.0%) | – | – | 1 | – | – | 0 | 0.5 |
| u2-scanned-invoice.jpg | yes | yes | 7/9 (77.8%) | 4/4 (100.0%) | yes | 16/16 (100.0%) | – | 2/2 (100.0%) | 3/3 (100.0%) | 4 | yes | yes | 1 | 0.5 |
| u3-purchase-register.pdf | yes | yes | – | 34/34 (100.0%) | – | – | 2/2 (100.0%) | – | – | 0 | – | – | 0 | 0.1 |
| u4-services-agreement.pdf | yes | yes | – | – | – | – | 6/6 (100.0%) | – | – | 0 | – | – | 0 | 0.0 |
| u5-credit-note.pdf | yes | yes | 7/8 (87.5%) | 0/1 (0.0%) | **no** | – | – | – | – | 3 | – | – | 0 | 0.0 |
| u6a-distributor-invoice.pdf | yes | yes | 8/9 (88.9%) | 2/2 (100.0%) | yes | – | – | – | – | 3 | – | – | 0 | 0.0 |
| u6b-manufacturer-registration.pdf | yes | **no** | 0/4 (0.0%) | – | – | – | – | – | – | 0 | – | – | 0 | 0.0 |

## Totals

* Correct outcome (processed, or correctly refused): 7/7
* Document type: 6/7
* Fields: 33/41 (80.5%)
* Rows found: 45/46 (97.8%)
* Row amounts add up to the printed net: 3/4
* Table cells checked: 41/41 (100.0%)
* Register rows matching the printed register in every cell: 34/34 (100.0%)
* Transcription snippets present: 9/9 (100.0%)
* Handwritten notes read as written (an unreadable mark counts when reported as unreadable): 2/2 (100.0%)
* Expected warnings shown: 3/3 (100.0%)
* Review warnings with a code not expected for that file (possible false alarms): 11
* Model calls: 1
* Total processing time: 1.3 s

## Differences

* u1-ceramics-invoice.pdf: extra warning party_unsure: The seller was taken to be “Larkspur Ceramics Private Limited”, but no label says so.
* u2-scanned-invoice.jpg: invoice.number: null
* u2-scanned-invoice.jpg: invoice.date: null
* u2-scanned-invoice.jpg: extra warning party_unsure: The seller was taken to be “Pebblecrest Office Supplies”, but no label says so.
* u2-scanned-invoice.jpg: extra warning missing_field: No invoice number was found.
* u2-scanned-invoice.jpg: extra warning missing_field: No date was found.
* u2-scanned-invoice.jpg: extra warning missing_field: No currency was found.
* u5-credit-note.pdf: total.net: null
* u5-credit-note.pdf: 2 rows where 1 are printed
* u5-credit-note.pdf: rows add up to -6168.00
* u5-credit-note.pdf: extra warning party_unsure: The seller was taken to be “Larkspur Ceramics Private Limited”, but no label says so.
* u5-credit-note.pdf: extra warning ambiguous_field: The date isn't certain. It was read as “2026-11-18”.
* u5-credit-note.pdf: extra warning total_mismatch: The printed total doesn't equal the rows plus “IGST @ 18%”.
* u6a-distributor-invoice.pdf: invoice.date: "03/12/2026"
* u6a-distributor-invoice.pdf: extra warning party_unsure: The seller was taken to be “Brightwater Industrial Distributors”, but no label says so.
* u6a-distributor-invoice.pdf: extra warning ambiguous_field: The date isn't certain. It was read as “03/12/2026”.
* u6a-distributor-invoice.pdf: extra warning missing_field: No currency was found.
* u6b-manufacturer-registration.pdf: type other
* u6b-manufacturer-registration.pdf: registration.legalName: null
* u6b-manufacturer-registration.pdf: registration.tradeName: null
* u6b-manufacturer-registration.pdf: registration.gstin: null
* u6b-manufacturer-registration.pdf: registration.status: null


## Documents

| File | What it tests |
|---|---|
| u1-ceramics-invoice.pdf | Digital invoice: serif type, quantity first, decimal quantities, unusual labels, separate delivery address |
| u2-scanned-invoice.jpg | Scanned invoice: turned 2.2 degrees, blurred and speckled, no buyer GSTIN, a pen note, an unreadable scribble, total 200.00 too high |
| u3-purchase-register.pdf | Three-page register: repeated header, IGST beside CGST and SGST, blank tax cells, rows continuing across pages |
| u4-services-agreement.pdf | Three-page agreement: a general damage rule, a later specific rule with stated precedence, negated provisions, unrelated deadlines |
| u5-credit-note.pdf | Credit note against u1's invoice, with negative amounts |
| u6a-distributor-invoice.pdf | Distributor invoice naming a different manufacturer; seller, buyer and manufacturer are three companies |
| u6b-manufacturer-registration.pdf | Registration certificate holding the manufacturer's GSTIN, which the invoice does not print |

## Citation integrity

Each structured fact's value, and every word of each search passage, must be printed on the page it cites. Passages that restate a fact as a sentence are covered by the fact check.

| File | Pages | Read as | Facts on their cited page | Passages on their cited page |
|---|---|---|---|---|
| u1-ceramics-invoice.pdf | 1 | text | 10/10 | 4/4 |
| u2-scanned-invoice.jpg | 1 | vision | 6/6 | 5/5 |
| u3-purchase-register.pdf | 3 | text | 16/16 | 9/9 |
| u4-services-agreement.pdf | 3 | text | 0/0 | 8/8 |
| u5-credit-note.pdf | 1 | text | 9/9 | 4/4 |
| u6a-distributor-invoice.pdf | 1 | text | 11/11 | 4/4 |
| u6b-manufacturer-registration.pdf | 1 | text | 0/0 | 1/1 |
