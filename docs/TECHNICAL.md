# COGNIRS - technical documentation

This document covers how COGNIRS works under the hood: the LSL streaming bridge, browser acquisition adapters, clock synchronization, cognitive task parameters, and data export schemas. For basic installation and running a session, check the main [README.md](../README.md).

## Contents

- [1. Architecture & repository layout](#1-architecture--repository-layout)
- [2. LSL-to-WebSocket bridge (`scripts/lsl_bridge.py`)](#2-lsl-to-websocket-bridge-scriptslsl_bridgepy)
- [3. Browser fNIRS layer (`src/fnirs/`)](#3-browser-fnirs-layer-srcfnirs)
- [4. Core architecture, session lifecycle & privacy](#4-core-architecture-session-lifecycle--privacy)
- [5. Cognitive tasks (`src/tasks/`)](#5-cognitive-tasks-srctasks)
- [6. Metrics & data exports](#6-metrics--data-exports)
- [7. Verification & diagnostics](#7-verification--diagnostics)

## 1. Architecture & repository layout

COGNIRS separates hardware acquisition from cognitive task execution. Everything communicates through a central `EventBus` and aligns timestamps on a single monotonic `performance.now()` timeline:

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

  SessMgr["SessionManager"]:::core --> Tasks["BaseTask (7 tasks)"]:::core
  Tasks -->|EventBus markers| Recorder
  SessMgr --> Exporter["SessionExporter"]:::export
  Recorder --> Exporter
```

```text
cognirs-dashboard/
├── .github/
│   └── workflows/
│       └── ci.yml                 # GitHub Actions CI (Vitest, Vite build, Pytest)
├── docs/
│   └── TECHNICAL.md               # This file
├── scripts/
│   ├── lsl_bridge.py              # LSL-to-WebSocket bridge for CortiView 2
│   └── requirements.txt           # Python dependencies (pylsl, websockets)
├── src/
│   ├── core/
│   │   ├── EventBus.js            # Pub/sub event bus
│   │   ├── Logger.js              # Scoped console logger
│   │   └── StateManager.js        # Reactive application state store
│   ├── fnirs/
│   │   ├── CortivisionAdapter.js  # WebSocket client + clock offset smoother
│   │   ├── FNIRSAdapter.js        # WebSerial reader + 50 Hz simulator
│   │   ├── FNIRSDevice.js         # Transport controller + reconnect handling
│   │   ├── FNIRSParser.js         # 16-byte binary serial packet decoder
│   │   └── FNIRSRecorder.js       # Monotonic timeline + event marker recorder
│   ├── session/
│   │   ├── SessionManager.js      # Participant session, PII redaction & test queue runner
│   │   └── SessionExporter.js     # JSON, behavioral CSV, events CSV & fNIRS CSV builder
│   ├── tasks/
│   │   ├── BaseTask.js            # 3-phase lifecycle (instructions, demo, test)
│   │   ├── ContinuousPerformanceTask.js
│   │   ├── DigitSpanTask.js
│   │   ├── GoNoGoTask.js
│   │   ├── NBackTask.js
│   │   ├── ReactionTimeTask.js
│   │   ├── StroopTask.js
│   │   ├── TrailMakingTask.js
│   │   └── taskRegistry.js        # Task metadata, factories, and metric builders
│   ├── ui/
│   │   ├── components/            # Header, StatusBar, Toast
│   │   └── pages/                 # HomePage, SetupPage, ResultsPage
│   ├── utils/
│   │   ├── DataUtils.js           # mean, std, median, movingAverage, normalize
│   │   ├── Random.js              # Seeded Park-Miller LCG
│   │   └── Timer.js               # performance.now() wrapper
│   ├── main.js                    # Application bootstrap
│   └── router.js                  # View router + active-session abort guard
├── tests/
│   ├── frontend/
│   │   ├── privacy.test.js        # Session PII redaction, 1-hour TTL & RAM-only setup draft tests
│   │   ├── static-checks.test.js  # Offline font bundling & strict CSP static checks
│   │   └── tasks.test.js          # Vitest + jsdom behavioral task unit tests
│   └── bridge/
│       └── test_lsl_bridge.py     # Pytest suite for LSL XML mapping & WS framing
├── index.html                     # Strict offline CSP + self-hosted @fontsource imports
├── package.json
└── vite.config.js
```

## 2. LSL-to-WebSocket bridge (`scripts/lsl_bridge.py`)

Browsers cannot open Lab Streaming Layer (LSL) sockets directly since `liblsl` is a native C/C++ library. To work around this, `scripts/lsl_bridge.py` resolves the LSL concentration stream coming out of **CortiView 2** (for the Cortivision PHOTON Cap C20) and forwards normalized JSON channel frames over a local WebSocket (`ws://127.0.0.1:5732` by default).

### Python environment

I suggest using **Python 3.10–3.12** so you get prebuilt `pylsl` wheels without having to compile C++ dependencies manually.

1. Create and activate a virtual environment:
   - **Windows (PowerShell):**
     ```powershell
     py -3.12 -m venv .venv
     .\.venv\Scripts\Activate.ps1
     ```
   - **Linux / macOS (Bash):**
     ```bash
     python3 -m venv .venv
     source .venv/bin/activate
     ```
2. Install dependencies and start the bridge:
   ```bash
   python -m pip install --upgrade pip
   python -m pip install -r scripts/requirements.txt
   python scripts/lsl_bridge.py
   ```

### CLI flags

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--host` | `127.0.0.1` | WebSocket bind address |
| `--port` | `5732` | WebSocket port |
| `--stream-name` | `None` | Exact LSL stream name. If left blank, searches by `--stream-type` first, then falls back to names matching `corti`, `fnirs`, `nirs`, or `photon` |
| `--stream-type` | `NIRS` | LSL stream type passed to `resolve_byprop` |
| `--simulate` | `False` | Streams synthetic 50 Hz 8-channel `HbO`/`HbR` frames over WebSocket without `pylsl` or hardware |

### How channel mapping & streaming work

- **Channel discovery:** `parse_channel_layout()` reads the LSL XML descriptor (`info.desc().child("channels")`) and checks for `hbr`/`deoxy` tokens before `hbo`/`oxy` tokens in each channel's `label` and `type` fields, grouping them into logical channels `0..N-1`. If the stream lacks XML metadata, it falls back to interleaved pairs `[HbO_0, HbR_0, HbO_1, HbR_1, ...]`.
- **Polling & clock anchoring:** The bridge polls `inlet.pull_chunk(timeout=0.0)` every 10 ms (100 Hz). LSL timestamps (`pylsl.local_clock()`) are anchored once at startup to Unix epoch milliseconds via `clock_offset_s = time.time() - local_clock()`. Doing this once avoids sudden OS wall-clock NTP jumps mid-recording.
- **Validation & dropouts:** Non-finite values (`NaN`, `Inf`) get dropped in `build_sample_frames()` before broadcasting. If no LSL stream is found, the bridge retries every 2.0 s; if an active stream drops, it closes the inlet and retries after 1.0 s while keeping browser WebSocket clients connected.

## 3. Browser fNIRS layer (`src/fnirs/`)

All three acquisition transports feed into `FNIRSDevice` (`src/fnirs/FNIRSDevice.js`), which handles connection state and passes normalized samples into `FNIRSRecorder` (`src/fnirs/FNIRSRecorder.js`).

| Mode | Adapter | Transport | Sample Rate | Channels |
| :--- | :--- | :--- | :--- | :--- |
| `cortivision` | `CortivisionAdapter.js` | WebSocket (`ws://127.0.0.1:5732`) | Device / LSL rate | Dynamic (C20 montage) |
| `simulator` | `FNIRSAdapter.js` | In-browser `setInterval` (20 ms) | 50 Hz | 8 (`0–7`) |
| `serial` | `FNIRSAdapter.js` + `FNIRSParser.js` | WebSerial (`115200 baud`) | Device rate | 8 (`0–7`) |

### Clock synchronization (`CortivisionAdapter.js`)

To line up behavioral button presses with fNIRS samples on one clock without WebSocket batching jitter:

1. As soon as a WebSocket message lands, `batchReceivedAt = performance.now()` is recorded.
2. `CortivisionAdapter` calculates `candidateOffset = batchReceivedAt - maxDeviceTs` and smooths `_streamOffsetMs` using an exponential moving average ($\alpha = 0.1$). If the offset jumps by more than $1000\text{ ms}$, it resets immediately.
3. Each sample's arrival time is computed as `rawTs + _streamOffsetMs` and clamped via `Math.max(estimatedPerf, _lastReceivedAt)` so timestamps never move backward across batched chunks.
4. Any frame with missing/non-finite `hbo`/`hbr` values or non-integer `channel` indices is discarded.
5. `connect()` enforces a 5000 ms timeout (`DEFAULT_CONNECT_TIMEOUT_MS`) and ignores callbacks from stale sockets if you disconnect and reconnect quickly.

### Binary WebSerial packet format (`FNIRSParser.js`)

Used in `serial` mode when reading raw bytes from `navigator.serial`. Packets are fixed **16-byte** little-endian frames:

| Byte Offset | Size | Field | Encoding & Notes |
| :--- | :--- | :--- | :--- |
| `0` | 1 B | Sync byte | Must equal `0xAA` |
| `1` | 1 B | Packet length | Must equal `16` (`0x10`) |
| `2..5` | 4 B | `timestamp` | `uint32` little-endian, device ms |
| `6..9` | 4 B | `hbo` | `float32` little-endian, $\mu\text{mol/L}$ |
| `10..13` | 4 B | `hbr` | `float32` little-endian, $\mu\text{mol/L}$ |
| `14` | 1 B | `channel` | `uint8` channel index (`0–7`) |
| `15` | 1 B | Checksum | $\left(\sum_{i=0}^{14} \text{byte}[i]\right) \bmod 256$ |

If a packet fails the length or checksum check, `FNIRSParser` drops 1 byte and scans ahead for the next `0xAA` sync byte. The accumulation buffer is capped at **65,536 bytes (64 KB)** so a noisy serial port cannot leak memory.

### Timeline recording & disconnect recovery (`FNIRSRecorder.js`)

- `FNIRSRecorder.start()` saves `_startPerfTime = performance.now()` and listens for `TEST_STARTED`, `TEST_ENDED`, `TEST_TRIAL_START`, and `TEST_TRIAL_END` on `eventBus`.
- Every sample gets a `relativeTime = +(sample.receivedAt - _startPerfTime).toFixed(3)` (ms since recording started), with task/trial markers stamped onto that same timeline.
- If the fNIRS stream drops mid-session (`code !== 1000`), `FNIRSDevice._onClose()` logs a `MANUAL` marker (`STREAM_INTERRUPTED`), emits `EVENTS.FNIRS_STREAM_INTERRUPTED`, and keeps `FNIRSRecorder` armed. Reconnecting inserts `STREAM_RECONNECTED` and resumes appending samples to the same session.

## 4. Core architecture, session lifecycle & privacy

- **`EventBus.js` (`src/core/`):** Lightweight pub/sub bus (`on`, `once`, `off`, `emit`, `clear`). `emit()` iterates over a shallow copy (`[...set]`) inside a `try/catch` block so listeners adding or removing themselves mid-dispatch don't break the active pass.
- **`StateManager.js` (`src/core/`):** Reactive store for `{ participant, session, fnirsStatus, fnirsMode, fnirsUrl, currentTest, currentPage }`. `getState()` returns a shallow `Object.freeze()` snapshot.
- **`router.js` (`src/`):** Handles view switching and triggers a `window.confirm` prompt before aborting an active session if someone navigates away from `'test'` mid-run.
- **`SessionManager.js` (`src/session/`):**
  - Generates session UUIDs via `crypto.randomUUID()`, with a `Math.random()` UUIDv4 fallback when running over plain HTTP on a local network IP.
  - Runs queued tasks one by one with a 1200 ms pause between tests, starts `fnirsDevice` recording at session start, stops it at the end, and emits `SESSION_ENDED`.

### Privacy & offline security

Because COGNIRS is meant for clinical and research environments, I designed it to run completely offline and avoid leaving participant PII sitting in browser storage:

- **Offline fonts & strict CSP (`index.html`):** All fonts (`Press Start 2P`, `DM Sans`, `DM Mono`) are bundled locally via `@fontsource` packages—no Google Fonts or external CDNs are contacted. `index.html` locks down resource loading with a strict Content Security Policy (`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `font-src 'self' data:`, `img-src 'self' data: blob:`, `connect-src 'self' ws://127.0.0.1:* ws://localhost:*`, `object-src 'none'`, `base-uri 'self'`).
- **RAM-only setup drafts (`SetupPage.js`):** Participant details and clinical notes entered on the setup screen stay in an in-memory JS object (`draftMemory`) and are never written to `sessionStorage`.
- **PII redaction & 1-hour expiry (`SessionManager.js`):** Full demographics (`age`, `group`, `sex`, `notes`) and raw fNIRS sample arrays live only in RAM while the tab stays open. When `SessionManager` writes a backup to `sessionStorage` (`cognirs:last_session`), it strips demographics down to `{ id }`, clears `samples` and `markers`, and enforces a 1-hour TTL (`MAX_SESSION_AGE_MS = 3_600_000`).
- **Reload guard (`ResultsPage.js`):** While unexported demographics and fNIRS samples are still in RAM, `ResultsPage` attaches a `beforeunload` warning so you don't accidentally refresh the browser before downloading your CSV/JSON files.

## 5. Cognitive tasks (`src/tasks/`)

All seven tasks extend `BaseTask.js` (registered in `taskRegistry.js`) and follow the same three-step flow:

1. **Instructions** - task rules and key bindings.
2. **Preview (`_renderDemo`)** - looping animated demonstration.
3. **Test** - 3-second countdown (`Get ready`), followed by active trials.

`BaseTask.unmount()` sets `_unmounted = true` and clears active demo/countdown timers so aborted tasks never touch detached DOM nodes. Stimulus generators use `SeededRandom` (`src/utils/Random.js`), a Park-Miller LCG with fixed default seeds so trial sequences are reproducible:

$$
s_{k+1} = (16807 \cdot s_k) \bmod (2^{31} - 1)
$$

| `testId` | Class | Default Parameters | Seed | Input | Implementation Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `stroop` | `StroopTask` | 24 trials, 33% congruent, 3000 ms display, 500 ms ITI | `42` | Mouse click (5 buttons) | Colors: `RED`, `BLUE`, `GREEN`, `YELLOW`, `PURPLE` |
| `go-no-go` | `GoNoGoTask` | 60 trials, 80% Go, 500 ms stim, 1000 ms response window, 800–1400 ms jittered ISI | `31` | `Space` (filled circle) | Withhold response on outline circle |
| `cpt` | `ContinuousPerformanceTask` | 100 trials, 22% `A -> X` targets, capped at $\lfloor \text{trials}/2 \rfloor$, 500 ms stim, 1000 ms ISI | `53` | `Space` (`X` after `A`) | Generator swaps accidental standalone `A -> X` pairs |
| `n-back` | `NBackTask` | 30 scored trials plus $n$ prime trials, 33% targets, 1500 ms stim, 500 ms ISI | `17` | `Space` (match $n$ back) | $n = 0$ matches `'X'`; includes fallback rules for $n \ge 3$ |
| `digit-span` | `DigitSpanTask` | `forward` or `backward`, max 14 trials, start span 3, 800 ms digit, 400 ms ISI | `61` | `0-9`, `Backspace`, `Enter` | 2-up / 1-down adaptive staircase (span range `2–9`) |
| `trail-making` | `TrailMakingTask` | Part `A` (`1..15`) or Part `B` (`1-A-2-B...`, 15 nodes) | `99` | Mouse click on nodes | Minimum Euclidean node spacing > 13% on 100×100 canvas |
| `reaction-time` | `ReactionTimeTask` | `simple` or `choice`, 20 trials, 1000–2800 ms random ITI, 3000 ms max stim | `7` | `Space` / `ArrowLeft` `ArrowRight` | Ignores `e.repeat`; early ITI presses log `falseStart: true` and `reactionTime: null` without consuming a trial |

## 6. Metrics & data exports

### Summary metrics (`src/tasks/taskRegistry.js` to `ResultsPage.js`)

- **Scored-trial denominators:** `ResultsPage.js` computes pooled accuracy and per-task trial badges strictly over scored trials (`r.correct !== undefined && !r.falseStart`), displaying `scored / total trials` whenever unscored trials exist (such as CPT-AX cue letters or Reaction Time false starts).
- **Stroop:** overall accuracy, congruent accuracy, incongruent accuracy, mean congruent/incongruent RT, interference effect - $\text{RT}(\text{incongruent}) - \text{RT}(\text{congruent})$.
- **Go / No-Go:** Go accuracy, commission errors (No-Go presses), omission errors (missed Go), correct rejections, mean Go RT, Go RT SD.
- **CPT-AX:** hit rate, false alarm rate, mean hit RT, accuracy across early / middle / late thirds (vigilance decrement).
- **N-Back:** hit rate, false alarm rate, misses, sensitivity $d^{\prime} = z(\text{HR}) - z(\text{FAR})$ using the Abramowitz & Stegun rational inverse normal approximation (rates clamped to $[0.01, 0.99]$), mean hit RT, hit RT SD.
- **Digit Span:** max span reached, trials correct, mean span.
- **Reaction Time:** accuracy, mean RT, median RT, RT SD, false starts, timeout count.
- **Trail Making:** total completion time (s), sequence error count.

### Exported files (`src/session/SessionExporter.js`)

`SessionExporter` waits 1000 ms before calling `URL.revokeObjectURL()` so slower drives finish reading the Blob before revocation. `DataUtils.normalize()` also computes min/max in a single `for` loop instead of `Math.min(...arr)` so long recordings (150k+ samples) don't hit JS call-stack limits.

1. **`cognirs_session_<id8>.json`** - Full raw session dump containing `id`, `startTime`, `endTime`, `participant`, `tests`, and `fnirs`.
2. **`cognirs_behavioral_<id8>.csv`** - One row per trial across all completed tasks. Inapplicable boolean fields export as empty cells (`''`), booleans as `1`/`0`, and unresponded or false-start reaction times as `-1`:
   ```csv
   sessionId,participantId,group,sex,age,testId,testName,variant,nLevel,trialIndex,correct,reactionTime_ms,timedOut,falseStart,itiElapsedMs,errors,isTarget,isGo,congruent,span,hit,miss,falseAlarm,commission,omission,correctRejection,key,side,letter,response
   ```
3. **`cognirs_fnirs_<id8>.csv`** - Time-sorted stream of concentration samples with interleaved `# MARKER` comment rows:
   ```csv
   relativeTime_ms,deviceTimestamp_ms,channel,hbo,hbr
   104.210,1732384120104.200,0,0.512340,0.298110
   # MARKER,TRIAL_START,105.000,"{""testId"":""stroop"",""trial"":{...}}"
   ```
4. **`cognirs_events_<id8>.csv`** - Chronological log of session lifecycle events, tab-visibility changes, stream interruptions/recoveries, and fNIRS markers (`SessionExporter.toEventsCSV()`).

## 7. Verification & diagnostics

- **Automated tests** (run via GitHub Actions on every push, or locally from the repo root):
  ```bash
  npm test     # Headless Vitest + jsdom suites: 7 cognitive tasks, session privacy & static CSP/font checks (28 tests)
  pytest -v    # LSL XML channel mapping, sample framing & WebSocket broadcast tests
  ```
- **Manual offline check:** I recommend running a quick dry run with `npm run dev` (or `python scripts/lsl_bridge.py --simulate` to test the WebSocket path), picking **50 Hz Simulator (Offline)** or **Cortivision (WebSocket)** in **New session**, running one short task, and verifying that the downloaded `.csv` and `.json` files contain full demographics while DevTools to Application to Session Storage only shows the redacted `{ id }` entry.
