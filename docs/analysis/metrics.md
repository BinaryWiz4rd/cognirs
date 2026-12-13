# Task metrics

This page lists the numbers that are calculated from the trials of each task. The builders live in `src/tasks/taskRegistry.js` (`summarize...` functions) and in `src/analysis/TrailMakingMetrics.js`. Grading of these numbers is explained in [grading-and-cutoffs.md](grading-and-cutoffs.md).

## 1. Metrics per task

| Task | Metric | Definition | Source |
| :--- | :--- | :--- | :--- |
| Stroop | Accuracy | correct trials / all trials | King et al. (2007) |
| Stroop | Mean RT per condition | mean RT of **correct** trials; RT below 100 ms or above 2000 ms is dropped | King et al. (2007) |
| Stroop | RT interference | $\text{RT}_{\text{inc}} - \text{RT}_{\text{neu}}$ | King et al. (2007) |
| Stroop | Error interference | error rate incongruent - neutral (percentage points) | King et al. (2007) |
| Stroop | Facilitation | $\text{RT}_{\text{neu}} - \text{RT}_{\text{con}}$ | King et al. (2007) |
| Stroop | Interference rate | $(C_{\text{neu}} - C_{\text{inc}})/C_{\text{neu}}$, with $C$ = correct count | Yasumura et al. (2014) |
| Stroop | RT variability | coefficient of variation: RT SD / RT mean over valid responses | – |
| Go / No-Go | Commission errors | responses to No-Go, per condition (main inhibition index) | Kolodny et al. (2020) |
| Go / No-Go | Omissions | missed Go trials | Kolodny et al. (2020) |
| Go / No-Go | Go RT | mean and SD of Go reaction time | Kolodny et al. (2020) |
| Go / No-Go | Prevalence effect | difference between the 25 % Go block and the 75 % Go block | Kolodny et al. (2020) |
| CPT-AX | Omissions, commissions | missed targets, responses to non-targets | Park & Waldman (2014) |
| CPT-AX | $d'$ and $\ln\beta$ | sensitivity and response bias (formulas below) | Park & Waldman (2014) |
| CPT-AX | Block-to-block SD | spread of performance between the 4 blocks | Levy et al. (2018) |
| CPT-AX | Hit RT, RT variability | mean and SD of RT on hits | Levy et al. (2018) |
| N-Back | Hits, false alarms, misses | standard signal-detection counts | Ehlis et al. (2008) |
| N-Back | Hit RT | mean RT of hits | Fishburn et al. (2014) |
| N-Back | $d'$ | log-linear corrected sensitivity (formulas below) | Hautus (1995) |
| Digit Span | Mean span (MS) | mean list length from the adaptive staircase | Woods et al. (2011) |
| Digit Span | Maximum length (ML) | longest list correctly reported on any trial | Woods et al. (2011) |
| Digit Span | Two-error maximum length (TE-ML) | reported for comparison with Wechsler norms only | Woods et al. (2011) |
| Digit Span | Lists correct, digit accuracy | share of full lists and of single digits correct | Wells et al. (2018) |
| Trail Making | Completion time | time to connect all nodes | Zhao et al. (2026) |
| Trail Making | Errors | uncorrected errors and self-corrected errors | Hagen et al. (2014) |
| Trail Making | Inter-item RT variability | SD and CV of the time between nodes | Linari et al. (2022) |
| Trail Making | Path deviation | area between the drawn path and the ideal straight segments between nodes (`pathAreaPx2` in exports) | Juantorena et al. (2026) |
| Trail Making | Movement states | pointer speed split into search, travel and hesitation | Juantorena et al. (2026) |
| Trail Making | Motor inhibition | pointer dwell near the correct versus wrong targets, a cursor version of a gaze measure | Linari et al. (2022) |
| Trail Making | B - A, B / A, corrected ratio | formulas below | Kalka & Pawłowska (2013) |
| Task switching | Accuracy | correct trials / all trials | Bugg & Braver (2016) |
| Task switching | TRCE | task-rule congruency effect: RT incongruent - RT congruent | Bugg & Braver (2016) |
| Task switching | Switch cost | RT switch - RT repeat | Bugg & Braver (2016) |
| Task switching | Timeouts | trials without an answer in time | – |
| BCST-64 | Categories | number of completed categories | Fox et al. (2013) |
| BCST-64 | Total errors | all wrong sorts | Fox et al. (2013) |
| BCST-64 | Perseverative / non-perseverative errors | errors that repeat the old rule / other errors | Fox et al. (2013) |
| BCST-64 | Failure to maintain set | an error after at least five correct responses in a row | Fox et al. (2013) |
| BCST-64 | Learning to learn | mean change in error percentage between completed categories; negative means improvement | Fox et al. (2013) |

## 2. Formulas

### 2.1 Sensitivity $d'$ (N-Back and CPT-AX)

To avoid infinite values for perfect scores, a **log-linear correction** is used (Hautus, 1995). With $H$ hits, $FA$ false alarms, $N_T$ targets and $N_N$ non-targets:

$$
\mathrm{HR} = \frac{H + 0.5}{N_T + 1}, \qquad
\mathrm{FAR} = \frac{FA + 0.5}{N_N + 1}, \qquad
d' = z(\mathrm{HR}) - z(\mathrm{FAR})
$$

For CPT-AX the response bias is

$$
\ln\beta = \frac{z(\mathrm{FAR})^2 - z(\mathrm{HR})^2}{2}
$$

$z$ is the inverse normal CDF (Acklam algorithm, relative error below $1.2 \times 10^{-9}$), implemented in `inverseNormalCdf()`.

| Case | Value |
| :--- | :--- |
| N-Back default targets / non-targets | 12 / 18 |
| Maximum $d'$ with these counts | 3.71 |
| Returned when a class has no trials | `null` |

### 2.2 Trail Making ratios

With completion times $A$ (Part A), $B$ (Part B) and the Connect-2-Dots baseline time $c$:

$$
\Delta = B - A, \qquad \text{ratio} = \frac{B}{A}, \qquad \text{corrected ratio} = \frac{B - c}{A - c}
$$

The baseline $c$ removes pure hand-movement time from both parts.

### 2.3 Stroop interference rate

$$
\text{rate} = \frac{C_{\text{neu}} - C_{\text{inc}}}{C_{\text{neu}}}
$$

## 3. Data-quality rules

| Rule | Effect |
| :--- | :--- |
| `reactionTime` is `null` for non-responses | non-responses never enter RT means |
| RT below 100 ms (Stroop) | treated as premature, excluded from RT |
| RT above 2000 ms (Stroop) | outside the response window, excluded |
| Only valid RTs (finite and above 0) enter means | applies to all tasks |
| SD needs at least 2 values | otherwise `null` |