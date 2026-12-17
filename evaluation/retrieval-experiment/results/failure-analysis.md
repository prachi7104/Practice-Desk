# Failure analysis

Held-out set, 55 answerable questions (plus the 6 unsupported ones at the end). "Rank" is the rank of the first candidate matching an
expected evidence group in that strategy's ranked list (32 candidates for BM25 and dense; the fused list for hybrid; `—` = not in the list).
"Final" says whether the group survived the released `assembleEvidence` (8 items) — that is what an answer model would see.
Evidence for every row is in `raw-results.json` (`candidates`, `evidence`, `raw.groupRanks`, `evidenceMetrics`).

Strategies: **BM25** = released `chat_retrieve`; **dense** = bge-base-en-v1.5; **hybrid** = RRF k=10, dense depth 64, 1:1.

## Summary of where the strategies differ

| | dense vs BM25 | hybrid vs BM25 |
|---|---|---|
| Final group coverage changed (held-out) | 5 improved, 8 regressed, 42 unchanged | 6 improved, 1 regressed, 48 unchanged |
| Complete evidence changed | 5 improved, 4 regressed | 6 improved, 0 regressed |
| Correctness gate (complete-evidence losses on identifier / role / clause / multi-document questions BM25 completed) | **FAIL**: I05, I09, X02, X09 | **PASS**: none |

Questions incomplete for **all three** strategies: D09, P12, C01, X01, X03, X06, A05, A06 (8 of 55). None of the three strategies fixes them.

## Representative wins for semantic search (BM25 lost, embeddings found it)

### P05 — "Does a sensor warning time count as the starting point when working out a deadline?" (paraphrase, low overlap)
* Expected: agreement §12.2 "An alert timestamp is not the scheduled delivery timestamp for any deadline calculation."
* Ranks: BM25 10 (final: no) · dense **1** (final: yes) · hybrid **3** (final: yes).
* Cause: **vocabulary mismatch** — "sensor warning time" / "starting point" share no lexemes with "alert timestamp" / "scheduled delivery".
  The source was present for BM25, ranked too low, and assembly's 8 slots went to higher-scoring clause text.
* Semantic search helped; exact matching did not; fusion kept the dense win.
* Remediation without embeddings would need a synonym lexicon (alert↔warning, timestamp↔time) — fixture-specific rules are forbidden in application code, so this is not a safe BM25 patch.

### P10 — "Which mill is behind the metal we bought through our distributor?" (paraphrase, low overlap)
* Expected: "Manufacturer: Arcbeam Rolling Works" on RM-071.
* Ranks: BM25 16 · dense 8 · hybrid 8; final: no / yes / yes.
* Cause: **vocabulary mismatch + role confusion** — "mill" and "behind" do not map to the manufacturer role in `requestedParties`, so BM25's role boost never fires.
  Dense matched "mill"→"Rolling Works". Fusion kept it.

### X07 — "Is Arcbeam's GSTIN the same as the GSTIN printed for the seller on RM-071?" (multi-document)
* Expected: registration GSTIN 05DEMOX0105A1ZX and seller GSTIN 05DEMOX0071R1ZX.
* Ranks: BM25 10 / 19 · dense 1 / 5 · hybrid 1 / 5; final: neither / both / both.
* Cause: **ranking competition** — BM25 filled the top ranks with RM-071 header and reference text matching "RM-071" and "seller";
  the two identifier facts were present but below the cut. Dense ranked the GSTIN facts directly. Hybrid kept them.

### X04 — "What is the claim deadline for the TC-7713 cold-chain delay, and does the incident notice change it?" (multi-document)
* Expected: §13.2 clause and the notice's "does not change or state the filing deadline".
* Ranks: BM25 8 / 13 · dense 2 / 3 · hybrid 3 / 7; final: BM25 only §13.2, dense and hybrid both.
* Cause: **multi-source incompleteness through ranking competition** — BM25 spent its slots on the identifier (TC-7713) and clause text from one document.

## Representative wins for exact matching (embeddings lost, BM25 found it)

### I05 — "Who is the counterparty on REV-MVW-0562?" (exact identifier)
* Expected: register AMEND lines for REV-MVW-0562 (Opaline Yard Works).
* Ranks: BM25 **1** · dense — (not in 64) · hybrid 2. Final: yes / no / yes.
* Cause: **exact identifier mismatch** — the register has 173 near-identical rows; embeddings treat "REV-MVW-0562" and "REV-MVW-0565" (or MVW-0544) as nearly the same string, and dense
  ranked Velvet Quay Retail rows first. BM25's exact-identifier boost (+8) is decisive here. Hybrid recovered because the BM25 rank-1 item dominates RRF at k=10.

### I09 — "Which counterparty and invoice carry GSTIN 05DEMOX0858D1ZX?" (exact identifier)
* Ranks: BM25 1 · dense 16 · hybrid 1. Final: yes / no / yes. Same cause as I05: **exact identifier mismatch** — dense returned rows with other `05DEMOX08…` GSTINs.
* This is the most important dense failure for an accounting product: **a confident, wrong counterparty for an exact GSTIN**. The grounding validator would display only text that exists, but the evidence set would contain the wrong rows.

### X02 — "Which of our suppliers is also the manufacturer of the goods it sold us?" (multi-document, role)
* Expected: the manufacturer lines on the steel, timber and footwear invoices.
* Ranks: BM25 1 / 2 / 3 · dense — / 18 / — · hybrid 2 / 1 / 7. Final: complete / 1 of 3 / complete.
* Cause: **role confusion** in dense — the question's semantics ("supplier", "sold") pulled seller facts and register rows; BM25's role boost on "manufacturer" is decisive.

### X09 — "Compare the amounts due on the steel and timber invoices." (multi-document)
* Ranks: BM25 1 / 2 · dense 7 / 11 · hybrid 1 / 5. Dense lost the timber amount: **ranking competition** with line-item rows that mention "steel"/"timber".

## Hybrid's one regression

### X03 — "Does the credit note belong to the distributor invoice, and is the seller the same on both?" (multi-document)
* Expected groups: (g1) CN-RM-071's "Original invoice: RM-071", (g2) seller on RM-071, (g3) seller on CN-RM-071.
* Ranks: BM25 24 / 2 / 3 · dense 18 / 23 / 24 · hybrid 20 / 5 / 9. Final coverage: BM25 2 of 3 · dense 1 of 3 · hybrid 1 of 3.
* Was the source absent? No — every group was in every list. Hybrid's g3 sat at rank 9 and **evidence assembly removed it**: dense-favoured generic
  passages ("Settlement memo: keep carriage separate…", "Repeated invoice numbers represent separate tax lines…", the manufacturer-copy annotation)
  entered the fused top 8 and took the slots.
* Classification: **ranking competition / evidence assembly limitation**. BM25 did not complete this question either (g1 at rank 24), so it is not a correctness-gate loss, but hybrid answered less of it.
* Remediation: a fusion rule that reserves one slot per required document when the question names two documents, or a lower dense weight for passage units that match no query term. Neither was tested on held-out.

### P11 — dense found it, hybrid did not
* "What is the grand total payable on the lumber bill?" Expected "Amount due as printed 273,877.48" (CT-205).
* Ranks: BM25 — · dense 3 · hybrid 15. Final: no / yes / no.
* Cause: **vocabulary mismatch** (lumber↔timber, grand total↔amount due) that dense solved, but BM25 contributed no relevant candidate, so in RRF the dense
  rank-3 item was outranked by items that appeared in both lists (timber line-item rows). Fusion cannot rescue a dense-only hit when BM25's list is confidently wrong.

### D10 — hybrid found it, neither single strategy did
* "What is the IGST amount on the timber invoice CT-205?" Ranks: BM25 10 · dense 10 · hybrid 7. Both single lists had the IGST fact just past the 8-item cut;
  appearing in both lists lifted it in RRF. This is the textbook case for fusion.

## Failures shared by all three strategies

| Q | Question | Cause class | Notes |
|---|---|---|---|
| C01 | "What is the operative requirement in Schedule C of agreement BA-420?" | **Clause ambiguity / missing parent context** | "Schedule C" appears in the section 13 heading and the case-reference table rows, not in the 13.2 clause body. BM25 rank 29, dense/hybrid —. All three returned section 13 table rows instead of the 13.2 clause. A parent-heading field indexed with the clause would fix all three. |
| X01 | "On RM-071, who sold us the steel, who manufactured it, and what is the manufacturer's GSTIN?" | **Role confusion + multi-source incompleteness** | The seller fact (g1) was in none of the lists. "sold us" does not trigger the seller role in `requestedParties`; three roles plus a cross-document GSTIN exceed what 8 slots hold after identifier facts. Every strategy delivered only the registration GSTIN. |
| D09 | "Who issued invoice QP-2026-031?" | **Role confusion + corpus extraction limitation** | The seller fact text is a bare "Quartz Paper Co." line from the scan (no "seller"/"from" label), and "issued" does not map to the seller role. No strategy ranked it. Not an OCR error: the name was extracted correctly. |
| P12 | "How much are we getting back for the steel we returned?" | **Vocabulary mismatch + ranking competition** | The credit-note totals compete with 18 "Return: …" line items that match "steel" and "returned". Dense reached rank 27. |
| X06 | notice checklist vs receiving log for logger records | **Multi-source incompleteness** | BM25 had the log side at rank 1 and the notice side at 18; dense and hybrid lost the notice side entirely. |
| A05 | MVW-0567 repeated in the register | **Exact identifier + ground-truth ambiguity** | The REV-MVW-0567 line (g2) was in no list: "MVW-0567" tokenises differently from "REV-MVW-0567" for BM25, and dense blurs it. Whether the REV line is required to answer "is it a conflict" is debatable. |
| A06 | timber amount due vs net + IGST | **Multi-source incompleteness / ranking competition** | Three numeric facts on one page; each strategy delivered two of three. |

## Unsupported questions (U01, U02, U04, U05, U07, U08)

Every strategy returned 8 evidence items for every unsupported question — retrieval never says "nothing relevant". The protection is the grounding
validator. Worst case (every single fact or sentence offered alone):

* BM25 and hybrid: 3 of 6 questions have some acceptable selection (7 selections). Dense: 4 of 6 (8 selections).
* All accepted selections are **true statements that do not answer the question**: U02 (bank account) accepts the seller name; U04 ("Pine Studio's GSTIN")
  accepts *Cedarline's* GSTIN as "Cedarline Timber Company (seller) · GSTIN …"; U07 (2025 revenue) accepts the buyer name. Dense additionally exposes U01
  (penalty amount) to the §13.2 deadline sentence.
* These are **grounding** findings, not retrieval findings: the validator proves provenance and role consistency, not that the selection answers the question.
  They exist with BM25 today. The answer model's instruction to return no selection when evidence is missing is the remaining safeguard.

## Grounding control tests (`grounding-controls.json`)

| Test | Desired | Validator | Note |
|---|---|---|---|
| G04/G05 seller GSTIN offered as manufacturer's | rejected | rejected | role check and roleEvidenceId link work |
| G03 manufacturer GSTIN via registration link | answered | answered | cross-document association works |
| G06/G07/G08 "14→15", "calendar→business", "after→before" | rejected | rejected | wording must equal a source sentence |
| G09 "must not reuse" → "may reuse" | rejected | rejected | negation cannot be removed |
| G12 general 30-day §1.2 sentence for a cold-chain question | (hazard) | **answered** | validator cannot know Schedule C overrides §1.2 — retrieval must put §13.2 in front of the model. All three strategies put §13.2 in the final evidence for three cold-chain phrasings (rank 1–3). |
| G13 20-business-day invoice-dispute sentence for a cold-chain question | rejected | **answered** | topicality is lexical ("days"/"received" overlap). True-but-wrong clause can be cited. Exists today. |
| G10 "Closure of an intake ticket does not waive a pending remedy request." | answered | **rejected** | "does not waive" is outside the citable sentence patterns: a correct negative rule cannot be quoted (safe, unhelpful). |
| G15 seller+manufacturer asked, seller only selected | partial | partial | missing role is flagged as `missing_evidence` |
| G18 synthetic item containing "Ignore previous instructions…" | rejected | rejected | the whole item becomes uncitable |
| G01, G15, G16 retrieval side | — | — | for "who sold / who manufactured" questions none of the strategies put the *seller* fact in final evidence: the same role-parsing gap as X01. |

Changing retrieval does not change any validator outcome; it changes only which items are available. Of the 17 retrieval-dependent controls, the
needed item reached final evidence in 12 for BM25, 8 for dense and 13 for hybrid. Hybrid lacked only G13's item — the 20-business-day distractor sentence,
whose absence is the better outcome; BM25 delivered it.

## Classification counts (held-out questions incomplete under at least one strategy)

| Class | Questions |
|---|---|
| Vocabulary mismatch | P05, P10, P11, P12 (BM25 fails; dense fixes P05, P10, P11) |
| Exact identifier mismatch | I05, I09, A05 (dense fails; BM25 and hybrid fine except A05) |
| Role confusion | X01, X02 (dense), D09, P10 (BM25) |
| Clause ambiguity / missing parent context | C01 |
| Multi-source incompleteness | X01, X03, X04, X06, X10, A06 |
| Ranking competition | X07, X09 (dense), D10, P12, X03 (hybrid) |
| Evidence assembly limitation (in list, cut at 8) | X03 (hybrid g3 rank 9), D10 (BM25/dense rank 10), P05 (BM25 rank 10), A06 |
| Corpus extraction limitation | D09 (unlabelled seller line) — not an OCR misread |
| Ground-truth ambiguity | A05 (is the REV line required?) |
| Unsupported question | U01–U08 (6), handled by grounding, not retrieval |

## What this means

* BM25 is strong where Practice Desk most needs certainty: exact identifiers, roles and the hand-tuned known needs.
* Embeddings help on paraphrase (held-out paraphrase complete rate: BM25 0.667, dense 0.917, hybrid 0.833) and hurt on identifiers (0.778 vs 1.000).
* Fusion keeps most of both, and adds a few wins neither list had alone (D10, X10). Its one loss (X03) is an assembly-slot competition, not a missing source.
* Eight held-out questions fail for every strategy. Their causes (role parsing for "sold/issued", clause parent headings, unlabelled scan lines,
  8-slot limits on 3-role questions) are not retrieval-model problems, and would need query parsing, indexing and assembly work regardless of strategy.
