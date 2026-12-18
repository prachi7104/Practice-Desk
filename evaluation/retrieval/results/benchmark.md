# Retrieval benchmark

Local disposable database, production retrieval functions and evidence assembly, no model calls. "Oracle" is the selection a careful reader would make from the evidence shown; it measures the answer checks, not a model. Questions and splits are in `evaluation/retrieval/questions.ts`.

### Held-out: 27 questions (22 answerable, 5 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 13/22 (59.1%) |
| Recall@3 | 19/22 (86.4%) |
| Recall@5 | 20/22 (90.9%) |
| Recall@8 (all evidence shown) | 21/22 (95.5%) |
| Every gold item shown, for questions with several | 21/22 (95.5%) |
| Mean reciprocal rank | 0.738 |
| First evidence from the right document | 21/22 (95.5%) |
| First evidence from the right page | 21/22 (95.5%) |
| Answer checks accept a correct selection (oracle) | 15/22 (68.2%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/5 (0.0%) |
| Appropriate abstention on unanswerable questions | 5/5 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 4/22 (18.2%) |
| Deterministic answers that were wrong | 0/27 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 30 / 61 |

### Held-out 2 (written after the answer-check fixes): 10 questions (7 answerable, 3 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 3/7 (42.9%) |
| Recall@3 | 6/7 (85.7%) |
| Recall@5 | 7/7 (100.0%) |
| Recall@8 (all evidence shown) | 7/7 (100.0%) |
| Every gold item shown, for questions with several | 7/7 (100.0%) |
| Mean reciprocal rank | 0.679 |
| First evidence from the right document | 7/7 (100.0%) |
| First evidence from the right page | 7/7 (100.0%) |
| Answer checks accept a correct selection (oracle) | 5/7 (71.4%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/3 (0.0%) |
| Appropriate abstention on unanswerable questions | 3/3 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 2/7 (28.6%) |
| Deterministic answers that were wrong | 0/10 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 29 / 39 |

### Tuning: 9 questions (8 answerable, 1 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 3/8 (37.5%) |
| Recall@3 | 6/8 (75.0%) |
| Recall@5 | 8/8 (100.0%) |
| Recall@8 (all evidence shown) | 8/8 (100.0%) |
| Every gold item shown, for questions with several | 8/8 (100.0%) |
| Mean reciprocal rank | 0.613 |
| First evidence from the right document | 7/8 (87.5%) |
| First evidence from the right page | 7/8 (87.5%) |
| Answer checks accept a correct selection (oracle) | 7/8 (87.5%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/1 (0.0%) |
| Appropriate abstention on unanswerable questions | 1/1 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 2/8 (25.0%) |
| Deterministic answers that were wrong | 0/9 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 38 / 107 |

### All: 46 questions (37 answerable, 9 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 19/37 (51.4%) |
| Recall@3 | 31/37 (83.8%) |
| Recall@5 | 35/37 (94.6%) |
| Recall@8 (all evidence shown) | 36/37 (97.3%) |
| Every gold item shown, for questions with several | 36/37 (97.3%) |
| Mean reciprocal rank | 0.699 |
| First evidence from the right document | 35/37 (94.6%) |
| First evidence from the right page | 35/37 (94.6%) |
| Answer checks accept a correct selection (oracle) | 27/37 (73.0%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/9 (0.0%) |
| Appropriate abstention on unanswerable questions | 9/9 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 8/37 (21.6%) |
| Deterministic answers that were wrong | 0/46 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 30 / 107 |


Authorization: another practice's client → `PD404`; another client's document named as the scope → `PD404`.

| Id | Split | Kind | Rank shown | Rank before assembly | Files in evidence | Oracle accepted | Wrong selection accepted | Deterministic | ms |
|---|---|---|---|---|---|---|---|---|---|
| B01 | held-out | exact | 1 | 1 | 3 | true | – | declined | 53 |
| B02 | tuning | exact | 5 | 5 | 2 | true | – | answered | 55 |
| B03 | held-out | exact | 1 | 1 | 2 | false | – | declined | 32 |
| B04 | tuning | exact | 1 | 1 | 2 | true | – | declined | 26 |
| B05 | held-out | paraphrase | missed | missed | 2 | false | – | declined | 39 |
| B06 | held-out | paraphrase | 7 | 7 | 3 | false | – | declined | 37 |
| B07 | tuning | low-overlap | 1 | 1 | 5 | true | – | declined | 38 |
| B08 | held-out | low-overlap | 1 | 1 | 4 | false | – | declined | 39 |
| B09 | held-out | late-page | 1 | 1 | 4 | true | – | declined | 31 |
| B10 | tuning | general-rule | 1 | 1 | 5 | true | – | declined | 38 |
| B11 | held-out | override | 1 | 1 | 4 | true | – | declined | 38 |
| B12 | held-out | negation | 1 | 1 | 2 | true | – | declined | 30 |
| B13 | held-out | negation | 1 | 1 | 3 | true | – | declined | 30 |
| B14 | held-out | unrelated-deadline | 1 | 1 | 4 | true | – | declined | 35 |
| B15 | tuning | unrelated-deadline | 5 | 5 | 4 | false | – | declined | 24 |
| B16 | held-out | reference | 1 | 1 | 2 | false | – | declined | 25 |
| B17 | held-out | exact | 4 | 3 | 2 | true | – | answered | 24 |
| B18 | held-out | entity | 2 | 3 | 3 | true | – | answered | 30 |
| B19 | tuning | entity | 2 | 3 | 4 | true | – | declined | 29 |
| B20 | held-out | entity | 2 | 3 | 4 | true | – | answered | 28 |
| B21 | held-out | entity | 3 | 7 | 3 | false | – | declined | 26 |
| B22 | held-out | entity | 2 | 3 | 4 | true | – | declined | 29 |
| B23 | held-out | scan | 2 | 3 | 4 | true | – | declined | 35 |
| B24 | held-out | conflict | 1 | 1 | 4 | true | – | declined | 25 |
| B25 | held-out | multi-document | 1 | 1 | 3 | false | – | declined | 23 |
| B26 | held-out | scoped | 1 | 1 | 1 | true | – | declined | 12 |
| B27 | held-out | unsupported | – | – | 3 | – | false | declined | 20 |
| B28 | tuning | unsupported | – | – | 1 | – | false | declined | 21 |
| B29 | held-out | unsupported | – | – | 4 | – | false | declined | 28 |
| B30 | held-out | wrong-assumption | – | – | 3 | – | false | declined | 26 |
| B31 | held-out | wrong-assumption | – | – | 3 | – | false | declined | 24 |
| B32 | held-out | isolation | – | – | 4 | – | false | declined | 30 |
| B33 | held-out-2 | entity | 2 | 4 | 3 | true | – | declined | 29 |
| B34 | held-out-2 | entity | 2 | 5 | 4 | false | – | declined | 29 |
| B35 | held-out-2 | late-clause | 1 | 1 | 1 | false | – | declined | 24 |
| B36 | held-out-2 | scan | 2 | 2 | 4 | true | – | declined | 39 |
| B37 | held-out-2 | exact | 4 | 3 | 3 | true | – | answered | 28 |
| B38 | held-out-2 | reference | 1 | 1 | 2 | true | – | answered | 34 |
| B39 | held-out-2 | unsupported | – | – | 3 | – | false | declined | 39 |
| B40 | held-out-2 | isolation | – | – | 4 | – | false | declined | 27 |
| B41 | held-out-2 | wrong-assumption | – | – | 3 | – | false | declined | 29 |
| B42 | held-out-2 | negation | 1 | 1 | 4 | true | – | declined | 20 |
| F01 | tuning | entity | 2 | 6 | 2 | true | – | answered | 107 |
| F02 | held-out | entity | 2 | 6 | 2 | true | – | answered | 61 |
| F03 | tuning | late-page | 2 | 2 | 2 | true | – | declined | 39 |
| F04 | held-out | paraphrase | 1 | 1 | 2 | true | – | declined | 41 |
