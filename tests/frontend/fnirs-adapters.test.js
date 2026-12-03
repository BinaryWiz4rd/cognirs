// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ClockMapper } from '../../src/fnirs/ClockMapper.js';
import { CortivisionAdapter } from '../../src/fnirs/CortivisionAdapter.js';
import { FNIRSAdapter } from '../../src/fnirs/FNIRSAdapter.js';

class FakeWebSocket {
    static last = null;
    constructor(url) {
        this.url = url;
        this.closed = false;
        FakeWebSocket.last = this;
    }
    close() { this.closed = true; }
    open() { this.onopen?.(); }
    emit(payload) { this.onmessage?.({ data: typeof payload === 'string' ? payload : JSON.stringify(payload) }); }
}

describe('ClockMapper', () => {
    it('anchors to the lowest-latency batch and never maps into the future', () => {
        const clock = new ClockMapper();
        clock.observe(1000, 5040);
        clock.observe(1100, 5110);
        clock.observe(1200, 5290);
        expect(clock.offset).toBe(4010);
        expect(clock.map(1200, 5290)).toBeLessThanOrEqual(5290);
        expect(clock.map(1200, 5290)).toBe(5210);
    });

    it('preserves monotonic output and ignores one-off latency spikes', () => {
        const clock = new ClockMapper();
        clock.observe(0, 100);
        clock.observe(20, 120);
        clock.observe(40, 5000);
        expect(clock.offset).toBe(100);
        const a = clock.map(40, 5000);
        const b = clock.map(30, 5000);
        expect(b).toBeGreaterThanOrEqual(a);
    });

    it('re-anchors after a sustained device clock reset', () => {
        const clock = new ClockMapper({ stableBatches: 3 });
        clock.observe(100000, 100010);
        for (let i = 0; i < 3; i++) clock.observe(i * 10, 100100 + i * 10);
        expect(clock.offset).toBeGreaterThan(90000);
    });
});

describe('CortivisionAdapter', () => {
    let adapter;

    beforeEach(() => {
        globalThis.WebSocket = FakeWebSocket;
        adapter = new CortivisionAdapter();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('rejects a pending connect() when disconnect() is called mid-handshake', async () => {
        const pending = adapter.connect({ url: 'ws://x', onData() {} });
        const outcome = pending.then(() => 'resolved', (err) => err.message);
        await adapter.disconnect();
        FakeWebSocket.last.open();
        expect(await outcome).toBe('Connection attempt cancelled');
        expect(adapter.isConnected).toBe(false);
    });

    it('counts dropped frames and malformed messages instead of silently ignoring them', async () => {
        const received = [];
        const connecting = adapter.connect({ url: 'ws://x', onData: (s) => received.push(...s) });
        FakeWebSocket.last.open();
        await connecting;

        FakeWebSocket.last.emit([
            { timestamp: 10, channel: 0, hbo: 0.1, hbr: 0.2 },
            { timestamp: 10, hbo: 0.1, hbr: 0.2 },
            { timestamp: 10, channel: 1, hbo: '', hbr: 0.2 },
            { timestamp: 10, channel: 'S1-D1', hbo: 0.1, hbr: 0.2 },
            { timestamp: 10, channel: 2, hbo: [1], hbr: 0.2 },
        ]);
        FakeWebSocket.last.emit('not json');

        expect(received).toHaveLength(1);
        expect(adapter.stats).toEqual({ batches: 1, framesAccepted: 1, framesDropped: 4, malformedMessages: 1 });
        expect(adapter.lastDataAt).not.toBeNull();
    });

    it('flags streams that declare themselves simulated', async () => {
        const connecting = adapter.connect({ url: 'ws://x', onData() {} });
        FakeWebSocket.last.open();
        await connecting;
        expect(adapter.isSimulated).toBe(false);
        FakeWebSocket.last.emit([{ timestamp: 1, channel: 0, hbo: 1, hbr: 1, simulated: true }]);
        expect(adapter.isSimulated).toBe(true);
        expect(adapter.descriptor).toMatchObject({ transport: 'websocket', url: 'ws://x', simulated: true });
    });

    it('keeps delivering data when the data handler throws', async () => {
        const connecting = adapter.connect({
            url: 'ws://x',
            onData: () => { throw new Error('boom'); },
        });
        FakeWebSocket.last.open();
        await connecting;
        expect(() => FakeWebSocket.last.emit([{ timestamp: 1, channel: 0, hbo: 1, hbr: 1 }])).not.toThrow();
    });
});

describe('FNIRSAdapter serial teardown', () => {
    it('awaits the read loop before closing the port', async () => {
        const order = [];
        let resolveRead;
        const reader = {
            read: () => new Promise((resolve) => { resolveRead = resolve; }),
            cancel: async () => { order.push('cancel'); resolveRead({ done: true }); },
            releaseLock: () => { order.push('release'); },
        };
        const port = {
            readable: { getReader: () => reader },
            open: async () => {},
            close: async () => { order.push('close'); },
        };
        Object.defineProperty(globalThis.navigator, 'serial', {
            value: { requestPort: async () => port },
            configurable: true,
        });

        const adapter = new FNIRSAdapter();
        await adapter.connect({ onData() {} });
        await adapter.disconnect();

        expect(order).toEqual(['cancel', 'release', 'close']);
    });
});
