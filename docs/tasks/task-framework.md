# Task framework

All eight cognitive tasks share one skeleton, `BaseTask` (`src/tasks/BaseTask.js`). A task only has to describe **what is shown** and **how a response is scored**. Timing, events, countdown, key handling and cleanup are handled once, in the base class.

## 1. Class structure

| Part | File | Responsibility |
| :--- | :--- | :--- |
| `BaseTask` | `src/tasks/BaseTask.js` | three-phase flow, trial list, events, key handling |
| Task classes | `StroopTask.js`, `GoNoGoTask.js`, `ContinuousPerformanceTask.js`, `NBackTask.js`, `DigitSpanTask.js`, `TrailMakingTask.js`, `BergCardSortingTask.js`, `CuedTaskSwitchingTask.js` | stimuli and scoring of one paradigm |
| `taskRegistry.js` | `src/tasks/taskRegistry.js` | list of tasks, `createTask()`, setup tiles, metric builders |
| `SeededRandom` | `src/utils/Random.js` | reproducible stimulus order |
| `Timer` | `src/utils/Timer.js` | `performance.now()` stop-watch |
| `PoissonLayout` | `src/utils/PoissonLayout.js` | node positions for Trail Making |

## 2. Three-phase flow

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
stateDiagram-v2
  [*] --> Instructions: mount()
  Instructions --> Demo: "Preview"
  Demo --> Countdown: "Start"
  Instructions --> Countdown: "Start"
  Countdown --> Trials: 3 s countdown, setup()
  Trials --> Trials: renderTrial, processResponse, _endTrial
  Trials --> Done: last trial, _done()
  Done --> [*]: TEST_ENDED
```

| Phase | What the participant sees |
| :--- | :--- |
| 1. Instructions | card with title, bullets, key legend and a small source note ("Adapted from ...") |
| 2. Demo | looping animated preview in a stage box |
| 3. Task | 3-2-1 countdown, then trials with **no text on screen** |

## 3. What a task must implement

| Method | Purpose |
| :--- | :--- |
| `_renderInstructions()` | draw the instruction card |
| `_renderDemo()` | draw the preview loop |
| `setup()` | build the trial list and start the first trial |
| `renderTrial()` / `processResponse()` | show a stimulus and score the answer |

Base methods that every task reuses:

| Method | Purpose |
| :--- | :--- |
| `_attachKey(fn)` | register a keyboard handler; **ignores held keys** (`e.repeat`) |
| `_endTrial(result)` | add `reactionTime` and a continuous `trialIndex`, store the trial, emit `TEST_TRIAL_END` |
| `_done()` | emit `TEST_ENDED` with a **copy** of the results |
| `unmount()` | remove listeners and timers, clear the container |

## 4. Trial recording rules

| Rule | Detail |
| :--- | :--- |
| Non-response | `reactionTime` is `null` for timeouts, omissions and correct rejections; it is exported as an **empty cell**, never as the trial length |
| Every trial stored | each configured trial gets a continuous `trialIndex` starting at 0 |
| N-Back priming | the first `n` priming stimuli are counted, so the first scored trial has index `n` |
| Held keys | key auto-repeat can never count as a response |
| Result copy | `TEST_ENDED` carries copies, so listeners cannot change task data |
| Reproducible order | each task has a fixed default `seed` |

## 5. Seeded random generator

The generator is the Park-Miller (Lehmer) linear congruential generator:

$$
s_{k+1} = (16807 \cdot s_k) \bmod (2^{31} - 1), \qquad u_k = \frac{s_k - 1}{2^{31} - 2}
$$

`SeededRandom` also offers `nextInt`, `pick`, `shuffle` and `poisson` (Knuth's method).

| Task | Default seed |
| :--- | :--- |
| Stroop | 42 |
| Go / No-Go | 31 |
| CPT-AX | 53 |
| N-Back | 17 |
| Digit Span | 61 |
| Trail Making | 99 |
| BCST-64 | 43 |
| Cued Task Switching | 12 |

## 6. Timing accuracy

Timing uses `setTimeout` for stimulus changes and `performance.now()` inside the input handler. Jitter is at millisecond level and not aligned to display frames. Sub-frame accuracy needs a photodiode and a response box. PEBL reports about 5 ms keyboard precision (Mueller & Piper, 2014); COGNIRS itself has not been benchmarked.

## 7. How a battery is chosen

`SETUP_BATTERY` in `taskRegistry.js` lists the 13 tiles that appear on the Setup page. A tile points to a task class and a config.

| Tile `id` | Task | Config | Size | Duration | Skill |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `stroop` | Stroop Colour-Word | – | 48 trials | ~4 min | Interference |
| `go-no-go` | Go / No-Go | – | 72 trials | ~3 min | Inhibition |
| `cpt` | CPT-AX | – | 80 trials | ~2.5 min | Vigilance |
| `nback-1` | N-Back | `n: 1` | 30 trials | ~1 min | Updating |
| `nback-2` | N-Back | `n: 2` | 30 trials | ~1 min | Updating |
| `nback-3` | N-Back | `n: 3` | 30 trials | ~1 min | Updating |
| `digit-fwd` | Digit Span | `variant: forward` | 14 lists | ~3 min | Retention |
| `digit-bwd` | Digit Span | `variant: backward` | 14 lists | ~3 min | Manipulation |
| `tmt-a` | Trail Making | `variant: A` | 25 nodes | ~1 min | Speed |
| `tmt-b` | Trail Making | `variant: B` | 25 nodes | ~2 min | Flexibility |
| `bcst` | Berg Card Sorting | – | 64 cards | ~3 min | Set-shifting |
| `cued-switch` | Cued Task Switching | – | 40 trials | ~3 min | Switching |

Setup groups the tiles into three domains: *Attention & Inhibitory Control*, *Working Memory* and *Executive Function*.