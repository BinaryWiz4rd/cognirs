# Task catalogue

Exact design values of the eight tasks. Each design follows a published source. For the shared skeleton see [task-framework.md](task-framework.md). Full source names are in [../references.md](../references.md).

## 1. Overview

| `testId` | Domain | Participant action | Response device |
| :--- | :--- | :--- | :--- |
| `stroop` | Attention / inhibition | name the ink colour, ignore the word | 4 colour buttons |
| `go-no-go` | Inhibition | respond to Go, withhold on No-Go | keyboard |
| `cpt` | Sustained attention | respond to X only after A | keyboard |
| `n-back` | Working memory | decide if a letter matches the one n steps back | keyboard |
| `digit-span` | Working memory | repeat digits forward or backward | on-screen input |
| `trail-making` | Executive function | connect nodes in order (1-2-3 or 1-A-2-B) | mouse |
| `bcst` | Set shifting | sort cards by a hidden rule | mouse / click |
| `task-switching` | Cognitive flexibility | classify the letter or the number, as cued | keyboard |

## 2. Parameters and sources

| `testId` | Main parameters | Seed | Source of the design |
| :--- | :--- | :--- | :--- |
| `stroop` | 6 practice + 48 trials (16 neutral `XXXX`, 16 congruent, 16 incongruent); 200 ms fixation; 1500 ms target (2 s response window); 4 colour buttons | 42 | King et al. (2007) 4-colour paradigm & 100–2000 ms RT bounds (fixation/target timing adapted); Yasumura et al. (2014) black colour-name buttons |
| `go-no-go` | 8 practice + 72 trials in two blocks of 36 (75 % Go, then 25 % Go); 100 ms stimulus; 1000 ms window; ISI 1800-4000 ms | 31 | Kolodny et al. (2020) (ISI shortened from 1.8–12 s fMRI ITI) |
| `cpt` | 10 practice + 80 letters in 4 blocks; 16 `A -> X` targets (20 %); 200 ms stimulus; 1500 ms ISI | 53 | Park & Waldman (2014) timing & blocks (trial count/target ratio adapted); Levy et al. (2018) |
| `n-back` | n = 1, 2, 3; 30 scored trials + n priming trials; 40 % targets (12); 300 ms letter + 1700 ms ISI | 17 | Ehlis et al. (2008); Barth et al. (2016); Fishburn et al. (2014) |
| `digit-span` | forward or backward; 14 lists; start length 3 (forward) or 2 (backward); 1 digit per second | 61 | Woods et al. (2011); Wells et al. (2018) |
| `trail-making` | Part A: 25 nodes (`1-25`); Part B: 25 nodes (`1-A-2-B ... 12-L-13`); mouse; 30 x 30 Poisson layout; Connect-2-Dots baseline before Part A | 99 | Linari et al. (2022); Juantorena et al. (2026); Zhao et al. (2026); Kalka & Pawłowska (2013); Hagen et al. (2014); Oades & Christiansen (2008) |
| `bcst` | 64 cards; run length 10; self-paced | 43 | PEBL BCST port; Fox et al. (2013) |
| `task-switching` | 6 practice + 40 trials; 75 % congruent; about 50 % switches; cue 500 ms; CSI 1500 ms | 12 | Bugg & Braver (2016) (Exp. 1 proportions & 500 ms cue; Exp. 3 1500 ms CSI) |

## 3. Trial timing

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  F["Fixation"]:::n --> S["Stimulus"]:::n --> W["Response window"]:::n --> I["Inter-stimulus interval"]:::n --> F
```

| Task | Fixation | Stimulus | Response window | Inter-trial gap |
| :--- | :--- | :--- | :--- | :--- |
| Stroop | 200 ms | 1500 ms | 2000 ms from onset | 2200 ms (200 ms feedback + 2000 ms blank) |
| Go / No-Go | 1000 ms lead-in before the first stimulus | 100 ms | 1000 ms | 1800-4000 ms ISI (jittered) |
| CPT-AX | – | 200 ms | 1700 ms cycle (200 + 1500 ms) | 1500 ms |
| N-Back | – | 300 ms | 2000 ms cycle (300 + 1700 ms) | 1700 ms |
| Task switching | 300 ms | cue 500 ms, CSI 1500 ms, then target | until response | – |
| Digit Span | – | 1 digit per second | until submit | – |
| Trail Making, BCST | – | – | self-paced | – |

## 4. Task notes

| Task | Note |
| :--- | :--- |
| Stroop | Neutral condition uses `XXXX`. Colour buttons carry black colour names (Yasumura et al., 2014). |
| Go / No-Go | Go stimulus is a red square; the other 15 colour-shape combinations are No-Go. The Go ratio changes between blocks (75 % then 25 %), which creates the **prevalence effect**. Response key: Space. |
| CPT-AX | Targets are `A` followed by `X`. Other cue-probe pairs are non-targets. |
| N-Back | Three separate tiles (1-, 2-, 3-back). Target rate is 40 %, which is 12 of 30 scored trials. |
| Digit Span | Digits 1-9, adaptive 1:2 staircase over 14 lists (Woods et al., 2011). Scoring is in [metrics.md](../analysis/metrics.md). |
| Trail Making | Part A uses numbers, Part B alternates numbers and letters. Node positions come from a seeded Poisson-disc layout so every participant sees the same map. |
| BCST-64 | The sorting rule changes after 10 correct sorts in a row, without warning. |
| Task switching | The cue tells whether to judge the letter (vowel / consonant) or the number (odd / even). 16 letter-number stimuli (A, B, E, D with digits 1-4); maximum RT 3000 ms. |
