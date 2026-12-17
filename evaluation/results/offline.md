# Fixture evaluation: saved model answers

The same code as production, run locally. Scans and photos use model answers saved from earlier live calls (`evaluation/answers`), so this run makes no calls and gives the same result every time. It does not show how a fresh live call would read the same picture.

| File | Outcome | Type | Fields | Rows | Rows add up | Cells | Text | Handwriting | Warnings | False alarms | Pictures | Turn | Calls | Seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 01_steel_tax_invoice.pdf | yes | yes | 10/10 (100.0%) | 30/30 (100.0%) | yes | 8/8 (100.0%) | – | – | – | 0 | – | – | 0 | 0.3 |
| 02_timber_handwritten_scan.pdf | yes | yes | 9/9 (100.0%) | 24/24 (100.0%) | yes | 168/168 (100.0%) | 6/6 (100.0%) | 1/1 (100.0%) | 2/2 (100.0%) | 0 | yes | – | 2 | 1.0 |
| 03_safety_footwear_invoice.pdf | yes | yes | 8/8 (100.0%) | 14/14 (100.0%) | yes | 5/5 (100.0%) | – | – | – | 0 | – | – | 0 | 0.0 |
| 01_steel_distributor_invoice.pdf | yes | yes | 8/8 (100.0%) | 27/27 (100.0%) | yes | 5/5 (100.0%) | – | – | – | 0 | – | – | 0 | 0.1 |
| 02_credit_note_with_original_reference.pdf | yes | yes | 7/7 (100.0%) | 12/12 (100.0%) | yes | 5/5 (100.0%) | – | – | – | 0 | – | – | 0 | 0.0 |
| 03_manufacturer_registration_scan.pdf | yes | yes | 3/3 (100.0%) | – | – | – | – | 1/1 (100.0%) | 1/1 (100.0%) | 0 | yes | – | 1 | 0.2 |
| 04_GST_sectionwise_invoice_register.pdf | yes | yes | – | 173/173 (100.0%) | – | 12/12 (100.0%) | – | – | – | 0 | – | – | 0 | 0.3 |
| 01_cold_chain_service_notice.pdf | yes | yes | – | – | – | – | – | 1/1 (100.0%) | 1/1 (100.0%) | 0 | – | – | 0 | 0.0 |
| 02_vendor_agreement_24_pages.pdf | yes | yes | – | – | – | – | 2/2 (100.0%) | – | – | 0 | – | – | 0 | 0.2 |
| 03_mixed_packet_handwritten_receiving_log.pdf | yes | yes | – | – | – | 56/56 (100.0%) | 4/4 (100.0%) | 2/2 (100.0%) | 3/3 (100.0%) | 0 | yes | – | 1 | 0.3 |
| 01_text_invoice.pdf | yes | yes | 6/6 (100.0%) | 3/3 (100.0%) | yes | 7/7 (100.0%) | – | – | – | 0 | – | – | 0 | 0.0 |
| 03_scanned_invoice.png | yes | yes | 6/6 (100.0%) | 3/3 (100.0%) | yes | 12/12 (100.0%) | 5/5 (100.0%) | 2/2 (100.0%) | 3/3 (100.0%) | 0 | yes | – | 1 | 0.2 |
| corrupted_invoice_expected_failure.pdf | yes | – | – | – | – | – | – | – | – | 0 | – | – | 0 | 0.0 |
| timber_invoice_handwritten_page.png | yes | yes | 6/6 (100.0%) | 16/16 (100.0%) | yes | 112/112 (100.0%) | 6/6 (100.0%) | 0/1 (0.0%) | 2/2 (100.0%) | 0 | yes | – | 1 | 0.1 |
| timber_invoice_handwritten_rotated.jpg | yes | yes | 6/6 (100.0%) | 16/16 (100.0%) | yes | 112/112 (100.0%) | 6/6 (100.0%) | 1/1 (100.0%) | 2/2 (100.0%) | 0 | yes | yes | 1 | 0.2 |

## Totals

* Correct outcome (processed, or correctly refused): 15/15
* Document type: 14/14
* Fields: 69/69 (100.0%)
* Rows found: 318/318 (100.0%)
* Row amounts add up to the printed net: 9/9
* Table cells checked: 502/502 (100.0%)
* Register rows matching the printed register in every cell: 173/173 (100.0%)
* Transcription snippets present: 29/29 (100.0%)
* Handwritten notes read as written (an unreadable mark counts when reported as unreadable): 8/9 (88.9%)
* Expected warnings shown: 14/14 (100.0%)
* Review warnings with a code not expected for that file (possible false alarms): 0
* Model calls: 7
* Total processing time: 3.0 s

## Differences

* timber_invoice_handwritten_page.png: note "Recheck freight - hold for review" (read ["Recheck freight - hold for pages view"])
