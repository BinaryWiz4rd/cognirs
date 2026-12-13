# Data exports

After a session, the Results page offers four files through the **Export** menu. All files are created in the browser by `SessionExporter` (`src/session/SessionExporter.js`). Nothing is uploaded.

## 1. Files at a glance

| Menu item | File name | Content | One row is |
| :--- | :--- | :--- | :--- |
| Export JSON | `cognirs_session_<id8>.json` | full raw session (schema version 2) | – |
| Export Behavioral CSV | `cognirs_behavioral_<id8>.csv` | all trials of all tasks | one trial |
| Export fNIRS CSV | `cognirs_fnirs_<id8>.csv` | concentration samples only | one sample of one channel |
| Export Events CSV | `cognirs_events_<id8>.csv` | fNIRS markers and session events | one event |

`<id8>` is the first 8 characters of the session UUID. The fNIRS and Events items are disabled when there are no samples or events.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef f fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd

  S["session object"]:::n --> J["session JSON"]:::f
  S -->|"tests results"| B["behavioral CSV"]:::f
  S -->|"fnirs samples"| F["fNIRS CSV"]:::f
  S -->|"fnirs markers + events"| E["events CSV"]:::f
  F -. "join on relativeTime_ms" .- E
```

To align brain data with behaviour, join `fNIRS CSV` and `Events CSV` on `relativeTime_ms`.

## 2. Common rules

| Rule | Detail |
| :--- | :--- |
| Encoding | UTF-8 with a byte-order mark (`\uFEFF`) so spreadsheets open it correctly |
| Booleans | `1` or `0` |
| Missing values | empty cell (no `-1` sentinel); a non-response has an empty `reactionTime_ms` |
| Simulated data | file name gets `_SIMULATED` before the extension, and CSVs have a `simulated` flag |
| Formula guard | text cells that start with `=`, `+`, `-`, `@`, `|` (and their full-width forms, tab, carriage return or other hidden characters in front) get a leading `'`; plain numbers such as `-0.12` stay numeric |
| Large recordings | min/max are found in a loop, not with `Math.min(...arr)`, so 150 000+ samples do not overflow the call stack; JSON is written without indentation above 20 000 samples |
| Download cleanup | `URL.revokeObjectURL()` runs after 1000 ms so slow disks can finish reading |

Formula guard background: OWASP Web Security Testing Guide, "CSV Injection".

## 3. Behavioural CSV columns

| Group | Columns |
| :--- | :--- |
| Session | `sessionId`, `participantId`, `group`, `sex`, `age`, `fnirsSimulated` |
| Task | `testId`, `testName`, `variant`, `nLevel`, `trialIndex` |
| Outcome | `correct`, `reactionTime_ms`, `timedOut`, `errors` |
| Signal detection | `isTarget`, `isGo`, `congruent`, `hit`, `miss`, `falseAlarm`, `commission`, `omission`, `correctRejection` |
| Stimulus / answer | `span`, `key`, `letter`, `response` (digits joined by `-`), `stimulus`, `cue`, `isSwitch`, `condition`, `noGoType` |
| BCST | `rule`, `lastRule`, `category`, `cardColor`, `cardShape`, `cardNumber`, `perseverativeResponse`, `perseverativeError`, `uniqueError` |
| Trail Making | `tmt_selfCorrectedErrors`, `tmt_uncorrectedErrors`, `tmt_iirtvSd_ms`, `tmt_iirtvCv`, `tmt_connect2_ms`, `tmt_pathAreaPx2` |

Columns that do not apply to a task are empty. `variant` is `1-back`, `forward`, `A` and so on, and `nLevel` is filled for N-Back.

## 4. fNIRS CSV

Time-sorted concentration samples only, so any CSV reader can parse it.

| Column | Meaning | Format |
| :--- | :--- | :--- |
| `relativeTime_ms` | ms since recording start | 3 decimals |
| `deviceTimestamp_ms` | time given by the device | as received |
| `channel` | channel index | integer |
| `hbo` | oxygenated haemoglobin | 6 decimals |
| `hbr` | deoxygenated haemoglobin | 6 decimals |
| `simulated` | `1` simulated, `0` real, empty unknown | flag |

```csv
relativeTime_ms,deviceTimestamp_ms,channel,hbo,hbr,simulated
104.210,1732384120104.200,0,0.512340,0.298110,0
```

## 5. Events CSV

| Column | Meaning |
| :--- | :--- |
| `source` | `fnirs_marker` or `session_event` |
| `type` | marker or event name (e.g. `TRIAL_START`, `TAB_HIDDEN`) |
| `relativeTime_ms` | position on the recording timeline (`atMs` for session events) |
| `label` | label of a `MANUAL` marker, else empty |
| `payload_json` | remaining fields as JSON |

```csv
source,type,relativeTime_ms,label,payload_json
fnirs_marker,TRIAL_START,105.000,,"{""testId"":""stroop"",""word"":""RED""}"
fnirs_marker,MANUAL,5120.300,SIGNAL_LOST,"{""label"":""SIGNAL_LOST"",""silentMs"":2105}"
session_event,TAB_HIDDEN,7340.000,,"{""wallTime"":""2026-12-01T10:15:00.000Z""}"
```

## 6. Session JSON

The JSON file is the complete record. Its structure is described in [session-lifecycle.md](../architecture/session-lifecycle.md) (session object) and [fnirs-pipeline.md](../hardware/fnirs-pipeline.md) (recording object). It contains `tests[]` with `config` and `results`, and `fnirs` with `source`, `quality`, `samples`, `markers` and `duration`.

> The files are the only complete record. The Results page warns before a reload while exported data are still only in memory.