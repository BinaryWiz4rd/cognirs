# COGNIRS documentation

This folder explains how COGNIRS is built, how data moves through it and how results are graded. Each page has **one job**, so you can read only what you need. The main project page is the [README](../README.md).

## How the documentation is organised

The pages follow the same layers as the code: hardware, application core, tasks, analysis and data output. A page only describes its own layer and links to the neighbours.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart TB
  classDef layer fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd
  classDef doc fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3

  A["1. Architecture<br/>how the parts fit together"]:::layer
  H["2. Hardware<br/>how fNIRS data arrives"]:::layer
  T["3. Tasks<br/>how tests run"]:::layer
  N["4. Analysis<br/>how results are graded"]:::layer
  D["5. Data<br/>what is exported"]:::layer
  V["6. Development<br/>how to build and test"]:::layer
  R["7. References<br/>papers behind the numbers"]:::layer

  A --> H
  A --> T
  H --> N
  T --> N
  N --> D
  A --> V
  N --> R
  T --> R
```

## Reading guide

| Page | Layer | Read it when you want to know |
| :--- | :--- | :--- |
| [architecture/overview.md](architecture/overview.md) | Architecture | what the main parts are and how they talk |
| [architecture/core-and-state.md](architecture/core-and-state.md) | Architecture | events, shared state and page navigation |
| [architecture/session-lifecycle.md](architecture/session-lifecycle.md) | Architecture | what happens from "Begin session" to "Results", and how privacy is handled |
| [hardware/lsl-bridge.md](hardware/lsl-bridge.md) | Hardware | how to connect the Cortivision cap through Python |
| [hardware/fnirs-pipeline.md](hardware/fnirs-pipeline.md) | Hardware | how samples are timed, checked and recorded |
| [tasks/task-framework.md](tasks/task-framework.md) | Tasks | how every task is built and how trials are stored |
| [tasks/task-catalog.md](tasks/task-catalog.md) | Tasks | the exact parameters of all eight tasks |
| [analysis/metrics.md](analysis/metrics.md) | Analysis | which numbers are calculated for each task |
| [analysis/grading-and-cutoffs.md](analysis/grading-and-cutoffs.md) | Analysis | how "strong / typical / weak" is decided, with every cut-off |
| [analysis/fnirs-analysis.md](analysis/fnirs-analysis.md) | Analysis | how the brain-signal response is estimated |
| [data/exports.md](data/exports.md) | Data | the content and format of every exported file |
| [development/setup-and-testing.md](development/setup-and-testing.md) | Development | how to run, test, build and deploy |
| [references.md](references.md) | References | which paper supports which value |

## Conventions used in these pages

| Term | Meaning |
| :--- | :--- |
| `HbO` / `HbR` | oxygenated / deoxygenated haemoglobin concentration change (µmol/L) |
| RT | reaction time in milliseconds |
| Trial | one stimulus and the response to it |
| Marker | a labelled point on the fNIRS timeline, such as `TRIAL_START` |
| Session | one run of the chosen task battery with one participant |
| Cut-off | a fixed number that separates grading levels |

Source references are written as *Author (year)* and listed in [references.md](references.md).