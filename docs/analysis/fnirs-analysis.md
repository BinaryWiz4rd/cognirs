# fNIRS response analysis

This page explains how COGNIRS estimates a prefrontal response to each task. Code: `src/analysis/HemodynamicAnalysis.js`. The method is **exploratory and within-session**. It is not a clinical measure and the concentration unit of the device is not assumed.

## 1. Idea

For every channel, the mean `HbO` and `HbR` during a task is compared with a **reference level**. The difference is divided by the reference spread, which gives a unit-free effect size (similar to Cohen's d).

$$
d_{\mathrm{HbO}} = \frac{\overline{\mathrm{HbO}}_{\text{task}} - \overline{\mathrm{HbO}}_{\text{ref}}}{SD_{\text{ref}}}
$$

The same formula is used for `HbR`. Per task, the effects are averaged over all valid channels.

## 2. Processing steps

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart TD
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef d fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd

  A["session.fnirs samples + markers"]:::n --> B["extractTaskWindows<br/>TEST_START to TEST_END"]:::n
  B --> C{"window at least 3000 ms?"}:::d
  C -->|no| X["ignore window"]:::n
  C -->|yes| D{"rest before first task:<br/>at least 2000 ms and 10 samples?"}:::d
  D -->|yes| E["reference = rest period"]:::n
  D -->|no| F["reference = all task windows together"]:::n
  E --> G["per channel: effect size HbO and HbR"]:::n
  F --> G
  G --> H["classify pattern"]:::n
  H --> I["n-back load check and early-late trend"]:::n
  I --> J["Results page text"]:::n
```

## 3. Settings

| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `MIN_BASELINE_MS` | 2000 ms | shortest rest period that can be a reference |
| `MIN_SAMPLES_PER_WIN` | 10 | fewest samples for a channel in one window |
| `MIN_WINDOW_MS` | 3000 ms | shortest task window that is analysed |
| `RESPONSE_EFFECT_SIZE` | 0.5 | effect size that counts as a response (Cohen's "medium" effect; Cohen, 1988; also used by Barth et al., 2016) |

A channel is skipped when the reference SD is almost zero (below $10^{-9}$).

## 4. Pattern classification

Let $\theta = 0.5$ (`RESPONSE_EFFECT_SIZE`).

| Pattern | Rule |
| :--- | :--- |
| `activation` | $d_{\mathrm{HbO}} \ge \theta$ and $d_{\mathrm{HbR}} \le -\theta/2$ |
| `ambiguous` | $d_{\mathrm{HbO}} \ge \theta$ and $d_{\mathrm{HbR}} > -\theta/2$ |
| `deactivation` | $d_{\mathrm{HbO}} \le -\theta$ |
| `none` | everything else |

Typical activation means `HbO` goes **up** and `HbR` goes **down**.

## 5. Extra checks

| Check | How it is computed | Source of the expectation |
| :--- | :--- | :--- |
| N-Back load | needs 1-, 2- and 3-back; `increasing` is true when effect(1) < effect(2) < effect(3); `delta` = effect(3) - effect(1) | Fishburn et al. (2014): dlPFC activation grew with load |
| Session trend | with at least 4 tasks: mean effect of the first half vs. the last half; a drop of 0.5 or more is reported as possible fatigue | heuristic |

## 6. When no analysis is shown

| Reason | Message topic |
| :--- | :--- |
| simulated source | simulation mode, no real samples |
| `no-recording` | no recording attached |
| `cleared-on-reload` | raw samples were removed by a page reload |
| `no-samples` | no samples recorded |
| `no-task-windows` | task markers missing or too short |
| `insufficient-signal` | signal too sparse or flat |

## 7. Expected patterns in the literature

These are descriptive and are **not graded**.

| Task | Expected prefrontal pattern | Reference |
| :--- | :--- | :--- |
| N-Back | higher HbO with higher load in dlPFC; adults with ADHD show smaller HbO increases at 2-back in ventrolateral PFC; children with ADHD showed no difference in a face working-memory task | Fishburn et al. (2014); Ehlis et al. (2008); Schecklmann et al. (2010) |
| Stroop | lateral PFC activation in both groups; delayed response in boys with ADHD; stronger right dlPFC deoxy-Hb during interference (weak result: one of eight comparisons, no correction) | Moser et al. (2009); Yasumura et al. (2014) |
| Trail Making | activation in dlPFC, frontopolar cortex and Broca's area in both parts; medium-sized larger dlPFC response in B than in A | Hagen et al. (2014) |