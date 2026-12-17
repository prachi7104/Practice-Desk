# Retrieval benchmark

Local disposable database, production retrieval functions and evidence assembly, no model calls. "Oracle" is the selection a careful reader would make from the evidence shown; it measures the answer checks, not a model. Questions and splits are in `evaluation/retrieval/questions.ts`.

### Held-out: 27 questions (22 answerable, 5 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 13/22 (59.1%) |
| Recall@3 | 17/22 (77.3%) |
| Recall@5 | 18/22 (81.8%) |
| Recall@8 (all evidence shown) | 20/22 (90.9%) |
| Every gold item shown, for questions with several | 20/22 (90.9%) |
| Mean reciprocal rank | 0.699 |
| First evidence from the right document | 21/22 (95.5%) |
| First evidence from the right page | 21/22 (95.5%) |
| Answer checks accept a correct selection (oracle) | 7/22 (31.8%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 2/5 (40.0%) |
| Appropriate abstention on unanswerable questions | 3/5 (60.0%) |
| Answered without a model (deterministic path), answerable questions | 3/22 (13.6%) |
| Deterministic answers that were wrong | 0/27 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 24 / 48 |

### Held-out 2 (written after the answer-check fixes): 10 questions (7 answerable, 3 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 3/7 (42.9%) |
| Recall@3 | 3/7 (42.9%) |
| Recall@5 | 5/7 (71.4%) |
| Recall@8 (all evidence shown) | 5/7 (71.4%) |
| Every gold item shown, for questions with several | 5/7 (71.4%) |
| Mean reciprocal rank | 0.493 |
| First evidence from the right document | 7/7 (100.0%) |
| First evidence from the right page | 7/7 (100.0%) |
| Answer checks accept a correct selection (oracle) | 3/7 (42.9%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 2/3 (66.7%) |
| Appropriate abstention on unanswerable questions | 1/3 (33.3%) |
| Answered without a model (deterministic path), answerable questions | 2/7 (28.6%) |
| Deterministic answers that were wrong | 0/10 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 27 / 39 |

### Tuning: 9 questions (8 answerable, 1 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 3/8 (37.5%) |
| Recall@3 | 5/8 (62.5%) |
| Recall@5 | 8/8 (100.0%) |
| Recall@8 (all evidence shown) | 8/8 (100.0%) |
| Every gold item shown, for questions with several | 8/8 (100.0%) |
| Mean reciprocal rank | 0.554 |
| First evidence from the right document | 7/8 (87.5%) |
| First evidence from the right page | 7/8 (87.5%) |
| Answer checks accept a correct selection (oracle) | 4/8 (50.0%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/1 (0.0%) |
| Appropriate abstention on unanswerable questions | 1/1 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 1/8 (12.5%) |
| Deterministic answers that were wrong | 0/9 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 26 / 92 |

### All: 46 questions (37 answerable, 9 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 19/37 (51.4%) |
| Recall@3 | 25/37 (67.6%) |
| Recall@5 | 31/37 (83.8%) |
| Recall@8 (all evidence shown) | 33/37 (89.2%) |
| Every gold item shown, for questions with several | 33/37 (89.2%) |
| Mean reciprocal rank | 0.628 |
| First evidence from the right document | 35/37 (94.6%) |
| First evidence from the right page | 35/37 (94.6%) |
| Answer checks accept a correct selection (oracle) | 14/37 (37.8%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 4/9 (44.4%) |
| Appropriate abstention on unanswerable questions | 5/9 (55.6%) |
| Answered without a model (deterministic path), answerable questions | 6/37 (16.2%) |
| Deterministic answers that were wrong | 0/46 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 26 / 92 |


Authorization: another practice's client → `PD404`; another client's document named as the scope → `PD404`.

| Id | Split | Kind | Rank shown | Rank before assembly | Files in evidence | Oracle accepted | Wrong selection accepted | Deterministic | ms |
|---|---|---|---|---|---|---|---|---|---|
| B01 | held-out | exact | 1 | 1 | 3 | true | – | declined | 33 |
| B02 | tuning | exact | 5 | 5 | 3 | true | – | answered | 38 |
| B03 | held-out | exact | 1 | 1 | 2 | false | – | declined | 26 |
| B04 | tuning | exact | 1 | 1 | 2 | true | – | declined | 25 |
| B05 | held-out | paraphrase | missed | missed | 2 | false | – | declined | 26 |
| B06 | held-out | paraphrase | 7 | 7 | 3 | false | – | declined | 22 |
| B07 | tuning | low-overlap | 1 | 1 | 5 | false | – | declined | 27 |
| B08 | held-out | low-overlap | 1 | 1 | 4 | false | – | declined | 22 |
| B09 | held-out | late-page | 1 | 1 | 4 | false | – | declined | 22 |
| B10 | tuning | general-rule | 1 | 1 | 5 | false | – | declined | 22 |
| B11 | held-out | override | 1 | 1 | 4 | false | – | declined | 20 |
| B12 | held-out | negation | 1 | 1 | 2 | false | – | declined | 18 |
| B13 | held-out | negation | 1 | 1 | 3 | false | – | declined | 16 |
| B14 | held-out | unrelated-deadline | 1 | 1 | 4 | false | – | declined | 24 |
| B15 | tuning | unrelated-deadline | 5 | 5 | 4 | false | – | declined | 26 |
| B16 | held-out | reference | 1 | 1 | 2 | false | – | declined | 23 |
| B17 | held-out | exact | 4 | 3 | 2 | true | – | answered | 30 |
| B18 | held-out | entity | 2 | 3 | 3 | true | – | answered | 24 |
| B19 | tuning | entity | 5 | 5 | 4 | true | – | declined | 24 |
| B20 | held-out | entity | 7 | 7 | 4 | false | – | declined | 28 |
| B21 | held-out | entity | 3 | 5 | 3 | false | – | declined | 27 |
| B22 | held-out | entity | missed | missed | 6 | false | – | declined | 38 |
| B23 | held-out | scan | 2 | 3 | 4 | true | – | declined | 24 |
| B24 | held-out | conflict | 1 | 1 | 4 | false | – | declined | 30 |
| B25 | held-out | multi-document | 1 | 1 | 3 | false | – | declined | 22 |
| B26 | held-out | scoped | 1 | 1 | 1 | true | – | declined | 16 |
| B27 | held-out | unsupported | – | – | 3 | – | false | declined | 18 |
| B28 | tuning | unsupported | – | – | 1 | – | false | declined | 21 |
| B29 | held-out | unsupported | – | – | 4 | – | false | declined | 27 |
| B30 | held-out | wrong-assumption | – | – | 4 | – | true | declined | 27 |
| B31 | held-out | wrong-assumption | – | – | 3 | – | false | declined | 24 |
| B32 | held-out | isolation | – | – | 4 | – | true | declined | 27 |
| B33 | held-out-2 | entity | missed | missed | 3 | false | – | declined | 27 |
| B34 | held-out-2 | entity | missed | 9 | 4 | false | – | declined | 34 |
| B35 | held-out-2 | late-clause | 1 | 1 | 1 | false | – | declined | 22 |
| B36 | held-out-2 | scan | 5 | 5 | 4 | true | – | declined | 26 |
| B37 | held-out-2 | exact | 4 | 4 | 3 | true | – | answered | 27 |
| B38 | held-out-2 | reference | 1 | 1 | 2 | true | – | answered | 31 |
| B39 | held-out-2 | unsupported | – | – | 3 | – | false | declined | 27 |
| B40 | held-out-2 | isolation | – | – | 3 | – | true | declined | 39 |
| B41 | held-out-2 | wrong-assumption | – | – | 3 | – | true | declined | 39 |
| B42 | held-out-2 | negation | 1 | 1 | 4 | false | – | declined | 22 |
| F01 | tuning | entity | 3 | 11 | 3 | false | – | declined | 92 |
| F02 | held-out | entity | 2 | 7 | 2 | true | – | answered | 48 |
| F03 | tuning | late-page | 2 | 2 | 2 | true | – | declined | 50 |
| F04 | held-out | paraphrase | 1 | 1 | 2 | true | – | declined | 37 |
