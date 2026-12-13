# Development: setup, testing and deployment

## 1. Requirements

| Tool | Version | Used for |
| :--- | :--- | :--- |
| Node.js | 22 or newer | dev server, tests, build |
| Chromium browser | Chrome, Edge or Brave | WebSerial support |
| Python | 3.10 to 3.12 | LSL bridge and bridge tests |

## 2. npm scripts

| Command | What it does |
| :--- | :--- |
| `npm install` | install dependencies |
| `npm run dev` | Vite dev server on port 3000, opens the browser |
| `npm run build` | production bundle in `dist/` (relative `base: './'`) |
| `npm run preview` | serve the built bundle locally (Vite default port 4173) |
| `npm test` | Vitest (`vitest run`) with jsdom |

| Package | Role |
| :--- | :--- |
| `vite` | dev server and bundler |
| `vitest`, `jsdom` | test runner and DOM |
| `@fontsource/dm-sans`, `dm-mono`, `press-start-2p` | bundled fonts (no CDN) |

## 3. Test suites

Run `npm test` for the front end and `pytest -v` for the bridge. For `pytest`, install `websockets` and `pytest` first.

| Suite (`tests/frontend/`) | Covers |
| :--- | :--- |
| `attention-tasks`, `working-memory-tasks`, `go-no-go`, `task-switching`, `bcst`, `trail-making`, `trail-making-metrics` | behaviour and scoring of each task |
| `task-registry`, `metrics` | metric builders, inverse normal CDF, log-linear $d'$ |
| `trial-invariants` | every trial recorded, contiguous indices, null RTs, key repeat |
| `insights`, `cutoffs` | grading levels, cut-off table and age bands, haemodynamic analysis, Results page text |
| `fnirs-adapters`, `fnirs-device` | clock mapping, validation counters, cancel-safe connect, watchdog, provenance |
| `session-flow`, `privacy`, `results-page`, `setup-ui` | abort handling, session schema, participant redaction and expiry, clear-data action, setup form |
| `exporter`, `exporter-csv-fnirs`, `data-utils` | CSV injection guard, empty RT, events file, simulated labelling, large recordings |
| `reference-bars`, `instruction-references` | reference-bar classification, axis and sources |
| `core`, `static-checks` | EventBus, StateManager, Logger, CSP and font rules |

`tests/bridge/test_lsl_bridge.py` covers XML channel mapping, framing, broadcast, the origin allow-list and slow clients.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef f fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd

  T1["tests/frontend<br/>26 files"]:::f --> V["Vitest + jsdom"]:::n
  T2["tests/bridge<br/>pytest"]:::f --> P["Pytest"]:::n
  V --> SRC["src/"]:::n
  P --> BR["scripts/lsl_bridge.py"]:::n
```

## 4. Continuous integration

Workflow `.github/workflows/ci.yml` runs on every push and pull request to `main` or `master`.

| Job | Steps |
| :--- | :--- |
| Frontend (Vitest and Vite build) | checkout, Node 22 with npm cache, `npm ci`, `npm test`, `npm run build` |
| LSL Bridge (Pytest) | checkout, Python 3.12, `pip install websockets pytest`, `pytest -v` |

## 5. Deployment

Workflow `.github/workflows/deploy.yml` publishes the static build to **GitHub Pages** on each push to `main` (or by hand with `workflow_dispatch`).

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  A["push to main"]:::n --> B["npm ci"]:::n --> C["npm run build"]:::n --> D["upload dist/ as Pages artifact"]:::n --> E["deploy-pages"]:::n
```

| Setting | Value |
| :--- | :--- |
| Permissions | `contents: read`, `pages: write`, `id-token: write` |
| Concurrency group | `pages`, running deployments are cancelled by newer ones |
| Hosted page | the Cortivision bridge still runs on the local computer |

## 6. Browser notes

| Feature | Needs |
| :--- | :--- |
| WebSerial mode | Chromium browser; on Linux add your user to `dialout` (Debian/Ubuntu) or `uucp` (Arch/Fedora) if `/dev/ttyUSB0` or `/dev/ttyACM0` gives a permission error |
| Cortivision mode | running `scripts/lsl_bridge.py` ([lsl-bridge.md](../hardware/lsl-bridge.md)) |
| Simulator mode | nothing |