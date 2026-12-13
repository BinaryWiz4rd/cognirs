# COGNIRS - technical documentation

This document explains how COGNIRS works: the architecture, the fNIRS data path, the cognitive tasks, how results are graded, and what is exported. For installation and running a session, see the main [README.md](../README.md).

## Contents

1. [Architecture](#1-architecture)
2. [LSL-to-WebSocket bridge](#2-lsl-to-websocket-bridge)
3. [Browser fNIRS layer](#3-browser-fnirs-layer)
4. [Core, session lifecycle and privacy](#4-core-session-lifecycle-and-privacy)
5. [Cognitive tasks](#5-cognitive-tasks)
6. [Metrics and summary insights](#6-metrics-and-summary-insights)
7. [Data exports](#7-data-exports)
8. [Testing](#8-testing)

## 1. Architecture

Hardware acquisition and task execution are kept separate. Both sides talk only through a central `EventBus`, and all timestamps live on one clock, `performance.now()`. This is what lets a trial marker line up with the fNIRS sample recorded at the same moment.

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#0d1117',
    'primaryTextColor': '#e6edf3',
    'primaryBorderColor': '#93c5fd',
    'lineColor': '#93c5fd',
    'secondaryColor': '#161b22',
    'tertiaryColor': '#0d1117',
    'tertiaryTextColor': '#bae6fd',
    'textColor': '#bae6fd',
    'edgeLabelBackground': '#0d1117',
    'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
  }
}}%%
flowchart LR
  classDef source fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd
  classDef core fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef export fill:#0d1117,stroke:#4a7fd4,stroke-width:2px,color:#93c5fd

  C20["Cortivision C20"]:::source -->|BT / Wi-Fi| CV2["CortiView 2"]:::source
  CV2 -->|LSL| Bridge["lsl_bridge.py"]:::source
  Bridge -->|WS :5732| CortiAdp["CortivisionAdapter"]:::core

  USB["USB Serial fNIRS"]:::source -->|WebSerial 115200| FnirsAdp["FNIRSAdapter"]:::core
  Sim["50 Hz Simulator"]:::source -->|20 ms tick| FnirsAdp

  CortiAdp --> Device["FNIRSDevice"]:::core
  FnirsAdp --> Device
  Device --> Recorder["FNIRSRecorder"]:::core

  SessMgr["SessionManager"]:::core --> Tasks["BaseTask (8 tasks)"]:::core
  Tasks -->|EventBus markers| Recorder
  SessMgr --> Exporter["SessionExporter"]:::export
  Recorder --> Exporter
  SessMgr --> Insights["SessionInsights"]:::core
  Recorder --> Insights
```

Repository layout (main folders only):

```text
cognirs-dashboard/
├── docs/TECHNICAL.md        # this file
├── scripts/lsl_bridge.py    # LSL -> WebSocket bridge (CortiView 2)
├── src/
│   ├── core/                # EventBus, Logger, StateManager, navigation guard
│   ├── fnirs/               # adapters, parser, ClockMapper, device, recorder
│   ├── session/             # SessionManager, SessionExporter
│   ├── tasks/               # BaseTask, 8 task classes, taskRegistry
│   ├── analysis/            # SessionInsights, HemodynamicAnalysis, TrailMakingMetrics
│   ├── ui/                  # pages (Home, Setup, Results) and components
│   └── utils/               # DataUtils, Random, Timer, PoissonLayout
├── tests/frontend/          # Vitest + jsdom suites
└── tests/bridge/            # Pytest suite for the bridge
```

## 2. LSL-to-WebSocket bridge

Browsers cannot open Lab Streaming Layer (LSL) sockets, because `liblsl` is a native library. `scripts/lsl_bridge.py` reads the LSL concentration stream from **CortiView 2** (Cortivision PHOTON Cap C20) and forwards it as JSON frames over a local WebSocket (`ws://127.0.0.1:5732`).

Setup (Python 3.10-3.12 gives prebuilt `pylsl` wheels):

```bash
python3 -m venv .venv && source .venv/bin/activate     # Windows: py -3.12 -m venv .venv
python -m pip install -r scripts/requirements.txt
python scripts/lsl_bridge.py
```

| Flag | Default | Meaning |
| :--- | :--- | :--- |
| `--host` / `--port` | `127.0.0.1` / `5732` | WebSocket bind address |
| `--stream-name` | none | Exact LSL stream name; otherwise search by type, then by name (`corti`, `fnirs`, `nirs`, `photon`) |
| `--stream-type` | `NIRS` | LSL stream type |
| `--origin` | localhost :3000 / :4173 | Allowed browser `Origin` (repeatable) |
| `--simulate` | off | Synthetic 50 Hz, 8-channel `HbO`/`HbR` frames, each marked `"simulated": true` |

Key behaviours:

- **Channels:** `parse_channel_layout()` reads the LSL XML description and groups `HbO`/`HbR` pairs into channels `0..N-1`. Without metadata it assumes interleaved pairs.
- **Timing:** the inlet is polled every 10 ms with `proc_clocksync | proc_dejitter | proc_monotonize`. The LSL clock is anchored to Unix time once at start-up, so later OS clock jumps do not shift the recording.
- **Robustness:** `NaN`/`Inf` values are dropped. A missing stream is retried every 2 s, a lost stream after 1 s. Clients that do not accept data within 1 s are closed, so one stalled tab cannot block the others.
- **Security:** connections from origins that are not on the allow-list get HTTP 403, so another web page cannot read the physiological stream. A bridge on another PC needs `--host 0.0.0.0` and a matching `--origin`.

## 3. Browser fNIRS layer

All transports feed `FNIRSDevice`, which passes normalised samples to `FNIRSRecorder`.

| Mode | Adapter | Transport | Rate | Channels |
| :--- | :--- | :--- | :--- | :--- |
| `cortivision` | `CortivisionAdapter` | WebSocket | device / LSL rate | dynamic (C20 montage) |
| `simulator` | `FNIRSAdapter` | in-browser timer (20 ms) | 50 Hz | 8 |
| `serial` | `FNIRSAdapter` + `FNIRSParser` | WebSerial 115200 baud | device rate | 8 |

**Clock mapping (`ClockMapper`).** Device timestamps (ms) are mapped to `performance.now()`. For every batch, `arrival - maxDeviceTs` is pushed into a sliding window of 64 values and the **minimum** is used as the offset. Delays are never negative, so the smallest value is the least delayed one; a mean would be biased upward by network jitter. A jump of more than 1000 ms re-anchors the estimate (forward jumps at once, backward jumps after 5 batches). Sample times are never in the future and never run backwards.

**Frame validation.** A frame is accepted only if `hbo`/`hbr` are finite numbers and the channel is a non-negative integer. Counters (`batches`, `framesAccepted`, `framesDropped`, `malformedMessages`) are stored with the recording. `connect()` times out after 5000 ms and cannot hang if `disconnect()` is called during the attempt.

**Serial packet (16 bytes, little-endian).**

| Offset | Size | Field | Notes |
| :--- | :--- | :--- | :--- |
| 0 | 1 | sync | `0xAA` |
| 1 | 1 | length | `16` |
| 2-5 | 4 | `timestamp` | `uint32`, device ms |
| 6-9 | 4 | `hbo` | `float32`, µmol/L |
| 10-13 | 4 | `hbr` | `float32`, µmol/L |
| 14 | 1 | `channel` | `uint8`, 0-7 |
| 15 | 1 | checksum | sum of bytes 0-14, mod 256 |

On a bad length or checksum the parser drops one byte and searches for the next `0xAA`. The buffer is capped at 64 KB.

**Recording (`FNIRSRecorder`).** Each sample gets `relativeTime` (ms since recording start). Markers `TEST_START`, `TEST_END`, `TRIAL_START`, `TRIAL_END` are stamped on the same timeline and carry only primitive fields. The recording stores:

- `source`: mode, transport, URL, baud rate, `simulated`. Once a recording is flagged simulated it stays so.
- `quality`: sample count, per-channel counts, gaps (delivery interval above 500 ms, at most 200 listed), effective rate and the adapter counters.

**Signal health (`FNIRSDevice`).** A 500 ms watchdog raises `FNIRS_SIGNAL_LOST` when no sample arrives for 2000 ms and `FNIRS_SIGNAL_RESTORED` on the next sample. If the stream closes with a code other than 1000, a `STREAM_INTERRUPTED` marker is written and the session continues with behavioural data only. There is no automatic reconnect. If the user reconnects, `STREAM_RECONNECTED` is written and samples continue on the same timeline.

## 4. Core, session lifecycle and privacy

- **`EventBus`:** `on`, `once`, `off`, `emit`, `listenerCount`, `clear`. `emit()` works on a copy of the listener set, so removing a listener during dispatch is safe.
- **`StateManager`:** reactive store (`participant`, `session`, `fnirsStatus`, `fnirsMode`, `fnirsUrl`, `currentTest`, `currentPage`). `getState()` returns a frozen snapshot; `setState()` does nothing if no value changed.
- **`navigation.js` / `router.js`:** pages navigate through `requestNavigation()`, which asks for confirmation once if a session or recording is active. Only `router.js` aborts a running session.
- **`SessionManager`:** creates a session UUID, runs the queued tasks with a 1200 ms pause between them, starts and stops the fNIRS recording, and emits `SESSION_ENDED` or `SESSION_ABORTED`. While a session runs it blocks accidental page unload and logs `TAB_HIDDEN` / `TAB_VISIBLE`, because timers are unreliable in hidden tabs. The session schema (version 2) is: `schemaVersion`, `id`, `startTime`, `endTime`, `participant`, `environment`, `battery[]`, `fnirsPreflight`, `events[]`, `tests[]`, `fnirs`.

**Privacy (the app is meant to run offline):**

- Fonts are bundled with `@fontsource`; no external CDN is contacted. `index.html` sets a strict Content-Security-Policy (`default-src 'self'`, `connect-src 'self' ws: wss:` because the bridge URL is configurable).
- Setup-page drafts stay in a JS object in RAM and are never written to `sessionStorage`.
- The `sessionStorage` backup (`cognirs:last_session`) keeps only `{ id }` as participant data, no raw samples or markers, and expires after 1 hour.
- **Clear data from this browser** removes the session, participant and backup, and is refused while a session runs.
- The Results page warns before reload while unexported data are in RAM. The exported JSON/CSV files are the only complete record.

## 5. Cognitive tasks

All eight tasks extend `BaseTask` (registered in `taskRegistry.js`) and run in three steps: instructions, animated preview, test (3 s countdown, then trials). Stimulus order comes from a seeded Park-Miller generator, so a sequence can be reproduced:

$$
s_{k+1} = (16807 \cdot s_k) \bmod (2^{31} - 1)
$$

| `testId` | Domain | Main parameters | Source of the design |
| :--- | :--- | :--- | :--- |
| `stroop` | Attention / inhibition | 6 practice + 48 trials (16 neutral `XXXX`, 16 congruent, 16 incongruent); 200 ms fixation, 1500 ms target + 500 ms blank (2 s response window); 4 colour buttons; seed 42 | King et al. (2007) timing; Yasumura et al. (2014) black colour-name buttons |
| `go-no-go` | Inhibition | 8 practice + 72 trials in two blocks of 36 (75% Go, then 25% Go); 100 ms stimulus, 1000 ms window, ISI 1800-4000 ms; seed 31 | Kolodny et al. (2020) |
| `cpt` | Sustained attention | 10 practice + 80 letters in 4 blocks, 16 `A->X` targets (20%), 200 ms stimulus, 1500 ms ISI; seed 53 | Park & Waldman (2014); Levy et al. (2018) |
| `n-back` | Working memory | n = 1, 2, 3; 30 scored trials + n priming trials, 40% targets (12), 300 ms letter + 1700 ms ISI; seed 17 | Ehlis et al. (2008); Barth et al. (2016); Fishburn et al. (2014) |
| `digit-span` | Working memory | forward or backward, 14 lists, start length 3 / 2, 1 digit per second | Woods et al. (2011); Wells et al. (2018) |
| `trail-making` | Executive function | Part A: 25 nodes (`1-25`). Part B: 25 nodes (`1-A-2-B ... 13-L`). Mouse, 30x30 Poisson layout, Connect-2-Dots baseline before Part A; seed 99 | Linari et al. (2022); Juantorena et al. (2026); Zhao et al. (2026, OCTAL); Kalka & Pawłowska (2013); Hagen et al. (2014); Oades & Christiansen (2008) |
| `bcst` | Set shifting | 64 cards, run length 10, self-paced; seed 43 | PEBL BCST port; Fox et al. (2013) |
| `task-switching` | Cognitive flexibility | 6 practice + 40 trials, 75% congruent, about 50% switches, CSI 1500 ms; seed 12 | Bugg & Braver (2016) |

Rules that apply to all tasks:

- **A non-response has `reactionTime: null`** (omission, correct rejection, timeout, unanswered trial). It is exported as an empty cell, never as the trial length.
- **Held keys are ignored** (`BaseTask._attachKey`), so key auto-repeat cannot count as responses.
- **Every configured trial is recorded** with a continuous `trialIndex`. N-Back counts its n priming stimuli, so its first scored trial has index n.
- `TEST_ENDED` carries a copy of the results, so listeners cannot change the task data.
- Timing uses `setTimeout` and `performance.now()` in the input handler. Jitter is at millisecond level and not frame-aligned. For sub-frame accuracy a photodiode and response box are needed. PEBL reports about 5 ms keyboard precision (Mueller & Piper, 2014); this app has not been benchmarked.

## 6. Metrics and summary insights

### 6.1 Metrics per task

- **Stroop:** accuracy, mean RT per condition, interference $\text{RT}_{\text{inc}} - \text{RT}_{\text{neu}}$, error interference (percentage points), facilitation, interference rate $(C_{\text{neu}} - C_{\text{inc}})/C_{\text{neu}}$ (Yasumura et al., 2014), RT variability. RT means use correct trials only and drop RTs below 100 ms or above 2000 ms (King et al., 2007).
- **Go / No-Go:** commission errors per condition (main inhibition index), omissions, mean and SD of Go RT, prevalence effect.
- **CPT-AX:** omissions, commissions, $d'$, $\ln\beta$, block-to-block SD, hit RT and its variability. Reported only, not graded.
- **N-Back:** hits, false alarms, misses, hit RT, and sensitivity $d' = z(\text{HR}) - z(\text{FAR})$ with the log-linear correction (Hautus, 1995):

  $$\text{HR} = \frac{H + 0.5}{N_{\text{targets}} + 1}, \qquad \text{FAR} = \frac{FA + 0.5}{N_{\text{non-targets}} + 1}$$

  This keeps $d'$ finite for perfect scores. $z$ is the Acklam inverse normal CDF (relative error below $1.2 \times 10^{-9}$). With the default 12 targets and 18 non-targets, the maximum is $d' = 3.71$.
- **Digit Span:** mean span (MS), maximum length (ML), two-error span, lists correct, digit accuracy.
- **Trail Making:** completion time, uncorrected and self-corrected errors, inter-item RT variability (CV), path deviation, search/travel/hesitation states, motor inhibition. Part A + B together give the B-A difference, the B/A ratio and the motor-corrected ratio $(B - c)/(A - c)$, where $c$ is the Connect-2-Dots time.
- **Task switching:** accuracy, task-rule congruency effect (TRCE), switch cost, timeouts.
- **BCST-64:** categories, total / perseverative / non-perseverative errors, failure to maintain set, learning to learn.

### 6.2 How the grading works

`SessionInsights.js` turns the metrics into one level per area: **strong**, **typical** or **weak**. Each metric has two cut-offs. If an area uses several metrics, the worst level wins, and "strong" needs all metrics to be strong.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117'}}}%%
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

### 6.3 Cut-offs and their sources

#### Cut-offs used by the code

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
4. **CPT design:** There was no cut-offs, because no reference was found.

#### Reference bars on the Results page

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

#### fNIRS interpretation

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

## 7. Data exports

`SessionExporter` waits 1000 ms before `URL.revokeObjectURL()` so slow drives can finish reading the Blob. Min/max for normalisation are found in a loop, not with `Math.min(...arr)`, so recordings of 150,000+ samples do not overflow the call stack. If the recording is simulated, every file name gets a `_SIMULATED` suffix and the CSVs get a `simulated` column. Text cells that start with `=`, `+`, `-`, `@`, TAB or CR are prefixed with `'` so spreadsheets cannot run them as formulas.

1. **`cognirs_session_<id8>.json`:** the full raw session (schema version 2), including `tests[]` with `config` and `results`, and `fnirs` with `source`, `quality`, `samples`, `markers`, `duration`.
2. **`cognirs_behavioral_<id8>.csv`:** one row per trial across all tasks. Booleans are `1`/`0`, inapplicable fields and the RT of a non-response are empty cells (no `-1` sentinel).
3. **`cognirs_fnirs_<id8>.csv`:** time-sorted concentration samples only, so any CSV reader can parse it:
   ```csv
   relativeTime_ms,deviceTimestamp_ms,channel,hbo,hbr,simulated
   104.210,1732384120104.200,0,0.512340,0.298110,0
   ```
4. **`cognirs_events_<id8>.csv`:** fNIRS markers and session events, one per row:
   ```csv
   source,type,relativeTime_ms,label,payload_json
   fnirs_marker,TRIAL_START,105.000,,"{""testId"":""stroop"",""word"":""RED""}"
   fnirs_marker,MANUAL,5120.300,SIGNAL_LOST,"{""label"":""SIGNAL_LOST"",""silentMs"":2105}"
   session_event,TAB_HIDDEN,7340.000,,"{""wallTime"":""2026-12-01T10:15:00.000Z""}"
   ```

## 8. Testing

```bash
npm test     # Vitest + jsdom
pytest -v    # LSL bridge
```

| Suite (`tests/frontend/`) | Covers |
| :--- | :--- |
| `attention-tasks`, `working-memory-tasks`, `go-no-go`, `task-switching`, `bcst`, `trail-making`, `trail-making-metrics` | Behaviour and scoring of each task |
| `task-registry`, `metrics` | Metric builders, inverse normal CDF, log-linear $d'$ |
| `trial-invariants` | Every trial recorded, contiguous indices, null RTs, key repeat |
| `insights`, `cutoffs` | Grading levels, cut-off table and age bands, hemodynamic analysis, Results page text |
| `fnirs-adapters`, `fnirs-device` | Clock mapping, validation counters, cancel-safe connect, watchdog, provenance |
| `session-flow`, `privacy`, `results-page`, `setup-ui` | Abort handling, session schema, PII redaction and expiry, clear-data action, setup form |
| `exporter`, `exporter-csv-fnirs`, `data-utils` | CSV injection guard, empty RT, events file, simulated labelling, large recordings |
| `reference-bars`, `instruction-references` | Reference-bar classification, axis and sources |
| `core`, `static-checks` | EventBus, StateManager, Logger, CSP and font rules |

`tests/bridge/test_lsl_bridge.py` covers XML channel mapping, framing, broadcast, the origin allow-list and slow clients.