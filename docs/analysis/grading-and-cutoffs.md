# Grading and cut-offs

This page explains how COGNIRS turns task metrics into the levels **strong**, **typical** and **weak**, and where every cut-off number comes from. Code: `src/analysis/Cutoffs.js`, `src/analysis/SessionInsights.js` and `src/analysis/NormativeReferences.js`.

## 1. Overview

| Item | Value |
| :--- | :--- |
| Levels | `strong`, `typical`, `weak` |
| One file for all numbers | `src/analysis/Cutoffs.js` (each entry stores `basis` and `src`) |
| Age bands | child (age 12 or younger), adult (all others) |
| Helper | `getCutoff(id, { age, n })` returns the spec for one metric, or `null` when not graded |
| Meaning | rules of thumb for simplified tasks, **not** clinical norms |

## 2. How the grading works

`SessionInsights.js` turns the metrics into one level per area: **strong**, **typical** or **weak**. Each metric has two cut-offs. If an area uses several metrics, the worst level wins, and "strong" needs all metrics to be strong.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  R["Trial results"] --> M["Metric (e.g. d', RT interference)"]
  M --> G{"Compare with two cut-offs"}
  G -->|"better than strong cut-off"| S["strong"]
  G -->|"between cut-offs"| T["typical"]
  G -->|"worse than weak cut-off"| W["weak + tip"]
  S --> C["combine(): worst level wins"]
  T --> C
  W --> C
  C --> O["Results page summary"]
```

All cut-offs live in one file, `src/analysis/Cutoffs.js`, together with their source. One rule is used everywhere, and it is the same rule that the reference bars on the Results page use:

- **strong:** at or better than the published healthy-control mean;
- **weak:** more than 2 SD worse than that mean (the "outside" band of the reference bar), or the published lower-tail threshold where the paper gives one (digit span: 5th percentile for forward, 3.8th percentile for backward);
- **typical:** everything in between.

If no healthy reference is published for a group, that area is **not graded** (adult Go/No-Go, adult n-back). If a paper prints only the mean and no spread, there is no weak value and the metric can only be strong or typical. Participants aged 12 or younger get child cut-offs where a child sample exists (Go/No-Go, n-back); all others get adult values. The cut-offs are **fixed rules of thumb for these simplified tasks**. They are not clinical norms and are not adjusted for sex.

## 3. Cut-offs and their sources

### 3.1 Cut-offs used by the code

"Basis": **printed** = mean and SD are printed in the paper; **derived** = computed from printed numbers (method below the table); **mean** = only the healthy mean is printed, so there is no weak value. Values that no article supports were removed (see note 2).

| Task | Metric | Strong | Weak | Healthy value in the literature | Reference | Basis |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Stroop | Accuracy (all trials) | $\ge$ 96.4% | < 85.1% | 96.4% (mean of the three condition error rates; SD 5.6 pp) | King et al. (2007), Table 2 | derived |
| Stroop | RT interference (incongruent - neutral) | $\le$ 69 ms | > 216 ms | 69 ms (841 - 772); SD 73 ms | King et al. (2007), Table 2 and interaction F test | derived |
| Go / No-Go, age $\le$ 12 (adults: not graded) | Rare No-Go commission rate | $\le$ 29% | > 67% | 29% $\pm$ 19 (healthy, 3:1 Go to No-Go, 8-13 y); ADHD 38% $\pm$ 20 | Vaurio et al. (2009), Table 2 | printed |
| Trail Making | B/A time ratio | $\le$ 1.48 | > 2.19 | 1.48 $\pm$ 0.35 (147.65% $\pm$ 35.30%) | Zhao et al. (2026), Table 2 | printed |
| Trail Making | Completion time, single part (A / B) | $\le$ 20.28 / 29.01 s | > 38.76 / 52.09 s | A 20.28 $\pm$ 9.24 s, B 29.01 $\pm$ 11.54 s | Zhao et al. (2026), Table 2 | printed |
| N-Back, age $\le$ 12 | $d'$ at 1 / 2 / 3-back | $\ge$ 2.74 / 1.40 / 0.93 | < 0.90 / 0.46 / 0.03 | healthy 2.74 $\pm$ 0.92, 1.40 $\pm$ 0.47, 0.93 $\pm$ 0.45 (8-12 y, 99 trials per level); ADHD 2.37, 1.00, 0.55 | Yan & Huang-Pollock (2023), Table 1 | printed |
| Digit Span forward | Mean span | $\ge$ 6.52 | < 5.08 | 6.52 $\pm$ 1.00; 5th percentile 5.08 | Woods et al. (2011), Exp. 2 | printed |
| Digit Span backward | Mean span | $\ge$ 4.91 | < 3.25 | 4.91 $\pm$ 1.06; 3.8th percentile 3.25 | Woods et al. (2011), Exp. 2 | printed |
| BCST-64 | Perseverative errors | $\le$ 12.9% | > 30.3% | 12.9% $\pm$ 8.7 (first 64 trials) | Fox et al. (2013), Table 1 | printed |
| BCST-64 | Total errors | $\le$ 30.8% | > 60.4% | 30.8% $\pm$ 14.8 | Fox et al. (2013), Table 1 | printed |
| Task switching | Accuracy (75% congruent) | $\ge$ 94.6% | < 84.1% | errors repeat / switch: congruent 3.6 / 3.7%, incongruent 9.6 / 11.8%; SD 5.2 pp | Bugg & Braver (2016), Table 2 | derived |
| Task switching | Task-rule congruency effect | $\le$ 64 ms | none | 64 ms (mostly congruent list) | Bugg & Braver (2016), Exp. 1 | mean |
| Task switching | Switch cost | $\le$ 43 ms | none | 43 ms (904 - 861 ms) | Bugg & Braver (2016), Exp. 1 | mean |
| CPT-AX | all metrics | - | - | reported, not graded (see note 5) | Park & Waldman (2014); Levy et al. (2018) | - |

How the derived values were computed:

- **Stroop accuracy:** the three condition error rates of King et al. (2007) are 3.6%, 2.3% and 5.0%, so accuracy is 96.4%. Their SDs are SEM $\times \sqrt{22}$ = 6.1, 3.3 and 7.5 pp; the mean of these (5.6 pp) is used, which slightly overstates the SD of the combined score. Weak = 96.4 - 2 $\times$ 5.6.
- **Stroop interference SD:** in King et al. (2007) the group $\times$ trial-type interaction is $F(1, 42) = 5.1$ for a group difference of 50 ms (119 - 69). For two groups of 22 this gives $SD = 50 / (\sqrt{5.1} \cdot \sqrt{2/22}) \approx 73$ ms, so weak = 69 + 2 $\times$ 73.
- **Task switching accuracy:** with 75% congruent trials and about 50% switches, healthy accuracy is $0.75 \times 96.35 + 0.25 \times 89.3 = 94.6\%$. The SD (5.2 pp) is the 75/25 mix of the cell SEs $\times \sqrt{52}$ (congruent 4.7, incongruent 6.9 pp).
- **Trail Making:** OCTAL reports the ratio as a percentage; $147.65 / 100 = 1.48$ and $35.30 / 100 = 0.353$.

Notes:

1. **Trail Making:** paper-and-pencil ratios are 2.0-2.9 (Kalka & Pawłowska, 2013; Oades & Christiansen, 2008), digital versions 1.3-1.5 (Piper et al., 2015: 1.28, maximum 2.10, N = 180; Zhao et al., 2026: 1.48). Only the digital 25-node values of Zhao et al. (2026) are used, because they match the app and print mean and SD.
2. **Children:** all child samples are well below the adult values (n-back $d'$, Go/No-Go commission errors). For digit span, Turkish children aged 7-12 reach 5.78 forward and 4.39 backward on a different scale (WISC-R scoring), so no child cut-off was created for it. For the BCST, children with ADHD make about 40% errors (Frontiers in Psychiatry 2026, fpsyt-17-1874399), which is typical under the adult cut-offs. Children aged 12 or younger still use the adult cut-offs for Stroop, digit span, BCST, Trail Making and task switching because no comparable child values were found.
3. **BCST:** the healthy perseverative-error rate agrees across three samples (Fox 12.9%; Piper 12.9%; Karakaya 12.5% healthy vs. 13.5% ADHD, all young adults), so 12.9% is a stable reference. Task-switching values come from undergraduate students.
4. **CPT-AX:** no cut-offs are defined because no suitable healthy reference was found. Its metrics are reported only.

### 3.2 Reference bars on the Results page

`NormativeReferences.js` draws a Control and an ADHD bar for the metrics below. Every number is taken from the paper; where a paper prints only an SEM, the SD is SEM $\times \sqrt{n}$. A group without a published value is left out. Participants aged 12 or younger get the child rows where they exist.

| Task | Metrics with bars | Reference |
| :--- | :--- | :--- |
| Stroop | error rate and mean RT per condition, interference (RT and errors) | King et al. (2007), Table 2 |
| Go / No-Go, adults | ADHD bar only: commission errors 7.6 / 1.0%, Go RT 524 / 586 ms, RT variability 82.3 / 81.9 ms (rare / prevalent No-Go); no Control bar | Kolodny et al. (2020), Section 3.1 |
| Go / No-Go, age $\le$ 12 | commission errors and Go RT (rare No-Go only) | Vaurio et al. (2009), Table 2 |
| N-Back, adults | mean RT of hits: 559, 665, 800 ms for 1-, 2-, 3-back (means only) | Fishburn et al. (2014) |
| N-Back, age $\le$ 12 | $d'$ at 1-, 2-, 3-back | Yan & Huang-Pollock (2023), Table 1 |
| Digit Span | mean span, forward 6.52 $\pm$ 1.00 and backward 4.91 $\pm$ 1.06 | Woods et al. (2011), Exp. 2 |
| Trail Making | completion time, Part A 20.28 $\pm$ 9.24 s, Part B 29.01 $\pm$ 11.54 s | Zhao et al. (2026), Table 2 |
| BCST-64 | total and perseverative errors | Fox et al. (2013), Table 1 |
| Task switching | congruent accuracy 96.4%, incongruent accuracy 89.3%, TRCE 64 ms, switch cost 43 ms (means only) | Bugg & Braver (2016) |

### 3.3 fNIRS interpretation settings

| Setting | Value | Basis |
| :--- | :--- | :--- |
| `RESPONSE_EFFECT_SIZE` (HbO change in SD units that counts as a response) | 0.5 | Heuristic. Cohen's "medium" effect (Cohen, 1988), also used by Barth et al. (2016) to mark channels |
| HbO should rise with n-back load (1 -> 2 -> 3) | text rule | Fishburn et al. (2014): bilateral dlPFC activation grew linearly with load, stronger on the left |

What the supplied fNIRS papers lead us to expect (descriptive, not graded):

| Task | Expected prefrontal pattern | Reference |
| :--- | :--- | :--- |
| N-Back | Higher HbO with higher load in dlPFC; adults with ADHD show smaller HbO increases at 2-back in ventrolateral PFC; children with ADHD showed no difference in a face working-memory task | Fishburn et al. (2014); Ehlis et al. (2008); Schecklmann et al. (2010) |
| Stroop | Lateral PFC activation in both groups; delayed hemodynamic response in boys with ADHD; stronger right dlPFC deoxy-Hb during interference (weak result: one of eight comparisons, no correction) | Moser et al. (2009); Yasumura et al. (2014) |
| Trail Making | Activation in dlPFC, frontopolar cortex and Broca's area in both parts; medium-sized larger dlPFC response in B than in A | Hagen et al. (2014) |