/**
 * Hardware abstraction for WebSerial fNIRS devices with a built-in 50 Hz simulator.
 * Maps device timestamps to the monotonic performance.now() clock via ClockMapper.
 */

import { FNIRSParser }  from './FNIRSParser.js';
import { ClockMapper }  from './ClockMapper.js';
import { createLogger } from '../core/Logger.js';

const log = createLogger('FNIRSAdapter');

const SIM_SAMPLE_RATE_HZ = 50;
const SIM_INTERVAL_MS    = 1000 / SIM_SAMPLE_RATE_HZ;
const NUM_CHANNELS       = 8;

export class FNIRSAdapter {
    constructor() {
        this._port            = null;
        this._reader          = null;
        this._parser          = new FNIRSParser();
        this._onData          = null;
        this._onError         = null;
        this._onClose         = null;
        this._isConnected     = false;
        this._isSimulated     = false;
        this._simTimer        = null;
        this._simTime         = 0;
        this._readLoopPromise = null;
        this._clock           = new ClockMapper();
        this._lastDataAt      = null;
        this._baudRate        = null;
    }

    get isConnected() { return this._isConnected; }
    get isSimulated() { return this._isSimulated; }
    get lastDataAt()  { return this._lastDataAt; }

    get descriptor() {
        return {
            transport: this._isSimulated ? 'simulator' : 'webserial',
            baudRate:  this._baudRate,
            simulated: this._isSimulated,
        };
    }

    async connect({ baudRate = 115200, simulate = false, onData, onError, onClose } = {}) {
        if (this._isConnected || this._simTimer || this._port) {
            await this.disconnect();
        }

        this._onData     = onData;
        this._onError    = onError;
        this._onClose    = onClose;
        this._parser     = new FNIRSParser();
        this._baudRate   = simulate ? null : baudRate;
        this._lastDataAt = null;
        this._clock.reset();

        if (simulate) {
            return this._startSimulation();
        }

        if (!('serial' in navigator)) {
            const err = new Error('WebSerial API is not supported in this browser.');
            log.error(err.message);
            throw err;
        }

        try {
            this._port = await navigator.serial.requestPort();
            await this._port.open({ baudRate });

            this._isConnected     = true;
            this._isSimulated     = false;
            this._readLoopPromise = this._readLoop();

            log.info(`Connected to fNIRS device via WebSerial (baudRate=${baudRate})`);
            return { success: true, simulated: false };
        } catch (err) {
            this._port            = null;
            this._isConnected     = false;
            this._isSimulated     = false;
            this._baudRate        = null;
            this._readLoopPromise = null;
            log.error('WebSerial connection failed or was cancelled', err);
            throw err;
        }
    }

    async disconnect() {
        const wasConnected = this._isConnected;
        this._isConnected  = false;
        this._isSimulated  = false;

        if (this._simTimer) {
            clearInterval(this._simTimer);
            this._simTimer = null;
        }

        const reader = this._reader;
        const loop   = this._readLoopPromise;
        this._readLoopPromise = null;

        if (reader) {
            try { await reader.cancel(); } catch { /* ignore cancellation errors */ }
        }
        if (loop) {
            try { await loop; } catch { /* ignore loop errors */ }
        }

        if (this._port) {
            try { await this._port.close(); } catch { /* ignore port close errors */ }
            this._port = null;
        }

        this._simTime    = 0;
        this._baudRate   = null;
        this._lastDataAt = null;
        this._parser     = new FNIRSParser();
        this._clock.reset();

        if (wasConnected) {
            log.info('fNIRS adapter disconnected');
        }
    }

    async _readLoop() {
        if (!this._port?.readable) return;

        this._reader = this._port.readable.getReader();

        try {
            while (this._isConnected) {
                const { value, done } = await this._reader.read();
                if (done) break;
                if (!value || value.byteLength === 0) continue;

                const receivedAt = performance.now();
                const parsed     = this._parser.feed(value);
                if (parsed.length === 0) continue;

                let maxDeviceTs = -Infinity;
                for (const sample of parsed) {
                    if (sample.timestamp > maxDeviceTs) maxDeviceTs = sample.timestamp;
                }
                this._clock.observe(maxDeviceTs, receivedAt);

                const samples = parsed.map(sample => ({
                    ...sample,
                    receivedAt: this._clock.map(sample.timestamp, receivedAt),
                }));

                this._lastDataAt = receivedAt;
                try {
                    this._onData?.(samples);
                } catch (handlerErr) {
                    log.error('fNIRS data handler threw', handlerErr);
                }
            }
        } catch (err) {
            if (this._isConnected) {
                log.error('WebSerial stream read error', err);
                this._onError?.(err);
            }
        } finally {
            try { this._reader?.releaseLock(); } catch { /* ignore */ }
            this._reader = null;

            if (this._isConnected) {
                this._isConnected = false;
                this._onClose?.({ code: 1006, reason: 'WebSerial stream closed unexpectedly' });
            }
        }
    }

    _startSimulation() {
        this._isConnected = true;
        this._isSimulated = true;
        this._simTime     = 0;

        this._simTimer = setInterval(() => {
            if (!this._isConnected) return;
            const samples = this._generateSimSamples();
            this._lastDataAt = samples[0]?.receivedAt ?? performance.now();
            try {
                this._onData?.(samples);
            } catch (handlerErr) {
                log.error('fNIRS data handler threw', handlerErr);
            }
        }, SIM_INTERVAL_MS);

        log.info('fNIRS 50 Hz simulation stream started');
        return { success: true, simulated: true };
    }

    _generateSimSamples() {
        const t          = this._simTime / 1000;
        const receivedAt = performance.now();

        const samples = Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
            timestamp:  this._simTime,
            receivedAt,
            channel:    ch,
            hbo:        0.5 + 0.15 * Math.sin(2 * Math.PI * 0.1 * t + ch * 0.4) + (Math.random() - 0.5) * 0.05,
            hbr:        0.3 - 0.10 * Math.sin(2 * Math.PI * 0.1 * t + ch * 0.4) + (Math.random() - 0.5) * 0.03,
        }));

        this._simTime += SIM_INTERVAL_MS;
        return samples;
    }
}