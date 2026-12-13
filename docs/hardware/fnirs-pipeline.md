# fNIRS pipeline in the browser

This page follows one sample from the cap to the recording. The code is in `src/fnirs/`.

## 1. Components

| File | Class | Job |
| :--- | :--- | :--- |
| `CortivisionAdapter.js` | `CortivisionAdapter` | receive JSON frames from the bridge (WebSocket) |
| `FNIRSAdapter.js` | `FNIRSAdapter` | WebSerial device **or** in-browser 50 Hz simulator |
| `FNIRSParser.js` | `FNIRSParser` | decode the 16-byte serial packets |
| `ClockMapper.js` | `ClockMapper` | convert device time to `performance.now()` |
| `FNIRSDevice.js` | `FNIRSDevice` | single entry point, connection state, signal watchdog |
| `FNIRSRecorder.js` | `FNIRSRecorder` | store samples and markers on one timeline |

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef a fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd
  classDef b fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3

  WS["WebSocket frames"]:::a --> CA["CortivisionAdapter"]:::b
  SER["WebSerial bytes"]:::a --> PA["FNIRSParser"]:::b --> FA["FNIRSAdapter"]:::b
  SIM["Simulator timer 20 ms"]:::a --> FA
  CA --> CM1["ClockMapper"]:::b
  FA --> CM2["ClockMapper"]:::b
  CM1 --> DEV["FNIRSDevice"]:::b
  CM2 --> DEV
  DEV -->|FNIRS_DATA| REC["FNIRSRecorder"]:::b
  DEV --> WD["Watchdog 500 ms"]:::b
  TASK["Task markers via EventBus"]:::a --> REC
  REC --> OUT["session.fnirs"]:::b
```

## 2. Acquisition modes

| Mode | Adapter | Transport | Rate | Channels |
| :--- | :--- | :--- | :--- | :--- |
| `cortivision` | `CortivisionAdapter` | WebSocket `ws://127.0.0.1:5732` | device / LSL rate | dynamic (C20 montage) |
| `simulator` | `FNIRSAdapter` | in-browser timer, 20 ms tick | 50 Hz | 8 |
| `serial` | `FNIRSAdapter` + `FNIRSParser` | WebSerial, 115 200 baud | device rate | 8 |

The mode can be changed only while **not** connected or connecting.

### Browser simulator

Same wave as the bridge, plus a little random noise (per channel `ch`, time `t` in seconds):

$$
\mathrm{HbO} = 0.5 + 0.15\sin(2\pi\cdot 0.1\,t + 0.4\,ch) + \varepsilon_{O}, \qquad
\mathrm{HbR} = 0.3 - 0.10\sin(2\pi\cdot 0.1\,t + 0.4\,ch) + \varepsilon_{R}
$$

where $\varepsilon_O$ is uniform in $[-0.025, 0.025]$ and $\varepsilon_R$ in $[-0.015, 0.015]$.

## 3. Clock mapping

The device clock and the browser clock are different. `ClockMapper` estimates the **offset** between them.

1. For each batch, compute `candidate = arrival - deviceTimestamp`.
2. Keep the last 64 candidates in a sliding window.
3. Use the **minimum** as the offset. A network delay is never negative, so the smallest value is the least delayed one. A mean would be pushed up by jitter.
4. Map a sample as `min(deviceTimestamp + offset, arrival)`, and never let mapped times go backwards.

| Parameter | Value | Meaning |
| :--- | :--- | :--- |
| `windowSize` | 64 | number of candidates kept |
| `resetThresholdMs` | 1000 ms | a larger jump re-anchors the estimate |
| `stableBatches` | 5 | forward jumps need 5 batches in a row; backward jumps re-anchor at once |

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart TD
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef d fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd

  A["observe(deviceTs, arrival)"]:::n --> B["delta = candidate - offset"]:::n
  B --> C{"delta < -1000 ms?"}:::d
  C -->|yes| R["reset window to candidate"]:::n
  C -->|no| D{"delta > +1000 ms?"}:::d
  D -->|yes| E["count divergent batch"]:::n
  E --> F{"5 in a row?"}:::d
  F -->|yes| R
  F -->|no| K["keep old window"]:::n
  D -->|no| G["push candidate to window"]:::n
  R --> O["offset = min(window)"]:::n
  G --> O
  K --> O
```

## 4. Frame validation

A frame is accepted only if `hbo` and `hbr` are finite numbers and `channel` is a non-negative integer. Counters are stored with the recording.

| Counter | Counts |
| :--- | :--- |
| `batches` | messages received |
| `framesAccepted` | valid frames |
| `framesDropped` | invalid frames |
| `malformedMessages` | messages that are not valid JSON arrays |

`connect()` times out after **5000 ms** and cannot hang if `disconnect()` is called during the attempt.

## 5. Serial packet (16 bytes, little-endian)

| Offset | Size (bytes) | Field | Type / value |
| :--- | :--- | :--- | :--- |
| 0 | 1 | sync | `0xAA` |
| 1 | 1 | length | `16` |
| 2-5 | 4 | `timestamp` | `uint32`, device ms |
| 6-9 | 4 | `hbo` | `float32`, µmol/L |
| 10-13 | 4 | `hbr` | `float32`, µmol/L |
| 14 | 1 | `channel` | `uint8`, 0-7 |
| 15 | 1 | checksum | sum of bytes 0-14, modulo 256 |

$$
\text{checksum} = \Big(\sum_{i=0}^{14} b_i\Big) \bmod 256
$$

On a bad length or checksum the parser drops **one byte** and searches for the next `0xAA`. The internal buffer is limited to 64 KB (65 536 bytes).

## 6. Recording

`FNIRSRecorder` gives each sample a `relativeTime` (ms since recording start, 3 decimals) and keeps the device time as `deviceTimestamp`.

| Marker `type` | Created when | Payload |
| :--- | :--- | :--- |
| `TEST_START` | a task is mounted | `testId`, `name` |
| `TEST_END` | a task ends | `testId`, `trialCount` |
| `TRIAL_START` | a trial begins | `testId` + primitive trial fields |
| `TRIAL_END` | a trial ends | `testId` + primitive result fields |
| `MANUAL` | the code adds a label | `label` + extra fields (e.g. `SIGNAL_LOST`, `TAB_HIDDEN`) |

Only strings, numbers, booleans and `null` are stored in payloads.

### Recording object (`session.fnirs`)

| Field | Content |
| :--- | :--- |
| `source` | `mode`, `transport`, `url`, `baudRate`, `simulated`, `connectedAtStart` |
| `quality` | `sampleCount`, `channelCounts`, `gapThresholdMs`, `gapCount`, `maxGapMs`, `gaps[]`, `effectiveRateHz`, `adapter` counters |
| `startWallTime`, `startPerfTime` | start on wall and performance clocks |
| `samples[]` | `channel`, `hbo`, `hbr`, `deviceTimestamp`, `relativeTime` |
| `markers[]` | `type`, `relativeTime`, `payload` |
| `duration` | recording length in ms |

| Quality value | Rule |
| :--- | :--- |
| Gap | time between two sample batches above **500 ms**; at most **200** gaps are listed |
| `effectiveRateHz` | samples per channel divided by duration in seconds |
| Simulated flag | once a recording is marked simulated, it stays simulated |

## 7. Signal health

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
stateDiagram-v2
  [*] --> Streaming
  Streaming --> Lost: no sample for 2000 ms
  Lost --> Streaming: next sample arrives
  Streaming --> Interrupted: stream closes with code not 1000
  Interrupted --> Streaming: user reconnects
```

| Setting | Value |
| :--- | :--- |
| Watchdog interval | 500 ms |
| Stall threshold | 2000 ms |
| Events | `FNIRS_SIGNAL_LOST`, `FNIRS_SIGNAL_RESTORED`, `FNIRS_STREAM_INTERRUPTED` |
| Markers written | `SIGNAL_LOST`, `SIGNAL_RESTORED`, `STREAM_INTERRUPTED`, `STREAM_RECONNECTED` |

When the stream is interrupted, the session continues with behavioural data only. There is no automatic reconnect. If the user reconnects, `STREAM_RECONNECTED` is written and samples continue on the same timeline.