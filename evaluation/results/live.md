# Fixture evaluation: live on practice-desk-sable.vercel.app

Uploaded through the app's own API on 2026-12-17T05:12:38.655Z, processed by its own worker, and read back from the JSON export. Scans made real model calls; "Calls" counts every call recorded for the file, including failed or repeated ones. "Seconds" runs from upload to Ready, so it includes waiting in the queue.

| File | Outcome | Type | Fields | Rows | Rows add up | Cells | Text | Handwriting | Warnings | False alarms | Pictures | Turn | Calls | Seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 01_steel_tax_invoice.pdf | yes | yes | 10/10 (100.0%) | 30/30 (100.0%) | yes | 8/8 (100.0%) | – | – | – | 0 | – | – | 0 | 3.6 |
| 02_timber_handwritten_scan.pdf | yes | yes | 9/9 (100.0%) | 24/24 (100.0%) | yes | 112/112 (100.0%) | 6/6 (100.0%) | 1/1 (100.0%) | 2/2 (100.0%) | 0 | yes | – | 2 | 24.0 |
| 03_safety_footwear_invoice.pdf | yes | yes | 8/8 (100.0%) | 14/14 (100.0%) | yes | 5/5 (100.0%) | – | – | – | 0 | – | – | 0 | 20.6 |
| 01_steel_distributor_invoice.pdf | yes | yes | 8/8 (100.0%) | 27/27 (100.0%) | yes | 5/5 (100.0%) | – | – | – | 0 | – | – | 0 | 18.7 |
| 02_credit_note_with_original_reference.pdf | yes | yes | 7/7 (100.0%) | 12/12 (100.0%) | yes | 5/5 (100.0%) | – | – | – | 0 | – | – | 0 | 17.3 |
| 03_manufacturer_registration_scan.pdf | yes | yes | 3/3 (100.0%) | – | – | – | – | 1/1 (100.0%) | 1/1 (100.0%) | 0 | yes | – | 1 | 21.8 |
| 04_GST_sectionwise_invoice_register.pdf | yes | yes | – | 173/173 (100.0%) | – | 12/12 (100.0%) | – | – | – | 0 | – | – | 0 | 22.1 |
| 01_cold_chain_service_notice.pdf | yes | yes | – | – | – | – | – | 1/1 (100.0%) | 1/1 (100.0%) | 0 | – | – | 0 | 1.7 |
| 02_vendor_agreement_24_pages.pdf | yes | yes | – | – | – | – | 2/2 (100.0%) | – | – | 0 | – | – | 0 | 3.1 |
| 03_mixed_packet_handwritten_receiving_log.pdf | yes | yes | – | – | – | 56/56 (100.0%) | 4/4 (100.0%) | 2/2 (100.0%) | 3/3 (100.0%) | 0 | yes | – | 1 | 8.4 |
| 01_text_invoice.pdf | yes | yes | 6/6 (100.0%) | 3/3 (100.0%) | yes | 7/7 (100.0%) | – | – | – | 0 | – | – | 0 | 16.3 |
| 03_scanned_invoice.png | yes | yes | 6/6 (100.0%) | 3/3 (100.0%) | yes | 12/12 (100.0%) | 5/5 (100.0%) | 2/2 (100.0%) | 3/3 (100.0%) | 0 | yes | – | 1 | 19.1 |
| corrupted_invoice_expected_failure.pdf | yes | – | – | – | – | – | – | – | – | 0 | – | – | 0 | 61.2 |
| timber_invoice_handwritten_page.png | yes | yes | 6/6 (100.0%) | 16/16 (100.0%) | yes | 112/112 (100.0%) | 6/6 (100.0%) | 0/1 (0.0%) | 2/2 (100.0%) | 0 | yes | – | 1 | 25.8 |
| timber_invoice_handwritten_rotated.jpg | yes | yes | 6/6 (100.0%) | 16/16 (100.0%) | yes | 112/112 (100.0%) | 6/6 (100.0%) | 1/1 (100.0%) | 2/2 (100.0%) | 0 | yes | yes | 1 | 35.1 |

## Totals

* Correct outcome (processed, or correctly refused): 15/15
* Document type: 14/14
* Fields: 69/69 (100.0%)
* Rows found: 318/318 (100.0%)
* Row amounts add up to the printed net: 9/9
* Table cells checked: 446/446 (100.0%)
* Transcription snippets present: 29/29 (100.0%)
* Handwritten notes read as written (an unreadable mark counts when reported as unreadable): 8/9 (88.9%)
* Expected warnings shown: 14/14 (100.0%)
* Other review warnings (possible false alarms): 0
* Model calls: 7
* Total processing time: 298.8 s

## Differences

* timber_invoice_handwritten_page.png: note "Recheck freight - hold for review" (read ["Recheck freight hold for gos view"])

## Page images

* 01_steel_tax_invoice.pdf: page image 200 image/jpeg 216560 bytes; inspector 200
* 02_timber_handwritten_scan.pdf: page image 200 image/jpeg 195110 bytes; inspector 200
* 03_safety_footwear_invoice.pdf: page image 200 image/jpeg 216585 bytes; inspector 200
* 01_steel_distributor_invoice.pdf: page image 200 image/jpeg 216120 bytes; inspector 200
* 02_credit_note_with_original_reference.pdf: page image 200 image/jpeg 201673 bytes; inspector 200
* 03_manufacturer_registration_scan.pdf: page image 200 image/jpeg 130802 bytes; inspector 200
* 04_GST_sectionwise_invoice_register.pdf: page image 200 image/jpeg 282430 bytes; inspector 200
* 01_cold_chain_service_notice.pdf: page image 200 image/jpeg 165379 bytes; inspector 200
* 02_vendor_agreement_24_pages.pdf: page image 200 image/jpeg 224115 bytes; inspector 200
* 03_mixed_packet_handwritten_receiving_log.pdf: page image 200 image/jpeg 145943 bytes; inspector 200
* 01_text_invoice.pdf: page image 200 image/jpeg 15484 bytes; inspector 200
* 03_scanned_invoice.png: page image 200 image/jpeg 70072 bytes; inspector 200
* timber_invoice_handwritten_page.png: page image 200 image/jpeg 192203 bytes; inspector 200
* timber_invoice_handwritten_rotated.jpg: page image 200 image/jpeg 192874 bytes; inspector 200
