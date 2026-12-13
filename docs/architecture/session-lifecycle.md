# Session lifecycle and privacy

A **session** is one run of the chosen task battery for one participant. `SessionManager` (`src/session/SessionManager.js`) owns it from the click on **Begin session** until the Results page opens.

## 1. States of a session

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
stateDiagram-v2
  [*] --> Idle
  Idle --> Running: begin(participant, tests)
  Running --> Running: TEST_ENDED, wait 1200 ms, next task
  Running --> Ended: queue empty, _end()
  Running --> Aborted: user leaves page or mount error, abort()
  Ended --> [*]: SESSION_ENDED, Results page
  Aborted --> [*]: SESSION_ABORTED
```

## 2. Step by step

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
sequenceDiagram
  participant U as Setup page
  participant S as SessionManager
  participant F as FNIRSDevice
  participant T as Task
  participant R as Router

  U->>S: begin(participant, tests, container)
  S->>S: create session (UUID, schemaVersion 2)
  S->>F: startRecording()
  loop for each task in queue
    S->>T: mount(container)
    T-->>S: TEST_ENDED (results)
    S->>S: save results, pause 1200 ms
  end
  S->>F: stopRecording()
  S->>R: SESSION_ENDED
  R->>R: show Results page
```

| Step | Action | Detail |
| :--- | :--- | :--- |
| 1 | Pre-flight | `getSignalHealth()` is stored as `fnirsPreflight` |
| 2 | Warning | if no samples stream, event `NO_FNIRS_SIGNAL_AT_START` and a toast are created |
| 3 | Simulation flag | if the source is simulated, event `SIMULATED_FNIRS_SOURCE` is stored |
| 4 | Guards | `beforeunload` prompt, `visibilitychange` logging, three fNIRS event listeners |
| 5 | Task loop | one task at a time, **1200 ms** pause in between |
| 6 | Finish | stop recording, set `endTime`, emit `SESSION_ENDED` |

## 3. Session object (schema version 2)

| Field | Type | Meaning |
| :--- | :--- | :--- |
| `schemaVersion` | number | currently `2` |
| `id` | string | UUID (`crypto.randomUUID()` with a fallback) |
| `startTime`, `endTime` | ISO string | wall-clock start and end (`endTime` is `null` while running) |
| `participant` | object | `id`, `age`, `group`, `sex`, `notes` from the Setup form |
| `environment` | object | `userAgent`, `language`, `timezone`, `screen` size and pixel ratio |
| `battery[]` | array | the chosen tasks: `id`, `name`, `config` |
| `fnirsPreflight` | object | `connected`, `simulated`, `streaming`, `lastDataAgeMs` |
| `events[]` | array | session events with `type`, `atMs`, `wallTime` |
| `tests[]` | array | finished tasks: `testId`, `name`, `config`, `results[]` |
| `fnirs` | object / null | the recording (see [fnirs-pipeline.md](../hardware/fnirs-pipeline.md)) |

### Session events

| `type` | Written when |
| :--- | :--- |
| `NO_FNIRS_SIGNAL_AT_START` | recording starts without streaming samples |
| `SIMULATED_FNIRS_SOURCE` | the source is the simulator |
| `TAB_HIDDEN` / `TAB_VISIBLE` | the browser tab is hidden or shown (timers are less exact in hidden tabs) |
| `FNIRS_SIGNAL_LOST` / `FNIRS_SIGNAL_RESTORED` | the watchdog fires or recovers |
| `FNIRS_STREAM_INTERRUPTED` | the stream closes unexpectedly; the session continues with behavioural data |

## 4. Abort and clear

| Action | Result |
| :--- | :--- |
| `abort()` | stops the timer, unmounts the task, stops the recording, keeps a copy as `getAbortedSession()`, removes the backup, emits `SESSION_ABORTED` |
| `clearStoredData()` | removes session, participant and backup; **refused** while a session is running |

## 5. Privacy design

COGNIRS is meant to run offline on the researcher's computer.

| Measure | Where | Effect |
| :--- | :--- | :--- |
| Bundled fonts | `src/fonts.js` (`@fontsource`) | no external CDN is contacted |
| Content-Security-Policy | `index.html` | `default-src 'self'`; `connect-src 'self' ws: wss:` because the bridge URL can be changed |
| Setup draft in RAM only | `SetupPage.js` | form values are never written to `sessionStorage` |
| Redacted backup | `SessionManager.js` | `sessionStorage` key `cognirs:last_session` keeps only `{ id }` of the participant and no samples or markers |
| Backup expiry | `MAX_SESSION_AGE_MS` | removed after **1 hour** |
| Reload warning | Results page | warns before reload while unexported data are in memory |
| Clear data button | Results page | calls `clearStoredData()` |

| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `STORAGE_KEY` | `cognirs:last_session` | backup key in `sessionStorage` |
| `SCHEMA_VERSION` | `2` | session format version |
| `MAX_SESSION_AGE_MS` | 3 600 000 | backup lifetime |
| pause between tasks | 1200 ms | gives the participant a short rest |

> The exported JSON and CSV files are the only complete record of a session.