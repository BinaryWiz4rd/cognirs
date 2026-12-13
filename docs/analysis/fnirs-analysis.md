# fNIRS response analysis

This page explains how COGNIRS estimates a prefrontal response to each task. Code: `src/analysis/HemodynamicAnalysis.js`. The method is **exploratory and within-session**. It is not a clinical measure and the concentration unit of the device is not assumed. Full bibliographic details are in [../references.md](../references.md).

## 1. Idea

For every channel, the mean `HbO` and `HbR` during a task is compared with a **reference level**. The difference is divided by the reference spread, which gives a unit-free effect size analogous to Cohen's $d$ ([Cohen, 1988](../references.md)) and rest-period *z*-score normalization ([Yasumura et al., 2014](../references.md)):

$$d_{\mathrm{HbO}} = \frac{\overline{\mathrm{HbO}}_{\text{task}} - \overline{\mathrm{HbO}}_{\text{ref}}}{SD_{\text{ref}}}$$

The same formula is used for `HbR`:

$$d_{\mathrm{HbR}} = \frac{\overline{\mathrm{HbR}}_{\text{task}} - \overline{\mathrm{HbR}}_{\text{ref}}}{SD_{\text{ref}}}$$

Per task, the effects are averaged over all valid channels.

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

| Constant | Value | Meaning | Reference |
| :--- | :--- | :--- | :--- |
| `MIN_BASELINE_MS` | 2000 ms | shortest rest period that can be a reference | 2 s pre-task baseline ([Barth et al., 2016](../references.md); [Hong et al., 2026](../references.md)) |
| `MIN_SAMPLES_PER_WIN` | 10 | fewest samples for a channel in one window | implementation guard |
| `MIN_WINDOW_MS` | 3000 ms | shortest task window that is analysed | implementation guard |
| `RESPONSE_EFFECT_SIZE` | 0.5 | effect size that counts as a response | Cohen's medium effect ([Cohen, 1988](../references.md); [Barth et al., 2016](../references.md)) |

A channel is skipped when the reference SD is almost zero (below $10^{-9}$).

## 4. Pattern classification

Let $\theta = 0.5$ (`RESPONSE_EFFECT_SIZE`; [Cohen, 1988](../references.md); [Barth et al., 2016](../references.md)).

| Pattern | Rule | Basis |
| :--- | :--- | :--- |
| `activation` | $d_{\mathrm{HbO}} \ge \theta$ and $d_{\mathrm{HbR}} \le -\theta/2$ | Typical neurovascular coupling: `HbO` up, `HbR` down ([Cope & Delpy, 1988](../references.md)) |
| `ambiguous` | $d_{\mathrm{HbO}} \ge \theta$ and $d_{\mathrm{HbR}} > -\theta/2$ | `HbR` has lower SNR and less consistent task decreases than `HbO` ([Hoshi, 2007](../references.md); [Plichta et al., 2006](../references.md)) |
| `deactivation` | $d_{\mathrm{HbO}} \le -\theta$ | Inverted `HbO` response below $-\theta$ ([Cohen, 1988](../references.md); [Barth et al., 2016](../references.md)) |
| `none` | everything else | Below response threshold $\theta$ |

## 5. Extra checks

| Check | Formula / rule | Source of the expectation |
| :--- | :--- | :--- |
| N-Back load | needs 1-, 2- and 3-back; `increasing` is true when $d_{\mathrm{HbO}}(1) < d_{\mathrm{HbO}}(2) < d_{\mathrm{HbO}}(3)$; $\Delta = d_{\mathrm{HbO}}(3) - d_{\mathrm{HbO}}(1)$ | [Fishburn et al. (2014)](../references.md): bilateral dlPFC activation grew linearly with load |
| Session trend | with at least 4 tasks: mean $d_{\mathrm{HbO}}$ of the first half vs. the last half; a drop of $\ge 0.5$ is reported as possible fatigue | heuristic |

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
| N-Back | higher HbO with higher load in dlPFC; adults with ADHD show smaller HbO increases at 2-back in ventrolateral PFC; children with ADHD showed no difference in a face working-memory task | [Fishburn et al. (2014)](../references.md); [Ehlis et al. (2008)](../references.md); [Schecklmann et al. (2010)](../references.md) |
| Stroop | lateral PFC activation in both groups; delayed response in boys with ADHD; stronger right dlPFC deoxy-Hb during interference (weak result: one of eight comparisons, no correction) | [Moser et al. (2009)](../references.md); [Yasumura et al. (2014)](../references.md) |
| Trail Making | activation in dlPFC, frontopolar cortex and Broca's area in both parts; younger-adult studies reviewed by Hagen et al. report broader/higher PFC HbO in B than A, whereas Hagen et al.'s older-adult sample (50–75 y) showed no corrected B vs. A difference (uncorrected medium-sized higher left dlPFC/Broca response in A) | [Hagen et al. (2014)](../references.md) |

## 8. Methodological conventions

| Convention | Basis in literature |
| :--- | :--- |
| `HbO` rise + `HbR` drop (`activation`) | Standard neurovascular coupling under the modified Beer–Lambert law ([Cope & Delpy, 1988](../references.md)) |
| Separating `ambiguous` (`HbO` up without `HbR` drop) | `HbR` shows lower SNR and less consistent task decreases than `HbO` ([Hoshi, 2007](../references.md); [Plichta et al., 2006](../references.md)) |
| Baseline SD normalization ($d_{\mathrm{HbO}}$, $d_{\mathrm{HbR}}$) | Analogous to rest-period *z*-score standardization ([Yasumura et al., 2014](../references.md)) |
| 2000 ms minimum baseline (`MIN_BASELINE_MS`) | Matches 2 s pre-task baseline windows used in fNIRS tasks ([Barth et al., 2016](../references.md); [Hong et al., 2026](../references.md)) |
| `RESPONSE_EFFECT_SIZE = 0.5` | Cohen's medium effect size ([Cohen, 1988](../references.md)) and channel-marking threshold ([Barth et al., 2016](../references.md)) |
