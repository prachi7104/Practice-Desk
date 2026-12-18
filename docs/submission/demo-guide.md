# Demo guide

A 5–10 minute walkthrough of the live app at **https://practice-desk-sable.vercel.app**. Sign-in details for
each role are in the [README](../../README.md#demo-credentials). They are temporary demo accounts.

## What is already there

| Practice | Client workspace | Documents (all Ready) | Who can open it |
|---|---|---|---|
| Rao & Menon Accountants | Juniper Transit | `01_steel_tax_invoice.pdf`, `02_timber_handwritten_scan.pdf`, `03_safety_footwear_invoice.pdf` | Owner, admin, the accountant, the client user |
| Rao & Menon Accountants | Meridian Venue Works | `01_steel_distributor_invoice.pdf`, `02_credit_note_with_original_reference.pdf`, `03_manufacturer_registration_scan.pdf`, `04_GST_sectionwise_invoice_register.pdf` | Owner, admin |
| Rao & Menon Accountants | Document Intake | empty at seeding; earlier reviewers may have uploaded here | Owner, admin |
| Shah Ledger Partners | Cedar Fulfilment | `01_cold_chain_service_notice.pdf`, `02_vendor_agreement_24_pages.pdf` | Its owner only |

Five accounts: Rao & Menon's owner, admin, an accountant and a client user (both assigned to Juniper Transit
only), and Shah Ledger's owner.

The files in `04_OCR_And_Recovery` and the Cedar receiving log are not preloaded. They come from the
assignment's fixture pack, which is not in this repository. Upload them from your copy as described below.

**Upload into a fresh client.** Before uploading anything, sign in as Rao & Menon's owner, choose **New client**
and create one with any name (for example "Review uploads ‹today's date›"). Use it wherever this guide says
Document Intake. A new client starts empty, so duplicate detection, answer reuse and the health counts are not
affected by what other reviewers uploaded. The practice holds at most 20 clients.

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
3. **Scanned invoice (upload).** Open your fresh client and upload `04_OCR_And_Recovery/03_scanned_invoice.png`.
   It moves from Uploading to Processing to Ready, usually within a minute. It uses one Gemini call from the
   free daily quota. Open it: Quartz Paper Co. to Pine Studio, QP-2026-031. The rows add to 3,240.00 but the
   printed total is 3,250.00, so a **₹10.00** mismatch is shown. "Recheck freight" is flagged as handwriting and
   an unreadable mark is kept as unreadable (`illegible`), never guessed. Missing values read "Not stated", not 0.
4. Optional: upload `timber_invoice_handwritten_rotated.jpg` to your fresh client. It is turned upright before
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

## D. Recovery and concurrency (3 min)

Sign in as Rao & Menon's owner and stay in your fresh client for the whole sequence. Use one browser window per
client: switching client in the same tab cancels uploads that have not finished, by design. If you also show
Juniper and Meridian, use a separate signed-in session for each (for example the accountant for Juniper in one
browser, the owner on Meridian in a private window), and Shah Ledger's owner in a third.

1. **Upload a selectable-text invoice.** Upload `04_OCR_And_Recovery/01_text_invoice.pdf` and wait for **Ready**.
   Digital PDFs need no model call and are usually ready within seconds.
2. **Ask about it.** In Ask AI: "Who is the seller on invoice JT-2026-014?" The answer names the seller and cites
   the page. Name the role you mean (seller, buyer, manufacturer): a name is only given for a role the question asks about.
3. **Upload a different, slower document.** Upload `04_OCR_And_Recovery/03_scanned_invoice.png`. A scan needs a
   model call, so it stays in **Processing** for longer.
4. **Ask while it processes.** Ask step 2's question again. It is answered from the Ready invoice, and the answer
   says one document is still processing. That answer is not saved for reuse, because the set of documents is
   about to change.
5. **Ask about the new document once it is Ready.** "Who is the seller on invoice QP-2026-031?" The scan is now in the
   evidence and is cited.
6. **Identical bytes.** Upload `01_text_invoice.pdf` again, even under another name: "Already here as "…".
   Nothing was added." No second row, and no duplicate in search results.
7. **Damaged file.** Upload `04_OCR_And_Recovery/corrupted_invoice_expected_failure.pdf`: it fails with "This
   PDF is damaged and can't be opened. Upload a fresh copy." The other documents stay Ready and searchable.
   Owners, admins and assigned accountants see **Retry**; client users do not.

**Timing varies.** Processing time depends on the queue, the free model quota and the provider's response time.
If the model is busy or its daily quota is spent, a scan waits (Processing) and is picked up later without using
up an attempt; chat then shows ranked evidence and says the model is unavailable. If a question is asked at the
very moment a document in the same client changes state, the app asks you to ask again, so an answer is never
saved against an outdated set of documents.

**Another practice is unaffected.** While a Rao & Menon upload processes, ask Cedar's question (C) as Shah
Ledger's owner in the other session. Processing runs at most one job per practice, so one practice's batch cannot
hold up another's.

**Interrupted work.** A worker that runs out of time keeps the pages it has saved, and the next run reads only
what is left; a temporary failure is retried without repeating or duplicating anything. This is not something to
show live; it is covered by the integration tests
[`tests/integration/jobs.test.ts` lines 105–153](../../tests/integration/jobs.test.ts#L105-L153), which run in CI.

Keep the damaged file in your fresh client, not in Juniper, Meridian or Cedar. Answers are reused only while every
document in scope is Ready, so a failed file in a demo client would stop F's answer reuse there (retrieval reuse
still works).

An earlier version of this sequence (an upload while querying, a second practice, a duplicate and a damaged file)
was run on a disposable local copy with the same code, replayed OCR and a stub model: 8 of 10 assertions held,
and both failures were designed safeguards, explained in the
[Phase 6 report](../reports/phase-6-submission-preparation.md#focused-concurrency-test). The sequence above was
checked locally in the same way during the final remediation
([report](../reports/final-remediation.md#demo-sequence)). Neither has been run on production.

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

## G. Answers from extracted fields, and processing health (1 min)

1. **No model needed.** In Juniper Transit ask "Who is the seller on invoice NST-441?". A question for one value of
   one named document (a party, a GSTIN, the printed total, the original invoice of a credit note) is answered
   from the document's extracted fields when exactly one clear value is there. The badge says **From extracted
   fields**, and no model call is made, so it works even when the model is unavailable. Anything less certain goes
   to the model as before. The fields must still pass the same checks, and a missing value is never shown as 0.
2. **Processing health.** As owner or admin, the practice **Overview** ends with a Processing health panel. It shows
   what is waiting, failures by stage, upload-to-Ready time, the practice's model calls today against its own
   limit, how many questions were answered without a new model call, and answer times. It covers this practice
   only, and the accountant and client user do not see it.

**Ignore the release-check data.** Practices named "Release check A" and "Release check B" (some older ones carry
a date) may appear in the owners' lists, with clients named "Synthetic client …" and "Overlap client …". The
release check (`scripts/verify-release.mjs`) created them; they hold only synthetic files and are not part of the
demo.

## If something looks wrong

- **The database is paused.** The free plan pauses after a week without use; `/api/health` then reports it.
  Prachi restores it from the Supabase dashboard.
- **Scans stay Processing.** The daily Gemini quota may be spent. Jobs wait without using an attempt and resume
  when it resets.
