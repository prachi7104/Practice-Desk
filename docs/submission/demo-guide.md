# Demo guide

A 5–10 minute walkthrough of the live app at **https://practice-desk-sable.vercel.app**. Sign-in details for
each role are in the private submission form, never in this repository.

## What is already there

| Practice | Client workspace | Documents (all Ready) | Who can open it |
|---|---|---|---|
| Rao & Menon Accountants | Juniper Transit | `01_steel_tax_invoice.pdf`, `02_timber_handwritten_scan.pdf`, `03_safety_footwear_invoice.pdf` | Owner, admin, the accountant, the client user |
| Rao & Menon Accountants | Meridian Venue Works | `01_steel_distributor_invoice.pdf`, `02_credit_note_with_original_reference.pdf`, `03_manufacturer_registration_scan.pdf`, `04_GST_sectionwise_invoice_register.pdf` | Owner, admin |
| Rao & Menon Accountants | Document Intake | empty; use it for uploads | Owner, admin |
| Shah Ledger Partners | Cedar Fulfilment | `01_cold_chain_service_notice.pdf`, `02_vendor_agreement_24_pages.pdf` | Its owner only |

Five accounts: Rao & Menon's owner, admin, an accountant and a client user (both assigned to Juniper Transit
only), and Shah Ledger's owner.

The files in `04_OCR_And_Recovery` and the Cedar receiving log are not preloaded. They come from the
assignment's fixture pack, which is not in this repository. Upload them from your copy as described below.

**Navigation.** After signing in you land on your practices. Pick one for its **Overview**; the sidebar has
**Documents**, **Ask AI** and, for owners and admins, **Team members**. The switcher at the top changes practice
or client. Clicking a document opens the inspector.

## A. Document intelligence (2–3 min)

Sign in as Rao & Menon's owner.

1. **Selectable-text invoice.** Juniper Transit → Documents → `01_steel_tax_invoice.pdf`. The inspector shows
   the page beside **Fields** (Northforge Steelworks, GSTIN `05DEMOX0441J1ZX`, invoice NST-441, net 95,260.00, tax
   17,146.80, total 112,406.80 INR), **Rows** (30 line items across 2 pages) and **Transcription**. Click a field: its place is
   highlighted on the page. **Export JSON** downloads the record with every value's page and lines.
2. **Handwritten scan with a discrepancy.** Open `02_timber_handwritten_scan.pdf` (Cedarline Timber Company,
   CT-205). It shows **Needs review**. Under **Warnings**: the printed total 273,877.48 differs from net
   232,036.00 plus tax 41,766.48 by **₹75.00**. The app reports this and does not correct it. The handwritten
   note "Recheck freight - hold for review" is flagged as handwriting for review.
3. **Scanned invoice (upload).** Open **Document Intake** and upload `04_OCR_And_Recovery/03_scanned_invoice.png`.
   It moves from Uploading to Processing to Ready, usually within a minute. It uses one Gemini call from the
   free daily quota. Open it: Quartz Paper Co. to Pine Studio, QP-2026-031. The rows add to 3,240.00 but the
   printed total is 3,250.00, so a **₹10.00** mismatch is shown. "Recheck freight" is flagged as handwriting and
   an unreadable mark is kept as unreadable (`illegible`), never guessed. Missing values read "Not stated", not 0.
4. Optional: upload `timber_invoice_handwritten_rotated.jpg` to Document Intake. It is turned upright before
   reading.

## B. Tenant-aware questions (2 min)

Still as Rao & Menon's owner, open **Ask AI**. The scope list reads "‹client› · All Ready documents" or a
single file.

**Juniper Transit**, copy:

> Which suppliers issued invoices to Juniper Transit, and what GSTIN is listed for the timber supplier?

Expected: Northforge Steelworks (steel), Cedarline Timber Company (timber) and Dockstep Industrial Footwear
(footwear), each cited to page 1 of its own invoice, and Cedarline's GSTIN `05DEMOX0205T1ZX`. Juniper Transit is
the **bill-to party** (buyer), with goods consigned to "Juniper Transit Receiving". It is not a supplier.

**Meridian Venue Works**, switch client, copy:

> Who supplied the steel, who manufactured it, and what is the manufacturer's GSTIN?

Expected: **seller** Rivetlane Metals Distribution and **manufacturer** Arcbeam Rolling Works, both from `01_steel_distributor_invoice.pdf`. The manufacturer's GSTIN `05DEMOX0105A1ZX` comes
from the separate `03_manufacturer_registration_scan.pdf`, where Arcbeam Rolling Works is the **GST registrant**
(legal name; trade name Arcbeam Industrial Steel). The two are linked by the same printed name, and both
sources are cited. The seller's own GSTIN on the invoice, `05DEMOX0071R1ZX`, is a different number and is
not the answer. The registration scan's handwritten note reads "Manufacturer copy - not the seller".

Juniper's steel came from Northforge Steelworks; Meridian's came from Rivetlane. Each answer cites only its own
client's files.

## C. Long agreement (1–2 min)

Sign in as Shah Ledger's owner → Cedar Fulfilment → **Ask AI**, all Ready documents. Copy:

> How long does Cedar have to file a claim if a cold-chain delivery arrives late?

Expected: a remedy request must be received **within 14 calendar days after the scheduled delivery date**,
from **clause 13.2 on page 13** of the 24-page agreement. The answer also gives the overriding context: this
specific rule overrides the standard shipment deadline in Section 01. Click the citation: the agreement opens
at page 13 with §13.2 highlighted.

The **service notice** records the late delivery but does not set or change the filing deadline; it points to
the agreement. That is why the answer comes from the agreement and not the notice. Choosing only the notice in
the scope list gives no agreement citation.

## D. Recovery and concurrency (2 min)

Use Rao & Menon's owner in **Document Intake**, and Shah Ledger's owner in a second browser or private window.

1. **Upload while querying.** Upload `03_safety_footwear_invoice.pdf` or any fixture not yet in Document Intake.
   While it shows Processing, ask a question in Ask AI. The answer comes from the Ready documents and says how
   many are still processing. Once the upload is Ready, ask again: the new document appears in the evidence.
2. **Another practice is unaffected.** While Rao & Menon's upload processes, ask Cedar's question as Shah
   Ledger's owner. It is answered at once. Processing runs at most one job per practice, so one practice's batch
   cannot hold up another's.
3. **Identical bytes.** Upload the same file again, even under another name: "Already here as "…". Nothing was
   added." No second row, and no duplicate in search results.
4. **Damaged file.** Upload `04_OCR_And_Recovery/corrupted_invoice_expected_failure.pdf` to **Document Intake**:
   it fails with "This PDF is damaged and can't be opened. Upload a fresh copy." The other documents stay Ready
   and searchable. Owners, admins and assigned accountants see **Retry**; client users do not.

Upload the damaged file to Document Intake, not to Juniper, Meridian or Cedar. Answers are reused only while
every document in scope is Ready, so a failed file in a demo client would stop F's answer reuse there (retrieval
reuse still works). If a question is asked at the very moment a document in the same client changes state, the
app asks you to ask again. That safeguard stops an answer being saved against an outdated set of documents.

These steps were run together on a disposable local copy with the same code, replayed OCR and a stub model
([Phase 6 report](../reports/phase-6-submission-preparation.md#focused-concurrency-test)). They have not been
run in this combination on production.

## E. Isolation (1 min)

1. Sign in as the **accountant**. The overview lists Juniper Transit only. Paste a Meridian URL (copied from the
   owner's session): **404**, the same as for a page that does not exist. The page images, export and question
   API for Meridian documents are refused the same way.
2. Sign in as the **client user**: Juniper only, no Team members, no Retry.
3. Sign in as **Shah Ledger's owner** and paste a Rao & Menon URL: 404. Juniper and Meridian give different
   steel answers (B) because each question searches only its own client.

## F. Retrieval reuse and when there is no answer (1 min)

1. **Reuse.** Ask C's Cedar question again with different capitals or spacing, for example "how long does cedar
   have to file a claim if a cold-chain delivery arrives LATE?". The badges show **Reused retrieval** and
   **Reused answer**, in well under a second, with no model call. The key is practice, client, chosen document,
   the question with case and spacing normalised, and the ranking version. A reused entry lasts 15 minutes and
   only while the client's documents are unchanged. Publishing any document in the client, or **Read again** on
   one, clears it, and older answers in history are marked superseded.
2. **No evidence.** Ask Cedar "What is the CFO's favourite constellation?": **"Not found in the indexed
   documents."** Nothing is invented.
3. **Evidence but no checkable answer.** In Juniper Transit, choose only `02_timber_handwritten_scan.pdf` and ask
   "What is the Wi-Fi password at the receiving depot?". Passages are retrieved but none answers it, so
   the app says **"We could not verify an answer from these passages"** and shows the passages instead.
4. **Model unavailable.** If Gemini is busy or the free quota is spent, the app says "Generated answering is
   temporarily unavailable" with the reason, and still shows the ranked passages. In that case there is no model
   answer to show. Questions per person (40) and per practice (100) a day are also capped.

## If something looks wrong

- **The database is paused.** The free plan pauses after a week without use; `/api/health` then reports it.
  Prachi restores it from the Supabase dashboard.
- **Scans stay Processing.** The daily Gemini quota may be spent. Jobs wait without using an attempt and resume
  when it resets.
