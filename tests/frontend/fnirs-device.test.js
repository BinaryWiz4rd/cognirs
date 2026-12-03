// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FNIRSDevice } from '../../src/fnirs/FNIRSDevice.js';
import { FNIRSRecorder } from '../../src/fnirs/FNIRSRecorder.js';
import { eventBus, EVENTS } from '../../src/core/EventBus.js';
import { stateManager } from '../../src/core/StateManager.js';

class FakeWebSocket {
    static last = null;
    constructor(url) { this.url = url; FakeWebSocket.last = this; }
    close() {}
    open() { this.onopen?.(); }
    emit(payload) { this.onmessage?.({ data: JSON.stringify(payload) }); }
}

function frame(ts, ch = 0, extra = {}) {
    return { timestamp: ts, channel: ch, hbo: 0.5, hbr: 0.3, ...extra };
}

describe('FNIRSRecorder', () => {
    it('does not embed full result arrays in TEST_END markers', () => {
        const rec = new FNIRSRecorder();
        rec.start();
        eventBus.emit(EVENTS.TEST_ENDED, { testId: 'x', results: [{ a: 1 }, { a: 2 }] });
        eventBus.emit(EVENTS.TEST_TRIAL_END, { testId: 'x', result: { correct: true, response: [1, 2, 3], trialIndex: 4 } });
        rec.stop();
        const [end, trial] = rec.getRecording().markers;
        expect(end.payload).toEqual({ testId: 'x', trialCount: 2 });
        expect(trial.payload).toEqual({ testId: 'x', correct: true, trialIndex: 4 });
    });

    it('detects acquisition gaps and per-channel counts', () => {
        const rec = new FNIRSRecorder();
        rec.start({ mode: 'cortivision' });
        const base = performance.now();
        rec.ingest([{ channel: 0, hbo: 1, hbr: 1, receivedAt: base + 10 }]);
        rec.ingest([{ channel: 0, hbo: 1, hbr: 1, receivedAt: base + 1710 }]);
        rec.stop();
        const q = rec.getRecording().quality;
        expect(q.gapCount).toBe(1);
        expect(q.maxGapMs).toBeGreaterThan(1600);
        expect(q.channelCounts).toEqual({ 0: 2 });
    });

    it('accepts very large batches without argument-spread limits', () => {
        const rec = new FNIRSRecorder();
        rec.start();
        const big = Array.from({ length: 300000 }, (_, i) => ({ channel: i % 8, hbo: 1, hbr: 1, receivedAt: performance.now() }));
        expect(() => rec.ingest(big)).not.toThrow();
        expect(rec.sampleCount).toBe(300000);
        rec.stop();
    });
});

describe('FNIRSDevice', () => {
    let clock;
    let device;

    beforeEach(() => {
        vi.useFakeTimers();
        globalThis.WebSocket = FakeWebSocket;
        stateManager.reset();
        clock  = 0;
        device = new FNIRSDevice({ now: () => clock, stallThresholdMs: 2000, watchdogMs: 500 });
        device.setMode('cortivision');
    });

    afterEach(async () => {
        await device.disconnect();
        vi.useRealTimers();
    });

    async function connectDevice() {
        const p = device.connect({ url: 'ws://x' });
        FakeWebSocket.last.open();
        await p;
    }

    it('stamps simulator provenance into the recording', async () => {
        device.setMode('simulator');
        const p = device.connect({});
        await vi.advanceTimersByTimeAsync(100);
        await p;
        device.startRecording();
        await vi.advanceTimersByTimeAsync(200);
        const rec = device.stopRecording();
        expect(rec.source.simulated).toBe(true);
        expect(rec.source.mode).toBe('simulator');
        expect(rec.samples.length).toBeGreaterThan(0);
    });

    it('stamps bridge-declared simulation even in cortivision mode', async () => {
        await connectDevice();
        device.startRecording();
        FakeWebSocket.last.emit([frame(1, 0, { simulated: true })]);
        const rec = device.stopRecording();
        expect(rec.source).toMatchObject({ mode: 'cortivision', simulated: true, transport: 'websocket', url: 'ws://x' });
    });

    it('marks real hardware recordings as not simulated and reports adapter drop counts', async () => {
        await connectDevice();
        device.startRecording();
        FakeWebSocket.last.emit([frame(1), { timestamp: 1, hbo: 1, hbr: 1 }]);
        const rec = device.stopRecording();
        expect(rec.source.simulated).toBe(false);
        expect(rec.quality.adapter).toMatchObject({ framesAccepted: 1, framesDropped: 1 });
    });

    it('does not report "recording" status when no device is connected', () => {
        device.startRecording();
        expect(stateManager.getState().fnirsStatus).not.toBe('recording');
        expect(device.recorder.getRecording().source.connectedAtStart).toBe(false);
        device.stopRecording();
    });

    it('raises signal-lost and signal-restored when a connected stream goes silent', async () => {
        await connectDevice();
        device.startRecording();
        const lost = vi.fn();
        const restored = vi.fn();
        const offA = eventBus.on(EVENTS.FNIRS_SIGNAL_LOST, lost);
        const offB = eventBus.on(EVENTS.FNIRS_SIGNAL_RESTORED, restored);

        FakeWebSocket.last.emit([frame(1)]);
        clock = 1500;
        await vi.advanceTimersByTimeAsync(500);
        expect(lost).not.toHaveBeenCalled();

        clock = 4000;
        await vi.advanceTimersByTimeAsync(500);
        expect(lost).toHaveBeenCalledTimes(1);
        expect(device.getSignalHealth()).toMatchObject({ connected: true, streaming: false, stalled: true });

        FakeWebSocket.last.emit([frame(2)]);
        expect(restored).toHaveBeenCalledTimes(1);
        const types = device.stopRecording().markers.map((m) => m.payload.label);
        expect(types).toEqual(['SIGNAL_LOST', 'SIGNAL_RESTORED']);
        offA(); offB();
    });

    it('alerts when a connection never delivers a single sample', async () => {
        await connectDevice();
        const lost = vi.fn();
        const off = eventBus.on(EVENTS.FNIRS_SIGNAL_LOST, lost);
        clock = 3000;
        await vi.advanceTimersByTimeAsync(500);
        expect(lost).toHaveBeenCalledTimes(1);
        off();
    });

    it('rejects a pending connect() cleanly when disconnect() is called, without flipping to error state', async () => {
        const pending = device.connect({ url: 'ws://x' });
        const outcome = pending.then(() => 'resolved', (e) => e.name);
        await device.disconnect();
        FakeWebSocket.last.open();
        expect(await outcome).toBe('ConnectionCancelledError');
        expect(device.isConnected).toBe(false);
        expect(stateManager.getState().fnirsStatus).toBe('disconnected');
    });

    it('returns the in-flight attempt for duplicate connect() calls', async () => {
        const a = device.connect({ url: 'ws://x' });
        const b = device.connect({ url: 'ws://x' });
        expect(b).toBe(a);
        FakeWebSocket.last.open();
        await a;
    });
});
