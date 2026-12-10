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
│   │   ├── Logger.js              # Scoped, bounded console logger
│   │   ├── StateManager.js        # Reactive application state store
│   │   └── navigation.js          # requestNavigation(): the single confirm-before-leaving guard
│   ├── fnirs/
│   │   ├── ClockMapper.js         # Minimum-latency device-clock to performance.now() mapper
│   │   ├── CortivisionAdapter.js  # WebSocket client, strict frame validation, drop counters
│   │   ├── FNIRSAdapter.js        # WebSerial reader + 50 Hz simulator
│   │   ├── FNIRSDevice.js         # Transport controller, signal watchdog, connect-race guard
│   │   ├── FNIRSParser.js         # 16-byte binary serial packet decoder
│   │   └── FNIRSRecorder.js       # Monotonic timeline, markers, provenance, quality stats
│   ├── session/
│   │   ├── SessionManager.js      # Participant session, PII redaction & test queue runner
│   │   └── SessionExporter.js     # JSON, behavioral CSV, events CSV & fNIRS CSV builder
│   ├── tasks/
│   │   ├── BaseTask.js            # 3-phase lifecycle (instructions, demo, test)
│   │   ├── BergCardSortingTask.js # BCST-64 (PEBL port): deck, rules, scoring, summary
│   │   ├── ContinuousPerformanceTask.js
│   │   ├── CuedTaskSwitchingTask.js
│   │   ├── DigitSpanTask.js
│   │   ├── GoNoGoTask.js
│   │   ├── NBackTask.js
│   │   ├── StroopTask.js
│   │   ├── TrailMakingTask.js
│   │   └── taskRegistry.js        # Task metadata, factories, and metric builders
│   ├── ui/
│   │   ├── components/            # Header, StatusBar, Toast, CustomSelect, TaskPreviews (Setup tile previews)
│   │   └── pages/                 # HomePage, SetupPage, ResultsPage
│   ├── utils/
│   │   ├── DataUtils.js           # mean, std, median, movingAverage, normalize
│   │   ├── Random.js              # Seeded Park-Miller LCG
│   │   └── Timer.js               # performance.now() wrapper
│   ├── main.js                    # Application bootstrap
│   └── router.js                  # View router + active-session abort guard
├── tests/
│   ├── frontend/
│   │   ├── core.test.js           # EventBus, StateManager, Logger, Toast
│   │   ├── exporter.test.js       # CSV injection, empty RT, events file, simulated labelling
│   │   ├── fnirs-adapters.test.js # Clock mapping, validation counters, cancel-safe connect, serial teardown
│   │   ├── fnirs-device.test.js   # Provenance, watchdog, recording status, connect races
│   │   ├── metrics.test.js        # Inverse normal CDF, log-linear d', balanced thirds
│   │   ├── privacy.test.js        # Session PII redaction, 1-hour TTL & RAM-only setup draft tests
│   │   ├── results-page.test.js   # Page cleanup, listener stacking, clear-data action
│   │   ├── session-flow.test.js   # Single abort owner, session schema, stream-loss alert
│   │   ├── static-checks.test.js  # Duplicate-class-member guard, CSP and font-bundling checks
│   │   ├── tasks.test.js          # Vitest + jsdom behavioral task unit tests
│   │   └── trial-invariants.test.js # Every configured trial recorded; null RTs; key repeat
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
| `--origin` | see below | Allowed browser `Origin` (repeatable). Replaces the default list. |
| `--simulate` | `False` | Streams synthetic 50 Hz 8-channel `HbO`/`HbR` frames over WebSocket without `pylsl` or hardware. Every simulated frame carries `"simulated": true`. |

### How channel mapping & streaming work

- **Channel discovery:** `parse_channel_layout()` reads the LSL XML descriptor (`info.desc().child("channels")`) and checks for `hbr`/`deoxy` tokens before `hbo`/`oxy` tokens in each channel's `label` and `type` fields, grouping them into logical channels `0..N-1`. If the stream lacks XML metadata, it falls back to interleaved pairs `[HbO_0, HbR_0, HbO_1, HbR_1, ...]`.
- **Polling & clock anchoring:** The bridge polls `inlet.pull_chunk(timeout=0.0)` every 10 ms (100 Hz). The inlet is opened with the LSL processing flags `proc_clocksync | proc_dejitter | proc_monotonize`, so timestamps are corrected for remote clock offset and jitter and never run backwards. LSL timestamps (`pylsl.local_clock()`) are anchored once at startup to Unix epoch milliseconds via `clock_offset_s = time.time() - local_clock()`. Doing this once avoids sudden OS wall-clock NTP jumps mid-recording.
- **Validation & dropouts:** Non-finite values (`NaN`, `Inf`) get dropped in `build_sample_frames()` before broadcasting. If no LSL stream is found, the bridge retries every 2.0 s; if an active stream drops, it closes the inlet and retries after 1.0 s while keeping browser WebSocket clients connected.
- **Origin allow-list:** The WebSocket handshake rejects browser origins that are not allow-listed (HTTP 403), so an unrelated web page open in the same browser cannot read the physiological stream. The default allow-list is `http://localhost:3000` and `http://127.0.0.1:3000` (Vite dev server), `http://localhost:4173` and `http://127.0.0.1:4173` (Vite preview), plus clients that send no `Origin` header (non-browser tools). If the app is served from another host, start the bridge with `--origin https://your-host` (repeat the flag for several origins).
- **Slow clients:** Each client send has a 1.0 s timeout and sends run concurrently. A client that does not accept data in time is closed and removed, so one stalled tab cannot delay delivery to the others.
- **Remote bridge:** the bridge can run on another PC (`--host 0.0.0.0` plus the right `--origin`); enter its `ws://host:5732` address on the Setup page. The page's Content-Security-Policy allows `ws:` and `wss:` connections for this reason.

## 3. Browser fNIRS layer (`src/fnirs/`)

All three acquisition transports feed into `FNIRSDevice` (`src/fnirs/FNIRSDevice.js`), which handles connection state and passes normalized samples into `FNIRSRecorder` (`src/fnirs/FNIRSRecorder.js`).

| Mode | Adapter | Transport | Sample Rate | Channels |
| :--- | :--- | :--- | :--- | :--- |
| `cortivision` | `CortivisionAdapter.js` | WebSocket (`ws://127.0.0.1:5732`) | Device / LSL rate | Dynamic (C20 montage) |
| `simulator` | `FNIRSAdapter.js` | In-browser `setInterval` (20 ms) | 50 Hz | 8 (`0–7`) |
| `serial` | `FNIRSAdapter.js` + `FNIRSParser.js` | WebSerial (`115200 baud`) | Device rate | 8 (`0–7`) |

### Clock synchronization (`ClockMapper.js`)

To line up behavioral events with fNIRS samples on one clock without WebSocket batching jitter, `CortivisionAdapter` and the serial path of `FNIRSAdapter` both map device timestamps onto `performance.now()` with `ClockMapper`:

1. As soon as a message lands, `arrival = performance.now()` is recorded; the newest device timestamp in the batch is `maxDeviceTs`.
2. For every batch, `candidate = arrival - maxDeviceTs` is pushed into a sliding window of the last **64** batches, and the offset estimate is the **window minimum**. Transport and OS delays are never negative, so the smallest `arrival - deviceTs` is the least-delayed observation; a mean or moving average would be biased upward by latency and jitter.
3. One high-latency batch therefore cannot move the estimate. A candidate more than **1000 ms below** the estimate (device clock jumped forward) re-anchors immediately; a candidate more than **1000 ms above** it must persist for **5** consecutive batches (device clock restarted) before the window resets.
4. A sample's time is `min(deviceTs + offset, arrival)` (never in the future), then clamped to be non-decreasing across batches. Device timestamps are assumed to be in **milliseconds**.
5. A frame is accepted only if `hbo`/`hbr` (or `oxy`/`deoxy`) are finite numbers (`''`, booleans and arrays are rejected) and `channel`/`channelIndex` is a present, non-negative integer. A frame without a channel is dropped, not assigned to channel 0. The adapter keeps `batches`, `framesAccepted`, `framesDropped` and `malformedMessages` counters, stored per recording in `fnirs.quality.adapter`.
6. `connect()` enforces a 5000 ms timeout (`DEFAULT_CONNECT_TIMEOUT_MS`). If `disconnect()` is called while a connection attempt is in flight the pending promise is rejected (it never hangs), and callbacks from stale sockets are ignored.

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
- Every sample gets a `relativeTime = +(sample.receivedAt - _startPerfTime).toFixed(3)` (ms since recording started), with task/trial markers stamped onto that same timeline. Ingestion is a loop, so batches of any size are safe.
- **Marker payloads are whitelisted:** `TEST_START {testId, name}`, `TEST_END {testId, trialCount}`, and `TRIAL_START`/`TRIAL_END` carry only the primitive fields of the trial or result (arrays and nested objects are dropped). Full result arrays are never embedded in markers.
- **Provenance** (`fnirs.source`): `mode`, `transport`, `url`, `baudRate`, `simulated`, `connectedAtStart`. `simulated` is true if the mode is the in-browser simulator **or** the stream declared itself simulated (`"simulated": true` frames from `lsl_bridge.py --simulate`); once set it is never cleared during a recording.
- **Quality** (`fnirs.quality`): `sampleCount`, per-channel `channelCounts`, `gapCount` / `maxGapMs` / `gaps[]` (a gap is a delivery interval above 500 ms; at most 200 are listed), `effectiveRateHz` (per channel), and the adapter counters for this recording.
- If the fNIRS stream drops mid-session (`code !== 1000`), `FNIRSDevice._onClose()` logs a `MANUAL` marker (`STREAM_INTERRUPTED`), emits `EVENTS.FNIRS_STREAM_INTERRUPTED`, and keeps `FNIRSRecorder` armed. `SessionManager` shows an error toast and records a session event. The app does **not** reconnect automatically and has no in-session reconnect control, so the session continues with behavioral data only. If `fnirsDevice.connect()` succeeds while a recording is armed, it inserts a `STREAM_RECONNECTED` marker and resumes appending samples to the same timeline.
- Other `MANUAL` markers (`payload.label`): `SIGNAL_LOST`, `SIGNAL_RESTORED`, `STREAM_DISCONNECTED`, `TAB_HIDDEN`, `TAB_VISIBLE`.

### Signal health & connection races (`FNIRSDevice.js`)

- **Watchdog:** while connected, a 500 ms tick checks the age of the last sample. If no sample arrives for **2000 ms** (or a connection never delivers its first sample) the device raises `FNIRS_SIGNAL_LOST` and writes a `SIGNAL_LOST` marker; the next sample raises `FNIRS_SIGNAL_RESTORED` and writes `SIGNAL_RESTORED`. This catches a socket that stays open while the data stops.
- **`getSignalHealth()`** returns `connected`, `simulated`, `streaming`, `stalled`, `lastDataAgeMs` and `adapterStats`. `SessionManager.begin()` stores a summary as `session.fnirsPreflight` and warns when no samples are streaming at session start.
- **Recording status:** `fnirsStatus` becomes `recording` only while a device is actually connected; starting a recording without a device does not claim to be recording.
- **Connection races:** every connection attempt gets a token. If `disconnect()` supersedes it, the late result is discarded, the adapter is torn down, and the caller receives a `ConnectionCancelledError` (the Setup page ignores it). Duplicate `connect()` calls return the in-flight promise. Serial teardown awaits the read loop before closing the port.

## 4. Core architecture, session lifecycle & privacy

- **`EventBus.js` (`src/core/`):** Lightweight pub/sub bus (`on`, `once`, `off`, `emit`, `listenerCount`, `clear`). `once()` returns an unsubscribe closure and can also be cancelled with `off(event, originalCallback)`. `emit()` iterates over a shallow copy (`[...set]`) inside a `try/catch` block and skips a listener that was removed earlier in the same dispatch.
- **`StateManager.js` (`src/core/`):** Reactive store for `{ participant, session, fnirsStatus, fnirsMode, fnirsUrl, currentTest, currentPage }`. `getState()` returns a shallow `Object.freeze()` snapshot; `setState()` is a no-op (no notification) when every patched value is identical; `subscribe()` returns an unsubscribe function and `unsubscribe()` exists.
- **`Logger.js` (`src/core/`):** Keeps the most recent 500 entries per logger. Production builds log only `WARN` and `ERROR`.
- **`navigation.js` + `router.js` (`src/core/`, `src/`):** UI code navigates through `requestNavigation(page)`, which asks `window.confirm` once when a session or fNIRS recording is in progress and then emits `NAVIGATE`. `router.js` itself never prompts; it is the only place that aborts an active session when the target page is not `'test'`, and it runs the cleanup function returned by each page renderer.
- **`SessionManager.js` (`src/session/`):**
  - Generates session UUIDs via `crypto.randomUUID()`, with a `Math.random()` UUIDv4 fallback when running over plain HTTP on a local network IP.
  - Runs queued tasks one by one with a 1200 ms pause between tests, starts `fnirsDevice` recording at session start, stops it at the end, and emits `SESSION_ENDED`. Calling `begin()` while a session is running aborts the running one first.
  - `abort()` unmounts the current test, stops recording and emits `SESSION_ABORTED`; the partial session (completed tests and the fNIRS recording so far) is available through `getAbortedSession()`.
  - While a session is active it guards `beforeunload`, records `TAB_HIDDEN` / `TAB_VISIBLE` (timers are not reliable in a hidden tab) and reacts to fNIRS health events with a toast and a session event.
  - **Session schema v2** (also the JSON export): `schemaVersion`, `id`, `startTime`, `endTime`, `participant`, `environment` (user agent, language, time zone, screen), `battery[]` (`id`, `name`, effective `config` including `seed`), `fnirsPreflight`, `events[]`, `tests[]` and `fnirs`.

### Privacy & offline security

Because COGNIRS is meant for clinical and research environments, I designed it to run completely offline and avoid leaving participant PII sitting in browser storage:

- **Offline fonts & strict CSP (`index.html`):** All fonts (`Press Start 2P`, `DM Sans`, `DM Mono`) are bundled locally via `@fontsource` packages—no Google Fonts or external CDNs are contacted. `index.html` locks down resource loading with a strict Content Security Policy (`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `font-src 'self' data:`, `img-src 'self' data: blob:`, `connect-src 'self' ws: wss:` (the bridge URL is user-configurable, so the bridge may run on another lab PC), `object-src 'none'`, `base-uri 'self'`).
- **RAM-only setup drafts (`SetupPage.js`):** Participant details and clinical notes entered on the setup screen stay in an in-memory JS object (`draftMemory`) and are never written to `sessionStorage`.
- **PII redaction & 1-hour expiry (`SessionManager.js`):** Full demographics (`age`, `group`, `sex`, `notes`) and raw fNIRS sample arrays live only in RAM while the tab stays open. When `SessionManager` writes a backup to `sessionStorage` (`cognirs:last_session`), it strips demographics down to `{ id }`, clears `samples` and `markers`, and enforces a 1-hour TTL (`MAX_SESSION_AGE_MS = 3_600_000`).
- **Clear data from this browser (`ResultsPage.js`):** The **Clear data from this browser** button asks for confirmation and then calls `SessionManager.clearStoredData()`, which removes the in-memory session, the participant and the `sessionStorage` entry, and returns to the home page. It is refused while a session is running. Export your files first: the JSON/CSV files are the only complete record.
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
| `stroop` | `StroopTask` | 6 unrecorded practice trials, then 48 trials (16 neutral `XXXX`, 16 congruent, 16 incongruent), 200 ms fixation, 1500 ms target + 500 ms blank (2000 ms response window), 2200 ms until the next trial (fixed 4.4 s trial) | `42` | Mouse click (4 buttons) | Timing after King et al. (2007); the article's 96 trials and 20 practice trials were shortened to fit a ~4 min slot. Colours `RED`, `GREEN`, `BLUE`, `YELLOW` (buttons 1–4, colour names in black ink as in Yasumura et al., 2014); equal ink frequency per condition and balanced condition transitions; clicked button turns blue for 150 ms; frame flashes green (correct) or red (wrong) for 350 ms right after a response as in Go / No-Go, no feedback for a missed response in the test, practice also flags it (the article shows a 200 ms verbal message after the response window instead); each trial stores `condition`, `word`, `inkColor`, `response`, `timedOut`, `premature` |
| `go-no-go` | `GoNoGoTask` | 8 unrecorded practice trials, then 72 trials in two blocks of 36: rare-No-go (75% Go) and prevalent-No-go (25% Go), 100 ms stimulus, 1000 ms response window, ISI 1800–4000 ms (shifted exponential), 3 s pause between blocks | `31` (odd = rare block first) | `Space` (red square) | After Kolodny et al. (2020) and its Supplementary S.2. Go = red square; No-Go = the 15 other colour × shape combinations (red / blue / green / yellow × square / circle / triangle / star), 1/3 same colour, 1/3 same shape, 1/3 neither; at most 3 rare events in a row; frame flashes green (press on Go) or red (press on No-Go) for 350 ms as in CPT-AX, no feedback for withheld responses in the test, practice also flags a missed Go (the article has no feedback); each trial stores `condition`, `block`, `stimulus`, `noGoType`, `key` and `isiMs`. The article's 4 × 164 trials (about 8 min per block) and 1.8–12 s ISI were shortened to fit a ~3 min slot, so only 9 rare events per block |
| `cpt` | `ContinuousPerformanceTask` | 10 unrecorded practice stimuli, then 80 stimuli in 4 blocks of 20, 16 `A -> X` targets (20%), 11 letters, 200 ms stim, 1500 ms ISI, 8% of each lure type | `53` | `Space` (`X` after `A`) | Timing after Park & Waldman (2014), 80 stimuli / 16 targets after Levy et al. (2018). Letter set, lure ratio and practice length are implementation choices; green/red card feedback; each trial stores `letter` and `block` |
| `n-back` | `NBackTask` | 30 scored trials plus $n$ prime trials, 40% targets (12), 300 ms stim, 1700 ms ISI (2000 ms SOA) | `17` | `Space` (match $n$ back) | After Ehlis et al. (2008), Barth et al. (2016) and Fishburn et al. (2014). Loads $n = 1, 2, 3$ (no 0-back); consonant stimuli; non-targets never equal the letter $n$ back |
| `digit-span` | `DigitSpanTask` | `forward` or `backward`, 14 lists, start length 3 (forward) / 2 (backward), 700 ms digit + 300 ms blank (1 digit/s), 1000 ms before the response prompt | `61` | `1-9`, `Backspace`, `Enter` | After Woods et al. (2011). 1:2 staircase (+1 after a correct list, −1 after two misses at the same length, range `2–18`); all lists are delivered (no discontinue rule; Wells et al., 2018); digits sampled without replacement up to 9 with neighbouring digits differing by ≥ 3; each trial stores `span`, `sequence`, `response`, `digitsCorrect`, `isBack` |
| `trail-making` | `TrailMakingTask` | Part `A` (`1..15`) or Part `B` (`1-A-2-B...`, 15 nodes) | `99` | Mouse click on nodes | Minimum Euclidean node spacing > 13% on 100×100 canvas |
| `bcst` | `BergCardSortingTask` | 64 cards (first 64 trials of the BCST-128), run length 10, stops after 9 categories, 500 ms feedback, self-paced | `43` | Mouse click on a key card (`useMouse: false` -> keys `1`-`4`) | Port of PEBL `battery/bcst`; deck = 64 unique cards, random starting rule, perseveration by the PEBL criterion; feedback is color + glyph only |
| `task-switching` | `CuedTaskSwitchingTask` | 6 unrecorded practice trials (feedback + rule reminder after errors), then 40 trials, letter / number cues, 75% congruent, ~50% switches, 300 ms fixation, 500 ms cue, 1500 ms CSI, 3000 ms max RT, 600 ms RSI, `mapping` 0–3 | `12` (mapping `0`) | `ArrowLeft` / `ArrowRight` | After Bugg & Braver (2016). 16 letter-number stimuli; keys shared by both tasks; presses before target onset are ignored; no key legend is shown during trials (as in the article); each trial stores `cue`, `stimulus`, `congruent`, `isSwitch` (`null` on trial 0) and `previousCorrect` |

### Response semantics

- **The reaction time of a non-response is `null`.** An omission, a correct rejection, a timeout or an unanswered n-back/CPT trial stores `reactionTime: null` (exported as an empty CSV cell), never the elapsed trial duration. Digit Span and Trail Making store their own latency or total time.
- **Key auto-repeat is ignored** for every task (`BaseTask._attachKey`), so a held key cannot register as a response.
- Every task records exactly the configured number of trials with contiguous `trialIndex` values (N-Back counts its $n$ priming stimuli, so its first scored trial has index $n$).
- **Berg Card Sorting is self-paced**: it has no response deadline, so it records no timeouts. It ends at the configured card count, or earlier only if `maxCategories` (9) categories are completed, which needs at least 90 cards and therefore cannot happen in the default 64-card form (6 categories at most).
- `TEST_ENDED` carries a copy of the results, so listeners cannot mutate the task's own data.
- Stimulus durations and intervals are scheduled with `setTimeout`, and reaction times are measured with `performance.now()` at the handler (mouse tasks at the click handler), so timing has millisecond-level jitter and is not frame-aligned; use a hardware photodiode and response box if sub-frame accuracy is required.

## 6. Metrics & data exports

### Summary metrics (`src/tasks/taskRegistry.js` to `ResultsPage.js`)

- **Scored-trial denominators:** `ResultsPage.js` computes pooled accuracy and per-task trial badges strictly over scored trials (`r.correct !== undefined`), displaying `scored / total trials` whenever unscored trials exist.
- **Stroop:** overall accuracy, error rate and mean RT per condition (neutral, congruent, incongruent), interference effect $\text{RT}(\text{incongruent}) - \text{RT}(\text{neutral})$, interference effect in errors (percentage points), facilitation effect $\text{RT}(\text{neutral}) - \text{RT}(\text{congruent})$, interference rate $(C_{\text{neutral}} - C_{\text{incongruent}}) / C_{\text{neutral}}$ (Yasumura et al., 2014), RT coefficient of variation and the number of responses that were too slow. As in King et al. (2007), RT means use correct responses only and drop RTs $< 100$ ms or $> 2000$ ms. Session insights grade overall accuracy (strong ≥ 95%, weak < 85%) and the RT interference effect (strong ≤ 70 ms, weak > 190 ms).
- **Go / No-Go:** per condition (rare- and prevalent-No-go) commission errors (No-Go presses, main index of inhibition), mean Go RT and Go RT SD (correct Go responses only, as in Kolodny et al., 2020); omission errors (missed Go); prevalence RT effect $= \text{RT}(\text{prevalent}) - \text{RT}(\text{rare})$. Session insights grade the rare-No-go commission rate (strong ≤ 4%, weak > 20%) and the omission rate (strong ≤ 5%, weak > 15%).
- **CPT-AX:** omission and commission errors, $d^{\prime}$, $\ln\beta$ (log-linear corrected), the sample SD of each across the 4 blocks, mean hit RT, hit RT SD and coefficient of variation. Not graded in the session summary.
- **N-Back:** hit rate, false alarm rate, misses, sensitivity $d^{\prime} = z(\text{HR}) - z(\text{FAR})$ with the **log-linear correction** $\text{HR} = (H + 0.5)/(N_{\text{targets}} + 1)$ and $\text{FAR} = (FA + 0.5)/(N_{\text{non-targets}} + 1)$ (Hautus, 1995), so perfect performance gives a finite value; $z$ is the Acklam rational inverse normal CDF (relative error below $1.2 \times 10^{-9}$). $d^{\prime}$ is `—` when there are no targets or no non-targets. Also mean hit RT and hit RT SD.
- **Digit Span:** mean span (MS) $= (\text{start length} - 0.5) + \sum_{\ell} \text{hit rate}_\ell$ over every list length presented (Woods et al., 2011), maximum length (ML), two-error span (TE-ML, Wechsler-style, for comparison), lists correct, and digit accuracy (partial credit: digits in the correct position, Wells et al., 2018). TE-TT is not computed (least reliable metric in the article).
- **Cued Task Switching:** overall / congruent / incongruent accuracy, mean RT on congruent and incongruent trials, task rule congruency effect (TRCE) $= \text{RT}(\text{incongruent}) - \text{RT}(\text{congruent})$, switch cost $= \text{RT}(\text{switch}) - \text{RT}(\text{repeat})$, timeout count. As in Bugg & Braver (2016), the RT means use correct trials only, drop RTs $\le 200$ ms or $\ge 3000$ ms and drop trials that follow an error (`previousCorrect: false`).
- **Berg Card Sorting (BCST-64):** categories completed / experienced, total errors, perseverative responses, perseverative errors, non-perseverative errors (each as count and % of trials, as in Fox et al., 2013), trials to first category, failure to maintain set, conceptual level responses, learning to learn, mean RT. Perseveration uses the PEBL criterion: any sort that would be correct under the *previous* rule counts, which is more liberal than the WCST manual. All statistics are derived from the per-trial fields (`rule`, `category`, `run`, `runBefore`, `perseverativeResponse`, ...), so they can be recomputed from the CSV.
- **Trail Making:** total completion time (s), sequence error count.

### Exported files (`src/session/SessionExporter.js`)

`SessionExporter` waits 1000 ms before calling `URL.revokeObjectURL()` so slower drives finish reading the Blob before revocation. `DataUtils.normalize()` also computes min/max in a single `for` loop instead of `Math.min(...arr)` so long recordings (150k+ samples) don't hit JS call-stack limits.

When `fnirs.source.simulated` is true, every file name gets a `_SIMULATED` suffix and the CSVs carry a `fnirsSimulated` / `simulated` column (`1` simulated, `0` real, empty if unknown). Text cells that start with `=`, `+`, `-`, `@`, TAB or CR are prefixed with `'` so spreadsheets cannot execute them as formulas. The fNIRS and events files are written in chunks of 2000 rows, and the JSON is written compactly above 20,000 samples.

1. **`cognirs_session_<id8>[_SIMULATED].json`** - Full raw session dump (`schemaVersion: 2`): `id`, `startTime`, `endTime`, `participant`, `environment`, `battery`, `fnirsPreflight`, `events`, `tests` (each with `testId`, `name`, `config`, `results`) and `fnirs` (`source`, `quality`, `startWallTime`, `startPerfTime`, `samples`, `markers`, `duration`).
2. **`cognirs_behavioral_<id8>[_SIMULATED].csv`** - One row per trial across all completed tasks. Inapplicable boolean fields export as empty cells (`''`), booleans as `1`/`0`, and the reaction time of a non-response (omission, correct rejection, timeout, unanswered trial) as an **empty cell**; there is no `-1` sentinel:
   ```csv
   sessionId,participantId,group,sex,age,fnirsSimulated,testId,testName,variant,nLevel,trialIndex,correct,reactionTime_ms,timedOut,errors,isTarget,isGo,congruent,span,hit,miss,falseAlarm,commission,omission,correctRejection,key,letter,response,rule,lastRule,category,cardColor,cardShape,cardNumber,perseverativeResponse,perseverativeError,uniqueError,cue,isSwitch,stimulus,condition,noGoType
   ```
3. **`cognirs_fnirs_<id8>[_SIMULATED].csv`** - Time-sorted stream of concentration samples only; markers are **not** interleaved, so every standard CSV reader parses it:
   ```csv
   relativeTime_ms,deviceTimestamp_ms,channel,hbo,hbr,simulated
   104.210,1732384120104.200,0,0.512340,0.298110,0
   ```
4. **`cognirs_events_<id8>[_SIMULATED].csv`** - fNIRS markers (`TEST_START`, `TEST_END`, `TRIAL_START`, `TRIAL_END`, and `MANUAL` events such as `SIGNAL_LOST`, `STREAM_INTERRUPTED`) and session events (tab visibility, stream interruptions), one per row (`SessionExporter.toEventsCSV()`):
   ```csv
   source,type,relativeTime_ms,label,payload_json
   fnirs_marker,TRIAL_START,105.000,,"{""testId"":""stroop"",""word"":""RED""}"
   fnirs_marker,MANUAL,5120.300,SIGNAL_LOST,"{""label"":""SIGNAL_LOST"",""silentMs"":2105}"
   session_event,TAB_HIDDEN,7340.000,,"{""wallTime"":""2026-12-01T10:15:00.000Z""}"
   ```
   Marker payloads carry only primitive trial/result fields; full result arrays are never embedded.

## 7. Verification & diagnostics

- **Automated tests** (run via GitHub Actions on every push, or locally from the repo root):
  ```bash
  npm test     # Headless Vitest + jsdom suites: tasks, trial invariants, fNIRS adapters/device, exports, metrics, session flow, privacy and static CSP/font checks
  pytest -v    # LSL XML channel mapping, sample framing, WebSocket broadcast, origin allow-list and slow-client handling
  ```

  | Suite (`tests/frontend/`) | Covers |
  | :--- | :--- |
  | `tasks.test.js` | Per-task behavior, exporter basics, header guard, setup draft |
  | `trial-invariants.test.js` | Every configured trial is recorded with contiguous indices; null RTs; key repeat; no result aliasing |
  | `fnirs-adapters.test.js`, `fnirs-device.test.js` | Clock mapping, validation counters, cancel-safe connect, serial teardown order, provenance, watchdog |
  | `session-flow.test.js` | Single abort owner, session schema, visibility events, stream-loss alert |
  | `privacy.test.js` | No demographics in storage, expiry, clear-data, in-memory draft |
  | `results-page.test.js` | Page cleanup, no stacked unload guards, Clear-data button, every export button produces its file |
  | `exporter.test.js` | CSV injection, empty RT, separate events file, simulated labelling, large recordings |
  | `metrics.test.js` | Inverse normal CDF, log-linear d′, balanced thirds |
  | `core.test.js` | EventBus, StateManager, Logger, Toast |
  | `static-checks.test.js` | Duplicate class members, Content-Security-Policy rules, font bundling |
- **Manual offline check:** I recommend running a quick dry run with `npm run dev` (or `python scripts/lsl_bridge.py --simulate` to test the WebSocket path), picking **50 Hz Simulator (Offline)** or **Cortivision (WebSocket)** in **New session**, running one short task, and verifying that the downloaded `.csv` and `.json` files contain full demographics while DevTools to Application to Session Storage only shows the redacted `{ id }` entry.