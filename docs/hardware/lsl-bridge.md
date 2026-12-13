# LSL-to-WebSocket bridge

Browsers cannot open Lab Streaming Layer (LSL) sockets because `liblsl` is a native library. The script `scripts/lsl_bridge.py` solves this. It reads the concentration stream of **CortiView 2** (Cortivision PHOTON Cap C20) and sends it to the browser as JSON over a local WebSocket.

## 1. Where the bridge sits

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
flowchart LR
  classDef a fill:#161b22,stroke:#4a7fd4,stroke-width:1.5px,color:#bae6fd
  classDef b fill:#0d1117,stroke:#93c5fd,stroke-width:1.5px,color:#e6edf3

  C["C20 cap"]:::a -->|BT / Wi-Fi| V["CortiView 2"]:::a
  V -->|LSL stream type NIRS| I["pylsl inlet"]:::b
  I --> P["parse_channel_layout<br/>build_sample_frames"]:::b
  P --> W["WebSocket server<br/>127.0.0.1:5732"]:::b
  W -->|JSON frames| B["Browser: CortivisionAdapter"]:::a
```

## 2. Start the bridge

Python 3.10 to 3.12 has prebuilt `pylsl` wheels.

```bash
python3 -m venv .venv && source .venv/bin/activate     # Windows: py -3.12 -m venv .venv
python -m pip install -r scripts/requirements.txt
python scripts/lsl_bridge.py
```

| Dependency | Version | Purpose |
| :--- | :--- | :--- |
| `pylsl` | `>= 1.16.2` | read the LSL stream |
| `websockets` | `>= 12.0` | serve the WebSocket |

Then choose **Cortivision / LSL Bridge** on the Setup page and press **Connect**.

## 3. Command-line options

| Flag | Default | Meaning |
| :--- | :--- | :--- |
| `--host` | `127.0.0.1` | WebSocket bind address |
| `--port` | `5732` | WebSocket port |
| `--stream-name` | none | exact LSL stream name; if absent, search by type, then by name (`corti`, `fnirs`, `nirs`, `photon`) |
| `--stream-type` | `NIRS` | LSL stream type |
| `--origin` | `localhost:3000`, `localhost:4173` | allowed browser `Origin` (repeat the flag to add more) |
| `--simulate` | off | send synthetic 50 Hz, 8-channel frames without hardware |

## 4. Frame format

Each WebSocket message is a JSON **array** of frames, one per channel.

| Field | Type | Meaning |
| :--- | :--- | :--- |
| `timestamp` | number | device time in ms |
| `channel` | integer | channel index, 0 to N-1 |
| `hbo` | number | oxygenated haemoglobin change |
| `hbr` | number | deoxygenated haemoglobin change |
| `simulated` | boolean | present and `true` only with `--simulate` |

A channel is sent only when **both** `hbo` and `hbr` are present and finite.

## 5. Behaviour

| Topic | Rule |
| :--- | :--- |
| Channel layout | `parse_channel_layout()` reads the LSL XML description and pairs `HbO` / `HbR` into channels; without metadata, interleaved pairs are assumed |
| Polling | the inlet is read about every 10 ms |
| Time correction | `proc_clocksync`, `proc_dejitter`, `proc_monotonize`; the LSL clock is tied to Unix time once at start, so later OS clock changes do not move the recording |
| Bad values | `NaN` and `Inf` are dropped |
| Missing stream | search again every 2 s; a lost stream is retried after 1 s |
| Slow clients | a client that does not accept data within 1 s is closed, so one frozen tab cannot block others |
| Origin check | a browser `Origin` not on the list gets HTTP 403, so another web page cannot read the physiological stream |
| Remote use | a bridge on another computer needs `--host 0.0.0.0` and a matching `--origin` |

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#0d1117', 'primaryTextColor': '#e6edf3', 'primaryBorderColor': '#93c5fd', 'lineColor': '#93c5fd', 'secondaryColor': '#161b22', 'tertiaryColor': '#0d1117', 'textColor': '#bae6fd', 'edgeLabelBackground': '#0d1117', 'actorBkg': '#0d1117', 'actorBorder': '#93c5fd', 'actorTextColor': '#e6edf3', 'signalColor': '#93c5fd', 'signalTextColor': '#bae6fd', 'noteBkgColor': '#161b22', 'noteTextColor': '#bae6fd', 'noteBorderColor': '#4a7fd4', 'labelBoxBkgColor': '#161b22', 'labelTextColor': '#bae6fd', 'fontFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'}}}%%
stateDiagram-v2
  [*] --> Searching
  Searching --> Streaming: stream found
  Searching --> Searching: not found, retry 2 s
  Streaming --> Searching: stream lost, retry 1 s
  Streaming --> Streaming: pull chunk, broadcast
```

## 6. Simulation mode

`--simulate` creates a clean test signal for 8 channels (per channel `ch`, time `t` in seconds):

$$
\mathrm{HbO}(t) = 0.50 + 0.15\,\sin(2\pi \cdot 0.1\,t + 0.4\,ch), \qquad
\mathrm{HbR}(t) = 0.30 - 0.10\,\sin(2\pi \cdot 0.1\,t + 0.4\,ch)
$$

| Parameter | Value |
| :--- | :--- |
| Sample rate | 50 Hz |
| Channels | 8 |
| Wave frequency | 0.1 Hz |
| Flag in each frame | `"simulated": true` |

The browser marks the whole recording as simulated when it sees this flag, and exported files get the `_SIMULATED` suffix (see [exports.md](../data/exports.md)).