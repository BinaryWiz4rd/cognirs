"""
LSL-to-WebSocket bridge for Cortivision PHOTON Cap / CortiView.

Resolves an active fNIRS LSL concentration stream (HbO / HbR), normalizes
channel frames into JSON, and broadcasts them to the COGNIRS web dashboard
over WebSocket (default: ws://127.0.0.1:5732).
"""

import argparse
import asyncio
import json
import logging
import math
import time
from typing import Any

import websockets

logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] [LSLBridge] [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("LSLBridge")

SEND_TIMEOUT_S = 1.0
DEFAULT_ORIGINS: list[str | None] = [
    None,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]

_last_drop_warning_mono = 0.0


def parse_channel_layout(info: Any) -> list[tuple[int, int, str]]:
    """
    Extracts (raw_index, logical_channel, chromophore) mappings from LSL XML metadata.
    Falls back to interleaved [HbO_0, HbR_0, HbO_1, HbR_1, ...] pairs when labels
    are absent.
    """
    n_channels = info.channel_count()
    mappings: list[tuple[int, int, str]] = []

    try:
        channels_node = info.desc().child("channels")
        ch_node = channels_node.child("channel")
        raw_idx = 0
        hbo_count = 0
        hbr_count = 0

        while not ch_node.empty():
            label = (ch_node.child_value("label") or "").lower()
            ch_type = (ch_node.child_value("type") or "").lower()
            descriptor = f"{label} {ch_type}"

            if "hbr" in descriptor or "deoxy" in descriptor:
                mappings.append((raw_idx, hbr_count, "hbr"))
                hbr_count += 1
            elif "hbo" in descriptor or "oxy" in descriptor:
                mappings.append((raw_idx, hbo_count, "hbo"))
                hbo_count += 1

            raw_idx += 1
            ch_node = ch_node.next_sibling("channel")
    except Exception as exc:
        log.debug("Could not parse XML channel descriptors: %s", exc)
        mappings = []

    if mappings:
        return mappings

    pair_count = n_channels // 2
    fallback: list[tuple[int, int, str]] = []
    for ch_idx in range(pair_count):
        fallback.append((ch_idx * 2, ch_idx, "hbo"))
        fallback.append((ch_idx * 2 + 1, ch_idx, "hbr"))
    return fallback


def build_sample_frames(
    raw_vector: list[float],
    device_timestamp_ms: int | float,
    layout: list[tuple[int, int, str]],
) -> list[dict[str, Any]]:
    """Converts a raw LSL float vector into normalized COGNIRS channel objects."""
    global _last_drop_warning_mono
    grouped: dict[int, dict[str, Any]] = {}

    for raw_idx, logical_ch, chromophore in layout:
        if raw_idx >= len(raw_vector):
            continue
        val = float(raw_vector[raw_idx])
        if not math.isfinite(val):
            continue
        entry = grouped.setdefault(
            logical_ch,
            {
                "timestamp": device_timestamp_ms,
                "channel": logical_ch,
                "hbo": None,
                "hbr": None,
            },
        )
        entry[chromophore] = val

    complete: list[dict[str, Any]] = []
    dropped_channels: list[int] = []

    for ch_idx, frame in sorted(grouped.items()):
        if frame["hbo"] is not None and frame["hbr"] is not None:
            complete.append(frame)
        else:
            dropped_channels.append(ch_idx)

    if dropped_channels:
        now = time.monotonic()
        if now - _last_drop_warning_mono >= 5.0:
            _last_drop_warning_mono = now
            log.warning(
                "Dropped incomplete or non-finite HbO/HbR pairs on logical channels: %s",
                dropped_channels,
            )

    return complete


class LSLWebSocketBridge:
    def __init__(
        self,
        host: str = "127.0.0.1",
        port: int = 5732,
        stream_name: str | None = None,
        stream_type: str = "NIRS",
        simulate: bool = False,
        origins: list[str | None] | None = None,
    ) -> None:
        self.origins = list(origins) if origins is not None else list(DEFAULT_ORIGINS)
        self.host = host
        self.port = port
        self.stream_name = stream_name
        self.stream_type = stream_type
        self.simulate = simulate
        self.clients: set[Any] = set()

    async def handle_client(self, websocket: Any, *_: Any) -> None:
        self.clients.add(websocket)
        remote = getattr(websocket, "remote_address", "unknown")
        log.info("Browser client connected (%s) — active clients: %d", remote, len(self.clients))
        try:
            async for message in websocket:
                log.debug("Received client message: %s", message)
        except websockets.ConnectionClosed:
            pass
        finally:
            self.clients.discard(websocket)
            log.info("Browser client disconnected (%s) — active clients: %d", remote, len(self.clients))

    async def _send(self, ws: Any, serialized: str) -> bool:
        try:
            await asyncio.wait_for(ws.send(serialized), timeout=SEND_TIMEOUT_S)
            return True
        except Exception:
            return False

    async def _drop_client(self, ws: Any) -> None:
        self.clients.discard(ws)
        try:
            await asyncio.wait_for(ws.close(), timeout=SEND_TIMEOUT_S)
        except Exception:
            pass

    async def broadcast(self, payload: list[dict[str, Any]]) -> None:
        if not self.clients or not payload:
            return
        serialized = json.dumps(payload)
        targets = list(self.clients)
        delivered = await asyncio.gather(*(self._send(ws, serialized) for ws in targets))
        for ws, ok in zip(targets, delivered):
            if not ok:
                await self._drop_client(ws)

    async def _run_simulator_loop(self) -> None:
        log.info("Running built-in 50 Hz LSL bridge simulator (8 channels)...")
        sample_rate_hz = 50.0
        dt = 1.0 / sample_rate_hz
        t = 0.0
        start_mono = time.perf_counter()

        while True:
            ts_ms = round((time.perf_counter() - start_mono) * 1000, 3)
            frames = [
                {
                    "timestamp": ts_ms,
                    "channel": ch,
                    "hbo": round(0.50 + 0.15 * math.sin(2 * math.pi * 0.1 * t + ch * 0.4), 6),
                    "hbr": round(0.30 - 0.10 * math.sin(2 * math.pi * 0.1 * t + ch * 0.4), 6),
                    "simulated": True,
                }
                for ch in range(8)
            ]
            await self.broadcast(frames)
            t += dt
            await asyncio.sleep(dt)

    def _resolve_inlet(self) -> tuple[Any, list[tuple[int, int, str]]]:
        from pylsl import (
            StreamInlet,
            proc_clocksync,
            proc_dejitter,
            proc_monotonize,
            resolve_byprop,
            resolve_streams,
        )

        if self.stream_name:
            log.info("Searching for LSL stream with name='%s'...", self.stream_name)
            streams = resolve_byprop("name", self.stream_name, timeout=2.0)
        else:
            log.info("Searching for LSL stream with type='%s'...", self.stream_type)
            streams = resolve_byprop("type", self.stream_type, timeout=2.0)
            if not streams:
                all_streams = resolve_streams(wait_time=1.5)
                streams = [
                    s
                    for s in all_streams
                    if any(
                        token in (s.name() or "").lower()
                        for token in ("corti", "fnirs", "nirs", "photon")
                    )
                ]

        if not streams:
            return None, []

        target = streams[0]
        inlet = StreamInlet(
            target,
            max_buflen=60,
            processing_flags=proc_clocksync | proc_dejitter | proc_monotonize,
        )
        info = inlet.info()
        layout = parse_channel_layout(info)
        log.info(
            "Connected to LSL stream '%s' (type=%s, raw_channels=%d, mapped_pairs=%d, srate=%.1f Hz)",
            info.name(),
            info.type(),
            info.channel_count(),
            len(layout) // 2,
            info.nominal_srate(),
        )
        return inlet, layout

    async def _run_lsl_loop(self) -> None:
        from pylsl import local_clock

        inlet = None
        layout: list[tuple[int, int, str]] = []
        clock_offset_s = time.time() - local_clock()

        while True:
            if inlet is None:
                inlet, layout = await asyncio.to_thread(self._resolve_inlet)
                if inlet is None:
                    log.warning(
                        "No Cortivision/fNIRS LSL stream found. Ensure CortiView LSL streaming is enabled. Retrying in 2s..."
                    )
                    await asyncio.sleep(2.0)
                    continue

            try:
                samples, timestamps = inlet.pull_chunk(timeout=0.0)
                if timestamps:
                    batch: list[dict[str, Any]] = []
                    for vec, lsl_ts in zip(samples, timestamps):
                        ts_ms = round((lsl_ts + clock_offset_s) * 1000, 3)
                        batch.extend(build_sample_frames(vec, ts_ms, layout))
                    await self.broadcast(batch)
                await asyncio.sleep(0.01)
            except Exception as exc:
                log.error("LSL stream interrupted (%s). Reconnecting...", exc)
                try:
                    inlet.close_stream()
                except Exception:
                    pass
                inlet = None
                layout = []
                await asyncio.sleep(1.0)

    async def start(self) -> None:
        log.info("Starting WebSocket server on ws://%s:%d", self.host, self.port)
        async with websockets.serve(
            self.handle_client,
            self.host,
            self.port,
            origins=self.origins,
        ):
            if self.simulate:
                await self._run_simulator_loop()
            else:
                await self._run_lsl_loop()


def main() -> None:
    parser = argparse.ArgumentParser(description="Cortivision LSL to WebSocket bridge for COGNIRS")
    parser.add_argument("--host", default="127.0.0.1", help="WebSocket bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=5732, help="WebSocket port (default: 5732)")
    parser.add_argument("--stream-name", default=None, help="Exact LSL stream name to connect to")
    parser.add_argument("--stream-type", default="NIRS", help="LSL stream type to resolve (default: NIRS)")
    parser.add_argument(
        "--simulate",
        action="store_true",
        help="Stream synthetic 50 Hz HbO/HbR frames over WebSocket without hardware",
    )
    parser.add_argument(
        "--origin",
        action="append",
        default=None,
        help="Allowed browser Origin (repeatable). Defaults to the Vite dev and preview servers on localhost.",
    )
    args = parser.parse_args()

    bridge = LSLWebSocketBridge(
        host=args.host,
        port=args.port,
        stream_name=args.stream_name,
        stream_type=args.stream_type,
        simulate=args.simulate,
        origins=[None, *args.origin] if args.origin else None,
    )

    try:
        asyncio.run(bridge.start())
    except KeyboardInterrupt:
        log.info("Bridge stopped by user.")


if __name__ == "__main__":
    main()