# Held-out synthetic documents

Held-out documents (see `evaluation/heldout/README.md`), written before the spatial reading change and not used to tune it, read locally by the production code. No model calls.

| File | Outcome | Type | Fields | Rows | Rows add up | Cells | Text | Handwriting | Warnings | False alarms | Pictures | Turn | Calls | Seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| h1-registration-certificate.pdf | yes | **no** | 0/4 (0.0%) | – | – | – | – | – | – | 0 | – | – | 0 | 0.4 |
| h2-registration-right-aligned.pdf | yes | **no** | 0/3 (0.0%) | – | – | – | – | – | – | 0 | – | – | 0 | 0.0 |
| h3-invoice-header-columns.pdf | yes | yes | 7/9 (77.8%) | 2/2 (100.0%) | yes | – | – | – | – | 4 | – | – | 0 | 0.1 |
| h4-invoice-party-panels.pdf | yes | yes | 5/9 (55.6%) | 0/1 (0.0%) | **no** | – | – | – | – | 3 | – | – | 0 | 0.0 |

## Totals

* Correct outcome (processed, or correctly refused): 4/4
* Document type: 2/4
* Fields: 12/25 (48.0%)
* Rows found: 2/3 (66.7%)
* Row amounts add up to the printed net: 1/2
* Table cells checked: –
* Register rows matching the printed register in every cell: –
* Transcription snippets present: –
* Handwritten notes read as written (an unreadable mark counts when reported as unreadable): –
* Expected warnings shown: –
* Review warnings with a code not expected for that file (possible false alarms): 7
* Model calls: 0
* Total processing time: 0.5 s

## Differences

* h1-registration-certificate.pdf: type other
* h1-registration-certificate.pdf: registration.legalName: null
* h1-registration-certificate.pdf: registration.tradeName: null
* h1-registration-certificate.pdf: registration.gstin: null
* h1-registration-certificate.pdf: registration.status: null
* h2-registration-right-aligned.pdf: type other
* h2-registration-right-aligned.pdf: registration.legalName: null
* h2-registration-right-aligned.pdf: registration.gstin: null
* h2-registration-right-aligned.pdf: registration.status: null
* h3-invoice-header-columns.pdf: invoice.number: null
* h3-invoice-header-columns.pdf: invoice.date: null
* h3-invoice-header-columns.pdf: extra warning party_unsure: The seller was taken to be “Tidewell Marine Fittings Private Limited”, but no label says so.
* h3-invoice-header-columns.pdf: extra warning missing_field: No invoice number was found.
* h3-invoice-header-columns.pdf: extra warning missing_field: No date was found.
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
| h1-registration-certificate.pdf | 0/0 | 2/2 |
| h2-registration-right-aligned.pdf | 0/0 | 2/2 |
| h3-invoice-header-columns.pdf | 7/7 | 5/5 |
| h4-invoice-party-panels.pdf | 5/5 | 4/4 |
