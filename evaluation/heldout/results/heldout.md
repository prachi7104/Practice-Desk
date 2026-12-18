# Held-out synthetic documents

Held-out documents (see `evaluation/heldout/README.md`), written before the spatial reading change and not used to tune it, read locally by the production code. No model calls.

| File | Outcome | Type | Fields | Rows | Rows add up | Cells | Text | Handwriting | Warnings | False alarms | Pictures | Turn | Calls | Seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| h1-registration-certificate.pdf | yes | yes | 4/4 (100.0%) | – | – | – | – | – | – | 0 | – | – | 0 | 0.3 |
| h2-registration-right-aligned.pdf | yes | yes | 2/3 (66.7%) | – | – | – | – | – | – | 0 | – | – | 0 | 0.0 |
| h3-invoice-header-columns.pdf | yes | yes | 9/9 (100.0%) | 2/2 (100.0%) | yes | – | – | – | – | 2 | – | – | 0 | 0.0 |
| h4-invoice-party-panels.pdf | yes | yes | 5/9 (55.6%) | 0/1 (0.0%) | **no** | – | – | – | – | 3 | – | – | 0 | 0.0 |

## Totals

* Correct outcome (processed, or correctly refused): 4/4
* Document type: 4/4
* Fields: 20/25 (80.0%)
* Rows found: 2/3 (66.7%)
* Row amounts add up to the printed net: 1/2
* Table cells checked: –
* Register rows matching the printed register in every cell: –
* Transcription snippets present: –
* Handwritten notes read as written (an unreadable mark counts when reported as unreadable): –
* Expected warnings shown: –
* Review warnings with a code not expected for that file (possible false alarms): 5
* Model calls: 0
* Total processing time: 0.4 s

## Differences

* h2-registration-right-aligned.pdf: registration.status: null
* h3-invoice-header-columns.pdf: extra warning party_unsure: The seller was taken to be “Tidewell Marine Fittings Private Limited”, but no label says so.
* h3-invoice-header-columns.pdf: extra warning missing_field: No currency was found.
* h4-invoice-party-panels.pdf: seller.name: null
* h4-invoice-party-panels.pdf: seller.gstin: null
* h4-invoice-party-panels.pdf: buyer.name: null
* h4-invoice-party-panels.pdf: buyer.gstin: null
* h4-invoice-party-panels.pdf: 0 rows where 1 are printed
* h4-invoice-party-panels.pdf: rows add up to 0.00
* h4-invoice-party-panels.pdf: extra warning missing_field: No seller was found.
* h4-invoice-party-panels.pdf: extra warning missing_field: No currency was found.
* h4-invoice-party-panels.pdf: extra warning no_items: No line items were found.


## Documents

| File | What it tests |
|---|---|
| h1-registration-certificate.pdf | Registration certificate, labels at the left margin and values in a column far to the right |
| h2-registration-right-aligned.pdf | Registration certificate, values right-aligned at the page edge |
| h3-invoice-header-columns.pdf | Invoice whose number and date sit in a label column with right-aligned values beside the title |
| h4-invoice-party-panels.pdf | Invoice with supplier and recipient panels side by side; a label must not take the other panel's value |

## Citation integrity

| File | Facts on their cited page | Passages on their cited page |
|---|---|---|
| h1-registration-certificate.pdf | 4/4 | 2/2 |
| h2-registration-right-aligned.pdf | 2/2 | 2/2 |
| h3-invoice-header-columns.pdf | 9/9 | 5/5 |
| h4-invoice-party-panels.pdf | 5/5 | 4/4 |
