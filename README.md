<p align="center">
  <img width="536" height="84" alt="COGNIRS" src="assets/cognirs-banner.svg" />
  <br>
  <em>Synchronous cognitive testing and real-time prefrontal blood oxygenation monitoring.</em>
</p>

<p align="center">
  <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript"><img src="https://img.shields.io/badge/JavaScript_ES2022-0d1117?style=flat-square&logo=javascript&logoColor=93c5fd" alt="JavaScript ES2022" /></a>
  <a href="https://vitejs.dev/"><img src="https://img.shields.io/badge/Vite-0d1117?style=flat-square&logo=vite&logoColor=93c5fd" alt="Vite" /></a>
  <a href="https://www.python.org/"><img src="https://img.shields.io/badge/Python-0d1117?style=flat-square&logo=python&logoColor=93c5fd" alt="Python" /></a>
  <a href="https://cortivision.com/"><img src="https://img.shields.io/badge/fNIRS-Cortivision_C20-0d1117?style=flat-square" alt="Cortivision C20" /></a>
</p>

**COGNIRS** is a browser-based cognitive testing platform paired with real-time **fNIRS** recording. It runs a battery of executive function tasks while streaming time-locked `HbO` and `HbR` concentration data from a Cortivision PHOTON Cap C20 or a built-in 50 Hz simulator.

> This project is still in development.

## Getting started

You need **Node.js 22+** and a Chromium-based browser (Chrome, Edge, or Brave).

1. Clone the repository and open the folder:
   ```bash
   git clone https://github.com/BinaryWiz4rd/cognirs.git
   cd cognirs
   ```
2. Install the dependencies:
   ```bash
   npm install
   ```
3. Start the dev server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser (Vite usually opens it automatically).

> **Linux USB serial note:** If you connect a device via WebSerial and get a permission error on `/dev/ttyUSB0` or `/dev/ttyACM0`, add your user to the serial group (`sudo usermod -aG dialout $USER` on Debian/Ubuntu, or `uucp` on Arch/Fedora) and log back in.

### Production build

To build and preview the static bundle locally:

```bash
npm run build
npm run preview
```

## Running a session

1. Open **New session** from the top bar or home screen.
2. Fill in the participant ID, age, and group (`Neurotypical control` or `ADHD`). Sex assigned at birth and notes are optional.
3. Under **fNIRS device**, pick an acquisition source and click **Connect**:
  - **Cortivision / LSL Bridge** - connects to `ws://127.0.0.1:5732` while `scripts/lsl_bridge.py` is running and the headset stream is active (see [LSL bridge setup](docs/hardware/lsl-bridge.md)).
  - **Without fNIRS device (Simulation)** - generates a synthetic 50 Hz, 8-channel `HbO`/`HbR` stream so you can run and test everything without hardware.
  - **WebSerial COM Port** - connects directly to a serial fNIRS device over USB.
4. Check the tasks you want to include in the battery and click **Begin session**.
5. When the battery finishes, the **Results** page shows per-task metrics and lets you download from the **Export** menu:
  - Behavioral trial data (`.csv`)
  - Timestamped `HbO`/`HbR` samples (`.csv`)
  - Task markers and session events (`.csv`)
  - Full session dump (`.json`)

## Included tasks

- **Attention & inhibition:** Stroop Color–Word, Go / No-Go, Continuous Performance Test (`CPT-AX`)
- **Working memory:** N-Back (`1-Back`, `2-Back`, `3-Back`), Digit Span (`Forward`, `Backward`)
- **Executive function:** Trail Making Test (`Part A`, `Part B`), Berg Card Sorting Test (`BCST-64`), Cued Task Switching (letter / number)

## Testing

```bash
npm test
pip install websockets pytest
pytest -v
```

## Documentation

The [docs](docs/README.md) folder is split by topic:

| Topic | Page |
| :--- | :--- |
| Architecture and session flow | [docs/architecture/overview.md](docs/architecture/overview.md) |
| LSL bridge, clock synchronization, binary packet format | [docs/hardware/lsl-bridge.md](docs/hardware/lsl-bridge.md), [docs/hardware/fnirs-pipeline.md](docs/hardware/fnirs-pipeline.md) |
| Tasks and their parameters | [docs/tasks/task-catalog.md](docs/tasks/task-catalog.md) |
| Metrics, grading and cut-offs | [docs/analysis/grading-and-cutoffs.md](docs/analysis/grading-and-cutoffs.md) |
| Export schemas | [docs/data/exports.md](docs/data/exports.md) |
| Sources | [docs/references.md](docs/references.md) |