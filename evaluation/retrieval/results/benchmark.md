# Retrieval benchmark

Local disposable database, production retrieval functions and evidence assembly, no model calls. "Oracle" is the selection a careful reader would make from the evidence shown; it measures the answer checks, not a model. Questions and splits are in `evaluation/retrieval/questions.ts`.

### Held-out: 27 questions (22 answerable, 5 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 13/22 (59.1%) |
| Recall@3 | 17/22 (77.3%) |
| Recall@5 | 19/22 (86.4%) |
| Recall@8 (all evidence shown) | 21/22 (95.5%) |
| Every gold item shown, for questions with several | 21/22 (95.5%) |
| Mean reciprocal rank | 0.710 |
| First evidence from the right document | 21/22 (95.5%) |
| First evidence from the right page | 21/22 (95.5%) |
| Answer checks accept a correct selection (oracle) | 13/22 (59.1%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/5 (0.0%) |
| Appropriate abstention on unanswerable questions | 5/5 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 3/22 (13.6%) |
| Deterministic answers that were wrong | 0/27 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 20 / 67 |

### Held-out 2 (written after the answer-check fixes): 10 questions (7 answerable, 3 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 3/7 (42.9%) |
| Recall@3 | 4/7 (57.1%) |
| Recall@5 | 6/7 (85.7%) |
| Recall@8 (all evidence shown) | 6/7 (85.7%) |
| Every gold item shown, for questions with several | 6/7 (85.7%) |
| Mean reciprocal rank | 0.564 |
| First evidence from the right document | 7/7 (100.0%) |
| First evidence from the right page | 7/7 (100.0%) |
| Answer checks accept a correct selection (oracle) | 5/7 (71.4%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/3 (0.0%) |
| Appropriate abstention on unanswerable questions | 3/3 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 2/7 (28.6%) |
| Deterministic answers that were wrong | 0/10 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 20 / 24 |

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
| Answer checks accept a correct selection (oracle) | 6/8 (75.0%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/1 (0.0%) |
| Appropriate abstention on unanswerable questions | 1/1 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 1/8 (12.5%) |
| Deterministic answers that were wrong | 0/9 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 27 / 74 |

### All: 46 questions (37 answerable, 9 not answerable)

| Measure | Result |
|---|---|
| Recall@1 (gold evidence first) | 19/37 (51.4%) |
| Recall@3 | 26/37 (70.3%) |
| Recall@5 | 33/37 (89.2%) |
| Recall@8 (all evidence shown) | 35/37 (94.6%) |
| Every gold item shown, for questions with several | 35/37 (94.6%) |
| Mean reciprocal rank | 0.649 |
| First evidence from the right document | 35/37 (94.6%) |
| First evidence from the right page | 35/37 (94.6%) |
| Answer checks accept a correct selection (oracle) | 24/37 (64.9%) |
| Answer checks accept a plausible wrong selection, unanswerable questions | 0/9 (0.0%) |
| Appropriate abstention on unanswerable questions | 9/9 (100.0%) |
| Answered without a model (deterministic path), answerable questions | 6/37 (16.2%) |
| Deterministic answers that were wrong | 0/46 (0.0%) |
| Retrieval time, median / slowest (ms, warm, local) | 21 / 74 |


Authorization: another practice's client → `PD404`; another client's document named as the scope → `PD404`.

| Id | Split | Kind | Rank shown | Rank before assembly | Files in evidence | Oracle accepted | Wrong selection accepted | Deterministic | ms |
|---|---|---|---|---|---|---|---|---|---|
| B01 | held-out | exact | 1 | 1 | 3 | true | – | declined | 32 |
| B02 | tuning | exact | 5 | 5 | 3 | true | – | answered | 31 |
| B03 | held-out | exact | 1 | 1 | 2 | false | – | declined | 20 |
| B04 | tuning | exact | 1 | 1 | 2 | true | – | declined | 20 |
| B05 | held-out | paraphrase | missed | missed | 2 | false | – | declined | 20 |
| B06 | held-out | paraphrase | 7 | 7 | 3 | false | – | declined | 15 |
| B07 | tuning | low-overlap | 1 | 1 | 5 | true | – | declined | 20 |
| B08 | held-out | low-overlap | 1 | 1 | 4 | false | – | declined | 20 |
| B09 | held-out | late-page | 1 | 1 | 4 | true | – | declined | 22 |
| B10 | tuning | general-rule | 1 | 1 | 5 | true | – | declined | 27 |
| B11 | held-out | override | 1 | 1 | 4 | true | – | declined | 19 |
| B12 | held-out | negation | 1 | 1 | 2 | true | – | declined | 18 |
| B13 | held-out | negation | 1 | 1 | 3 | true | – | declined | 18 |
| B14 | held-out | unrelated-deadline | 1 | 1 | 4 | true | – | declined | 29 |
| B15 | tuning | unrelated-deadline | 5 | 5 | 4 | false | – | declined | 23 |
| B16 | held-out | reference | 1 | 1 | 2 | false | – | declined | 24 |
| B17 | held-out | exact | 4 | 3 | 2 | true | – | answered | 23 |
| B18 | held-out | entity | 2 | 3 | 3 | true | – | answered | 26 |
| B19 | tuning | entity | 5 | 5 | 4 | true | – | declined | 34 |
| B20 | held-out | entity | 7 | 7 | 4 | false | – | declined | 22 |
| B21 | held-out | entity | 3 | 5 | 3 | false | – | declined | 25 |
| B22 | held-out | entity | 4 | 9 | 5 | false | – | declined | 21 |
| B23 | held-out | scan | 2 | 3 | 4 | true | – | declined | 17 |
| B24 | held-out | conflict | 1 | 1 | 4 | true | – | declined | 17 |
| B25 | held-out | multi-document | 1 | 1 | 3 | false | – | declined | 16 |
| B26 | held-out | scoped | 1 | 1 | 1 | true | – | declined | 7 |
| B27 | held-out | unsupported | – | – | 3 | – | false | declined | 15 |
| B28 | tuning | unsupported | – | – | 1 | – | false | declined | 15 |
| B29 | held-out | unsupported | – | – | 4 | – | false | declined | 16 |
| B30 | held-out | wrong-assumption | – | – | 4 | – | false | declined | 31 |
| B31 | held-out | wrong-assumption | – | – | 3 | – | false | declined | 19 |
| B32 | held-out | isolation | – | – | 4 | – | false | declined | 23 |
| B33 | held-out-2 | entity | 2 | 15 | 2 | true | – | declined | 20 |
| B34 | held-out-2 | entity | missed | 9 | 4 | false | – | declined | 24 |
| B35 | held-out-2 | late-clause | 1 | 1 | 1 | false | – | declined | 18 |
| B36 | held-out-2 | scan | 5 | 5 | 4 | true | – | declined | 21 |
| B37 | held-out-2 | exact | 4 | 4 | 3 | true | – | answered | 22 |
| B38 | held-out-2 | reference | 1 | 1 | 2 | true | – | answered | 20 |
| B39 | held-out-2 | unsupported | – | – | 3 | – | false | declined | 20 |
| B40 | held-out-2 | isolation | – | – | 3 | – | false | declined | 20 |
| B41 | held-out-2 | wrong-assumption | – | – | 3 | – | false | declined | 21 |
| B42 | held-out-2 | negation | 1 | 1 | 4 | true | – | declined | 15 |
| F01 | tuning | entity | 3 | 11 | 3 | false | – | declined | 74 |
| F02 | held-out | entity | 2 | 7 | 2 | true | – | answered | 67 |
| F03 | tuning | late-page | 2 | 2 | 2 | true | – | declined | 49 |
| F04 | held-out | paraphrase | 1 | 1 | 2 | true | – | declined | 35 |
