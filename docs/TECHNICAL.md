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

The cut-offs are **fixed rules of thumb for these simplified tasks**. They are not clinical norms and are not adjusted for age or sex. The output describes performance and never gives a diagnosis. The `ResultsPage` states this to the user.

### 6.3 Cut-offs and their sources

This table lists every graded value, the literature value it can be compared with, and the paper it comes from. "Derived" means that the value was computed from numbers printed in the paper, not copied. Verdicts:

- **Supported:** the cut-off matches a published value of the same kind of task.
- **Partly:** plausible, but the source differs (other task version, derived value, one group only).
- **No source:** no value in the checked literature supports it. It is my engineering choice.

#### Stroop, N-Back and Trail Making

| Task | Metric | Strong | Weak | Literature value | Reference | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Stroop | Accuracy (all trials) | $\ge$ 95% | < 85% | Healthy 96.4%, ADHD 93.7% (derived: mean of the three condition error rates). Children: 96.4% healthy, 93.3% ADHD | King et al. (2007), Table 2; Yasumura et al. (2014), Table 2 | Strong: **Supported** (lies between the groups). Weak: **No source** |
| Stroop | RT interference (incongruent - neutral) | $\le$ 70 ms | > 190 ms | Healthy 69 ms (841 - 772), ADHD 119 ms (999 - 880) | King et al. (2007), Table 2 (same 4-colour manual paradigm) | Strong: **Supported**. Weak: **No source** (ADHD mean is 119 ms) |
| N-Back | $d'$ at n $\ge$ 2 (highest n done) | $\ge$ 2.0 | < 1.0 | Adults: no paper reports $d'$; derived from mean errors at 2-back: healthy $\approx$ 2.8, ADHD $\approx$ 2.5; accuracy 98.3% (2-back), 94.6% (3-back). Children 8-12 y (99 trials per level): healthy $d'$ 1.40 (2-back), 0.93 (3-back); ADHD 1.00 (2-back), 0.55 (3-back). Teens/children: 2-back corrected hit rate 55.7% healthy, 51.6% ADHD | Ehlis et al. (2008), Table 1; Fishburn et al. (2014); Nihms-1930739 (COG-ED study), Table 1; Breitling-Ziegler et al. (2020), Tables 2-3 | Strong: **Partly** (fits adults, but children's healthy means are 0.9-1.4, so almost no child can be in the category "strong"). Weak: **Partly** (equals the ADHD child mean at 2-back, 1.00; no adult source) |
| N-Back | $d'$ at 1-back | $\ge$ 3.0 | < 2.0 | Adults derived: healthy $\approx$ 3.4, ADHD $\approx$ 3.2; accuracy 98.7%. Children 8-12 y: healthy 2.74 (SD 0.92), ADHD 2.37 (SD 1.02) | Ehlis et al. (2008), Table 1; Fishburn et al. (2014); Nihms-1930739, Table 1 | Strong: **Supported for adults**, not for children (child mean is below 3.0). Weak: **No source** for adults; children's ADHD mean (2.37) lies above it |
| Trail Making | B/A time ratio | $\le$ 2.2 | > 3.5 | Digital, equal path length in A and B (PEBL), young adults: mean 1.28, SEM 0.02, N = 180, range 0.62-2.10 (SD $\approx$ 0.27, derived). Digital tap, 25 nodes: about 1.5 (reported as 147.65% and 156.64%). Paper-and-pencil: adults 2.13 healthy / 1.96 ADHD (derived); youth 2.58 healthy / 2.86 ADHD (derived) | Piper et al. (2015), Table 1; Zhao et al. (2026), Table 2; Kalka & Pawłowska (2013), Fig. 4; Oades & Christiansen (2008), Table 2 | Strong: **Not supported for a digital task** (fits paper versions only; no healthy digital value above 2.10). Weak: **No source** |
| Trail Making | Uncorrected errors, A + B | $\le$ 1 | > 3 | Errors per person: healthy 0.65, ADHD 1.05 (A + B, derived). Healthy elderly: 0 in A, 0.31 in B (derived) | Oades & Christiansen (2008), Table 2; Hagen et al. (2014), Results | Strong: **Partly** (equals the ADHD mean). Weak: **No source** |

How the derived values were computed:

- **N-Back $d'$** uses the app's own formula on the mean error counts of Ehlis et al. (2008): 12 targets, 33 non-targets (3 blocks of 15 letters, minus the 12 targets). Mean errors are not the same as mean $d'$, so these are estimates only.
- **Error equivalents of the cut-offs** at 30 trials (12 targets, 18 non-targets): $d' = 2.0$ is about 2 misses + 2 false alarms (87% correct). $d' = 1.0$ is about 4 misses + 4 false alarms (73% correct). $d' = 3.0$ allows at most 1 error.
- **TMT ratios** are $B/A$ of the group mean times: Kalka 53.62/25.16 and 78.62/40.15; Oades 107.4/41.6 and 150.1/52.4.

Notes on what the comparison shows:

1. **Stroop** has the best support, because the app copies the King et al. (2007) paradigm. Other Stroop papers use different tasks and give very different interference values (Moser et al., 2009: 259 ms healthy and 391 ms ADHD in a colour-word matching task; Assef et al., 2007: 537 ms and 785 ms in a spoken computerised task). These cannot be used as cut-offs for the 4-button version.
2. **N-Back** cut-offs are not tied to one paper. The same cut-offs are used for 2-back and 3-back, but accuracy drops from 98.3% to 94.6% and RT rises from 665 ms to 800 ms between these loads (Fishburn et al., 2014), and in children $d'$ falls from 1.40 to 0.93 (healthy) and from 1.00 to 0.55 (ADHD), so each load needs its own values. The size of $d'$ also depends on how it is calculated: a Chinese child sample (6-12 y) reports $d'$ of 5.94 (1-back), 3.17 (2-back) and 1.72 (3-back) in healthy children (jcsm_10060, Table 4), while the American sample above gets 2.74, 1.40 and 0.93 with a different task length. The app's log-linear correction caps $d'$ at 3.71, so published values can only be compared if the same formula is used (Haatveit et al., 2010 is the method reference cited there).
3. **Trail Making** B/A ratios depend on the version. Paper versions give 2.0-2.9, digital versions 1.3-1.6. The PEBL version (equal path length, like here) has a mean of 1.28 and a maximum of 2.10 in 180 healthy young adults. With the current cut-offs a healthy adult on the digital task is almost always "strong" on the ratio, so the grade is mostly decided by errors. A literature-based alternative would be "strong" up to about 1.3 (the PEBL mean) and "weak" above about 1.8 (mean + 2 SD). In adults with ADHD the ratio did not differ from controls (Kalka & Pawłowska, 2013), while the B-A difference did in youth (Oades & Christiansen, 2008).
4. In King et al. (2007) the ADHD vs. control difference in RT interference is significant, but Moser et al. (2009) and Yasumura et al. (2014) found no significant behavioural interference difference in children. A single person's grade should therefore not be read as a group label.

#### Go / No-Go, Digit Span, BCST and Task Switching

| Task | Metric | Strong | Weak | Literature value | Reference | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Go / No-Go | Rare No-Go commission rate | $\le$ 4% | > 20% | Adult values (healthy about 4%, ADHD 7.6 $\pm$ 5.7%) are quoted from Kolodny et al. (2020), **which is not in the supplied set**. Children are far higher: 29% healthy and 38% ADHD at 75% Go (8-14 y); 32-53% at 80% Go (community, 9-10 y, derived from mean errors / 32 No-Go trials) | Vaurio et al. (2009), Table 2; Bezdjian et al. (2009), Table 3 | Adults: **Not verified** (source missing). Children: **Not supported** |
| Go / No-Go | Omission rate | $\le$ 5% | > 15% | 5.7-8.3% of Go trials missed (derived: 7.3-10.7 errors of 128 Go trials) | Bezdjian et al. (2009), Table 3 | **Partly** (typical band fits, children only) |
| Digit Span forward | Mean span (MS) | $\ge$ 7.0 | < 5.1 | 6.52 $\pm$ 1.00; 5% of people at or below 5.08; young adults 7.41 | Woods et al. (2011), Exp. 2 and Exp. 1 | Weak: **Supported** (adults). Strong: **Partly** (about mean + 0.5 SD, a design choice) |
| Digit Span backward | Mean span (MS) | $\ge$ 5.4 | < 3.3 | 4.91 $\pm$ 1.06; 3.8% below 3.25; young adults 6.00 | Woods et al. (2011), Exp. 2 and Exp. 1 | Weak: **Supported**. Strong: **Partly** (about mean + 0.5 SD) |
| BCST-64 | Perseverative errors | $\le$ 13% | > 22% | 12.9% (SD 8.7) in the first 64 trials; young adults 12.9% (SEM 0.5, N = 174); a third BCST-64 sample of young adults (mean age 23): 12.5% healthy (7.99 of 64, SD 10.43) and 13.5% ADHD (8.64 of 64, SD 5.87), derived | Fox et al. (2013), Table 1; Piper et al. (2015), Table 1; Karakaya et al. (2026), Section 3.3 | **Supported** (strong = mean, weak = mean + 1 SD = 21.6%) |
| BCST-64 | Total errors | $\le$ 31% | > 46% | 30.8% (SD 14.8) in the first 64 trials. Children with ADHD (7-12 y, WCST, 37,215 trials): 60.3% correct, so about 39.7% errors (derived) | Fox et al. (2013), Table 1; Frontiers in Psychiatry 2026 WCST study (fpsyt-17-1874399), Section 3.2 | **Supported** (strong = mean, weak = mean + 1 SD = 45.6%) |
| Task switching | Accuracy | $\ge$ 92% | < 80% | 3.6% errors on congruent and 9.6-11.8% on incongruent trials (mostly congruent list), so about 94.6% correct with 75% congruent trials (derived) | Bugg & Braver (2016), Table 2 | Strong: **Partly** (lenient). Weak: **No source** |
| Task switching | TRCE | $\le$ 65 ms | > 150 ms | 64 ms in the mostly congruent list (33 ms over both lists) | Bugg & Braver (2016), Exp. 1 | Strong: **Supported**. Weak: **No source** |
| Task switching | Switch cost | $\le$ 45 ms | > 120 ms | 43 ms (904 - 861 ms) | Bugg & Braver (2016), Exp. 1 | Strong: **Supported**. Weak: **No source** |
| CPT-AX | all metrics | - | - | reported, not graded. Timing matches Park & Waldman (2014): 200 ms letters, 1500 ms ISI, 4 blocks. Children (mean age 7.9 y): RT coefficient of variation rises with ADHD severity, 0.26, 0.29, 0.30 (low, medium, high). "Respond to everything except X" CPT in children 6-12 y: omissions 11.6 healthy vs 30.6 and 50.1 in ADHD without / with insomnia symptoms; correct RT 392 vs 450 and 519 ms. AX-CPT in children 7-14 y: ADHD accuracy lower than controls (Cohen's d about -0.9) | Park & Waldman (2014); Levy et al. (2018), Table 2; jcsm_10060, Table 4; Control profiles of children with ADHD (10.1177/10870547261430076), Abstract | - |

Notes:

1. **Go / No-Go** cut-offs are adult values. In the supplied child samples commission errors are 30-50% in a rare No-Go design, so a child would nearly always be in the below cutoff meaning the weak category. Zhang et al. (2024) show in adults that RT rises and No-Go errors fall as the No-Go share grows, which supports grading the rare and the frequent condition separately. Zamorano et al. (2014) show that the interval between stimuli changes commission errors and the EEG response. Here I use long intervals (1.8-4 s), so fast-paced EEG norms do not transfer directly.
2. **Digit Span** norms are from adults (community sample, Exp. 2; young adults, Exp. 1). In Turkish children aged 7-12 (WISC-R scoring) healthy forward span is 5.78 (SD 1.79) and backward 4.39 (SD 1.79), with ADHD-combined 5.49 and 3.54; a computerised forward span in children 6-12 y gives 7.29 (SD 1.77) in healthy children (Bahçivan Saydam et al., 2015, Table 3; jcsm_10060, Table 4). So the adult "strong" cut-offs (7.0 and 5.4) are rarely reached by children. Wells et al. (2018) report children with and without ADHD, but with the traditional "trials correct" score (forward 9.06, backward 6.85), which cannot be compared with mean span. They also find that backward span relates more to fluid IQ (r = 0.49) than to working memory, so it should be read as a general reasoning-related span.
3. **BCST** reference values mix all ages (6-74 y) and agree across three independent samples (Fox, Piper, Karakaya: 12.5-13.5% perseverative errors in young adults). They are population means, so by design about half of the healthy people fall outside "strong".
4. **Task switching** values come from undergraduate students, so older adults and children will often fall into the weak category (below cutoff) on the RT measures.
5. **CPT design:** the app uses 20% A-X targets. The classic AX-CPT used in the child and adult studies has 70% AX trials plus AY, BX and BY trials (Frontiers in Pharmacology 2024, fphar-15-1412178), and its main indices (d'-context, A-cue bias) need those trial types. Their norms therefore do not transfer to my app's CPT.
6. **Timing:** PEBL, the software that the BCST and several other tasks are based on, reports 1 ms event scheduling and about 5 ms keyboard precision (Mueller & Piper, 2014). The browser timing used here has not been benchmarked against this.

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
| `insights` | Grading levels, hemodynamic analysis, Results page text |
| `fnirs-adapters`, `fnirs-device` | Clock mapping, validation counters, cancel-safe connect, watchdog, provenance |
| `session-flow`, `privacy`, `results-page`, `setup-ui` | Abort handling, session schema, PII redaction and expiry, clear-data action, setup form |
| `exporter`, `exporter-csv-fnirs`, `data-utils` | CSV injection guard, empty RT, events file, simulated labelling, large recordings |
| `core`, `static-checks` | EventBus, StateManager, Logger, CSP and font rules |

`tests/bridge/test_lsl_bridge.py` covers XML channel mapping, framing, broadcast, the origin allow-list and slow clients.