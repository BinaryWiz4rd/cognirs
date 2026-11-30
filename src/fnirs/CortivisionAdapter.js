import { createLogger } from '../core/Logger.js';
import { ClockMapper }  from './ClockMapper.js';

const log = createLogger('CortivisionAdapter');

const DEFAULT_CONNECT_TIMEOUT_MS = 5000;

function toFiniteNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function toChannelIndex(value) {
    const parsed = toFiniteNumber(value);
    return parsed !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function emptyStats() {
    return { batches: 0, framesAccepted: 0, framesDropped: 0, malformedMessages: 0 };
}

export class CortivisionAdapter {
    constructor() {
        this._ws              = null;
        this._onData          = null;
        this._onError         = null;
        this._onClose         = null;
        this._isConnected     = false;
        this._url             = null;
        this._lastUrl         = null;
        this._connectTimeout  = null;
        this._pendingReject   = null;
        this._remoteSimulated = false;
        this._lastDataAt      = null;
        this._clock           = new ClockMapper();
        this._stats           = emptyStats();
    }

    get isConnected() { return this._isConnected; }
    get isSimulated() { return this._remoteSimulated; }
    get deviceUrl()   { return this._url; }
    get lastDataAt()  { return this._lastDataAt; }
    get stats()       { return { ...this._stats }; }

    get descriptor() {
        return {
            transport: 'websocket',
            url:       this._url ?? this._lastUrl,
            simulated: this._remoteSimulated,
        };
    }

    async connect({
        url = 'ws://127.0.0.1:5732',
        timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS,
        onData,
        onError,
        onClose,
    } = {}) {
        if (this._ws) {
            await this.disconnect();
        }

        this._onData          = onData;
        this._onError         = onError;
        this._onClose         = onClose;
        this._url             = url;
        this._lastUrl         = url;
        this._remoteSimulated = false;
        this._lastDataAt      = null;
        this._stats           = emptyStats();
        this._clock.reset();

        log.info(`Connecting to Cortivision real-time stream at ${url}...`);

        return new Promise((resolve, reject) => {
            let ws;
            let settled = false;

            const settleReject = (err) => {
                if (settled) return;
                settled = true;
                this._pendingReject = null;
                this._clearConnectTimeout();
                if (this._ws === ws) {
                    this._cleanup();
                }
                reject(err);
            };

            try {
                ws = new WebSocket(url);
                this._ws = ws;
            } catch (err) {
                log.error('Failed to instantiate Cortivision WebSocket client', err);
                this._cleanup();
                reject(err);
                return;
            }

            this._pendingReject = settleReject;

            this._connectTimeout = setTimeout(() => {
                log.error(`Cortivision connection timed out after ${timeoutMs} ms`);
                try { ws.close(); } catch { /* ignore */ }
                settleReject(new Error(`Connection timed out after ${timeoutMs} ms`));
            }, timeoutMs);

            ws.onopen = () => {
                if (this._ws !== ws || settled) return;
                settled = true;
                this._pendingReject = null;
                this._clearConnectTimeout();
                this._isConnected = true;
                log.info('Successfully connected to Cortivision stream channel');
                resolve({ success: true, url, simulated: false });
            };

            ws.onerror = (event) => {
                if (this._ws !== ws) return;
                log.error('Cortivision WebSocket stream error occurred', event);
                const streamErr = new Error('Cortivision data link error');

                if (!this._isConnected) {
                    settleReject(streamErr);
                } else {
                    this._onError?.(streamErr);
                }
            };

            ws.onclose = (event) => {
                if (this._ws !== ws) return;
                const wasConnected = this._isConnected;
                log.info(`Cortivision data connection closed (code=${event.code})`);
                this._clearConnectTimeout();
                this._cleanup();

                if (!wasConnected) {
                    settleReject(new Error(`WebSocket closed before opening (code=${event.code})`));
                } else {
                    this._onClose?.(event);
                }
            };

            ws.onmessage = (event) => {
                if (this._ws !== ws) return;
                this._processIncomingStream(event.data);
            };
        });
    }

    async disconnect() {
        this._clearConnectTimeout();
        const ws      = this._ws;
        const pending = this._pendingReject;
        this._pendingReject = null;
        this._cleanup();

        if (pending) {
            pending(new Error('Connection attempt cancelled'));
        }

        if (ws) {
            log.info('Disconnecting Cortivision stream active channel...');
            try {
                ws.close(1000, 'User initiated disconnect');
            } catch { /* ignore close errors */ }
        }
    }

    _extractItems(data) {
        if (Array.isArray(data)) return data;
        if (data && typeof data === 'object') {
            return Array.isArray(data.samples) ? data.samples : [data];
        }
        return [];
    }

    _processIncomingStream(rawData) {
        const batchReceivedAt = performance.now();

        let data;
        try {
            data = JSON.parse(rawData);
        } catch (err) {
            this._stats.malformedMessages++;
            log.debug('Skipping malformed stream message', err);
            return;
        }

        const rawItems = this._extractItems(data);

        let maxDeviceTs = -Infinity;
        for (const item of rawItems) {
            const ts = toFiniteNumber(item?.timestamp);
            if (ts !== null && ts > maxDeviceTs) maxDeviceTs = ts;
        }
        if (Number.isFinite(maxDeviceTs)) {
            this._clock.observe(maxDeviceTs, batchReceivedAt);
        }

        const samples = [];
        for (const item of rawItems) {
            const sample = this._normalizeFrame(item, batchReceivedAt);
            if (sample) {
                samples.push(sample);
            } else {
                this._stats.framesDropped++;
            }
        }

        this._stats.batches++;
        this._stats.framesAccepted += samples.length;

        if (samples.length === 0) return;

        this._lastDataAt = batchReceivedAt;

        try {
            this._onData?.(samples);
        } catch (err) {
            log.error('fNIRS data handler threw', err);
        }
    }

    _normalizeFrame(item, batchReceivedAt = performance.now()) {
        if (!item || typeof item !== 'object') return null;

        const rawHbo = item.hbo !== undefined ? item.hbo : item.oxy;
        const rawHbr = item.hbr !== undefined ? item.hbr : item.deoxy;

        const hbo     = toFiniteNumber(rawHbo);
        const hbr     = toFiniteNumber(rawHbr);
        const channel = toChannelIndex(item.channel ?? item.channelIndex);

        if (hbo === null || hbr === null || channel === null) return null;

        if (item.simulated === true) {
            this._remoteSimulated = true;
        }

        const rawTs      = toFiniteNumber(item.timestamp);
        const hasValidTs = rawTs !== null;

        return {
            timestamp:  hasValidTs ? +rawTs.toFixed(3) : Math.round(batchReceivedAt),
            receivedAt: this._clock.map(rawTs, batchReceivedAt),
            channel,
            hbo,
            hbr,
        };
    }

    _clearConnectTimeout() {
        if (this._connectTimeout) {
            clearTimeout(this._connectTimeout);
            this._connectTimeout = null;
        }
    }

    _cleanup() {
        this._clearConnectTimeout();
        this._ws          = null;
        this._isConnected = false;
        this._url         = null;
        this._clock.reset();
    }
}