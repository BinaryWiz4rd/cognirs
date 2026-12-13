# Architecture overview

This page shows the big picture: which parts exist, what each one is responsible for, and how they communicate. Details of each part are in the pages linked at the end.

## 1. Design goals

| Goal | How the design supports it |
| :--- | :--- |
| Time-locked data | Behaviour and fNIRS share **one clock**, `performance.now()` |
| Separation of concerns | Hardware, tasks, analysis and UI never call each other directly |
| Works offline | No server, no CDN, fonts are bundled, a built-in simulator replaces the cap |
| Reproducible stimuli | Each task uses a seeded random generator |
| Testable | Every layer can be tested without a browser device or real hardware |

## 2. System context

COGNIRS runs fully in the browser. Only the Cortivision cap needs a small Python program, because browsers cannot read Lab Streaming Layer (LSL) sockets.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef source fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd
  classDef core fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef export fill:#0d1117,stroke:#4a7fd4,stroke-width:2px,color:#93c5fd

  P(["Participant"]):::source -->|keyboard / mouse| App
  subgraph Browser["Browser (Chromium)"]
    App["COGNIRS web app"]:::core
  end
  C20["Cortivision C20 cap"]:::source -->|BT / Wi-Fi| CV2["CortiView 2"]:::source
  CV2 -->|LSL| Bridge["lsl_bridge.py"]:::source
  Bridge -->|WebSocket :5732| App
  USB["USB serial device"]:::source -->|WebSerial| App
  Sim["50 Hz simulator"]:::source -->|built in| App
  App -->|download| Files["JSON and CSV files"]:::export
```

## 3. Layers and responsibilities

The code is split into layers. A layer may use the layers **below** it, and talks sideways only through the `EventBus`.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart TB
  classDef ui fill:#161b22,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef app fill:#0d1117,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd
  classDef base fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3

  UI["UI layer<br/>src/ui, src/router.js"]:::ui
  SES["Session layer<br/>src/session"]:::app
  TASK["Task layer<br/>src/tasks"]:::app
  FN["fNIRS layer<br/>src/fnirs"]:::app
  AN["Analysis layer<br/>src/analysis"]:::app
  CORE["Core layer<br/>src/core (EventBus, StateManager)"]:::base
  UT["Utilities<br/>src/utils"]:::base

  UI --> SES
  UI --> AN
  SES --> TASK
  SES --> FN
  TASK --> CORE
  FN --> CORE
  SES --> CORE
  UI --> CORE
  AN --> UT
  TASK --> UT
```

| Layer | Folder | Responsibility | Does **not** do |
| :--- | :--- | :--- | :--- |
| UI | `src/ui`, `src/router.js`, `src/styles` | pages, forms, charts, toasts | measure time or grade results |
| Session | `src/session` | order of tasks, session record, export files | draw stimuli |
| Task | `src/tasks` | stimuli, timing, trial records | know about hardware |
| fNIRS | `src/fnirs` | connect, time-map, validate, record samples | know about tasks (only receives markers) |
| Analysis | `src/analysis` | metrics, grading, reference bars, haemodynamics | change recorded data |
| Core | `src/core` | events, shared state, logger, navigation guard | contain business rules |
| Utilities | `src/utils` | maths helpers, seeded random, timer, layout | hold state |

## 4. Communication: the EventBus

Parts do not import each other for runtime messages. They publish and subscribe to named events. This keeps hardware and tasks independent. The full event list is in [core-and-state.md](core-and-state.md).

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
sequenceDiagram
  participant T as Task (BaseTask)
  participant B as EventBus
  participant R as FNIRSRecorder
  participant S as SessionManager

  T->>B: TEST_TRIAL_START
  B->>R: marker TRIAL_START
  R->>R: stamp relativeTime on fNIRS timeline
  T->>B: TEST_TRIAL_END
  B->>R: marker TRIAL_END
  T->>B: TEST_ENDED (results copy)
  B->>S: store results, start next task
```

## 5. One clock for everything

All timestamps are on `performance.now()`. The device's own clock is converted with the `ClockMapper` (see [fnirs-pipeline.md](../hardware/fnirs-pipeline.md)). This is why a `TRIAL_START` marker and the fNIRS sample recorded at that moment have comparable `relativeTime` values.

| Clock | Used for | Unit |
| :--- | :--- | :--- |
| `performance.now()` | trial timing, markers, sample arrival | ms, monotonic |
| device timestamp | the sample's own time from the cap | ms |
| `Date.now()` / ISO string | wall-clock labels (`startTime`, `wallTime`) | human readable |

## 6. Application start-up

`src/main.js` waits for `DOMContentLoaded` and mounts four things: the header, the status bar, the toast area and the router. The router shows the home page first.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  A["index.html"]:::n --> B["main.js"]:::n
  B --> C["Header + StatusBar"]:::n
  B --> D["Toasts"]:::n
  B --> E["Router"]:::n
  E -->|default| F["Home page"]:::n
  F -->|NAVIGATE setup| G["Setup page"]:::n
  G -->|Begin session| H["Test runner"]:::n
  H -->|SESSION_ENDED| I["Results page"]:::n
```

## 7. Repository layout

```text
cognirs/
├── README.md                 project page
├── docs/                     this documentation
├── index.html                page shell and Content-Security-Policy
├── vite.config.js            dev server (port 3000) and build
├── public/ and assets/       favicon and banner
├── scripts/lsl_bridge.py     LSL to WebSocket bridge
├── src/
│   ├── core/                 EventBus, Logger, StateManager, navigation
│   ├── fnirs/                adapters, parser, ClockMapper, device, recorder
│   ├── session/              SessionManager, SessionExporter
│   ├── tasks/                BaseTask, 8 tasks, taskRegistry
│   ├── analysis/             SessionInsights, Cutoffs, NormativeReferences,
│   │                         HemodynamicAnalysis, TrailMakingMetrics
│   ├── ui/                   pages and components
│   ├── utils/                DataUtils, Random, Timer, PoissonLayout
│   └── styles/               global, components, per-task and layout CSS
├── tests/frontend/           Vitest + jsdom
├── tests/bridge/             Pytest for the bridge
└── .github/workflows/        CI and GitHub Pages deploy
```

## 8. Where to read next

| Topic | Page |
| :--- | :--- |
| events, state, navigation | [core-and-state.md](core-and-state.md) |
| session flow and privacy | [session-lifecycle.md](session-lifecycle.md) |
| hardware data path | [../hardware/fnirs-pipeline.md](../hardware/fnirs-pipeline.md) |
| task internals | [../tasks/task-framework.md](../tasks/task-framework.md) |