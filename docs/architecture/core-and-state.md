# Core layer: events, state and navigation

The core layer is small on purpose. It gives every other layer three tools: an event bus, a shared state store and a navigation guard. It contains **no** business rules.

| Module | File | One-line job |
| :--- | :--- | :--- |
| `EventBus` | `src/core/EventBus.js` | publish / subscribe messages |
| `StateManager` | `src/core/StateManager.js` | one shared, read-only-snapshot state object |
| `Logger` | `src/core/Logger.js` | namespaced console log with a memory buffer |
| `navigation` | `src/core/navigation.js` | ask before leaving a running session |
| `router` | `src/router.js` | show the page that matches `currentPage` |

## 1. EventBus

| Method | Behaviour |
| :--- | :--- |
| `on(event, cb)` | adds a listener, returns an `off` function |
| `once(event, cb)` | listener that runs one time |
| `off(event, cb)` | removes a listener (also works for `once` wrappers) |
| `emit(event, payload)` | calls a **copy** of the listener set, so removing a listener during dispatch is safe; an error in one listener is logged and does not stop the others |
| `listenerCount(event)` | number of listeners |
| `clear(event?)` | remove listeners of one event, or all |

### Event catalogue

| Group | Event constant | Name | Sent by | Used by |
| :--- | :--- | :--- | :--- | :--- |
| fNIRS | `FNIRS_CONNECTED` | `fnirs:connected` | `FNIRSDevice` | UI status |
| fNIRS | `FNIRS_DISCONNECTED` | `fnirs:disconnected` | `FNIRSDevice` | UI status |
| fNIRS | `FNIRS_STREAM_INTERRUPTED` | `fnirs:stream:interrupted` | `FNIRSDevice` | `SessionManager` |
| fNIRS | `FNIRS_SIGNAL_LOST` | `fnirs:signal:lost` | watchdog | `SessionManager` |
| fNIRS | `FNIRS_SIGNAL_RESTORED` | `fnirs:signal:restored` | watchdog | `SessionManager` |
| fNIRS | `FNIRS_DATA` | `fnirs:data` | `FNIRSDevice` (after validation) | any listener |
| fNIRS | `FNIRS_ERROR` | `fnirs:error` | `FNIRSDevice` | UI |
| fNIRS | `FNIRS_RECORDING_START` / `STOP` | `fnirs:recording:start` / `stop` | `FNIRSDevice` | UI |
| Session | `SESSION_STARTED` | `session:started` | `SessionManager` | UI |
| Session | `SESSION_ENDED` | `session:ended` | `SessionManager` | `router` |
| Session | `SESSION_ABORTED` | `session:aborted` | `SessionManager` | UI, listeners |
| Session | `SESSION_PAUSED` | `session:paused` | reserved name | – |
| Test | `TEST_STARTED` | `test:started` | `SessionManager` | `FNIRSRecorder` (marker `TEST_START`) |
| Test | `TEST_ENDED` | `test:ended` | `BaseTask` | `SessionManager`, `FNIRSRecorder` (marker `TEST_END`) |
| Test | `TEST_TRIAL_START` / `END` | `test:trial:start` / `end` | `BaseTask` | `FNIRSRecorder` |
| Test | `TEST_RESPONSE` | `test:response` | reserved name | – |
| UI | `NAVIGATE` | `navigate` | pages, `navigation` | `router`, Setup and Results pages |
| UI | `TOAST` | `ui:toast` | any | `Toast` |
| UI | `MODAL_OPEN` / `MODAL_CLOSE` | `ui:modal:open` / `close` | any | UI |

> `TEST_ENDED` carries a **copy** of the results, so a listener cannot change the task's own data.

## 2. StateManager

The store holds seven keys.

| Key | Default | Meaning |
| :--- | :--- | :--- |
| `participant` | `null` | participant record of the current session |
| `session` | `null` | session object (see [session-lifecycle.md](session-lifecycle.md)) |
| `fnirsStatus` | `'disconnected'` | connection status of the fNIRS source |
| `fnirsMode` | `'simulator'` | `simulator`, `cortivision` or `serial` |
| `fnirsUrl` | `'ws://127.0.0.1:5732'` | bridge address |
| `currentTest` | `null` | id of the running task |
| `currentPage` | `'home'` | `home`, `setup`, `test` or `results` |

Rules:

- `getState()` returns a **frozen copy**, so callers cannot change the store by accident.
- `setState(patch)` does nothing when no value changed (`Object.is` comparison), so subscribers are not woken without need.
- `subscribe(cb)` gives `cb(next, prev)` and returns an unsubscribe function.

## 3. Navigation and routing

Pages never change themselves. They ask `requestNavigation(page)`. The router listens for the `NAVIGATE` event.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart TD
  classDef n fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3
  classDef d fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd

  A["Page calls requestNavigation(target)"]:::n --> B{"target equals currentPage?"}:::d
  B -->|yes| X["do nothing"]:::n
  B -->|no| C{"on test page or recording?"}:::d
  C -->|no| E["emit NAVIGATE"]:::n
  C -->|yes| D{"user confirms leaving?"}:::d
  D -->|no| X
  D -->|yes| E
  E --> F["router.navigate(target)"]:::n
  F --> G{"session active and target is not test?"}:::d
  G -->|yes| H["sessionManager.abort()"]:::n
  G -->|no| I["run page cleanup"]:::n
  H --> I
  I --> J["setState currentPage and render page"]:::n
```

| Route | Renderer | Notes |
| :--- | :--- | :--- |
| `home` | `renderHomePage` | overview and start button |
| `setup` | `renderSetupPage` | participant form, device, task choice |
| `test` | inline container | the running task mounts into `.test-runner` |
| `results` | `renderResultsPage` | opened automatically on `SESSION_ENDED` |

Every page renderer may return a **cleanup function**. The router calls it before the next page is shown, so listeners and timers do not leak.

## 4. Logger

| Property | Value |
| :--- | :--- |
| Levels | `DEBUG`, `INFO`, `WARN`, `ERROR` |
| Level in development | `DEBUG` |
| Level in production build | `WARN` |
| Memory buffer | last 500 entries per logger |