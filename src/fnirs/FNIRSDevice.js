import { FNIRSAdapter }       from './FNIRSAdapter.js';
import { CortivisionAdapter } from './CortivisionAdapter.js';
import { FNIRSRecorder }      from './FNIRSRecorder.js';
import { eventBus, EVENTS }   from '../core/EventBus.js';
import { stateManager }       from '../core/StateManager.js';
import { createLogger }       from '../core/Logger.js';

const log = createLogger('FNIRSDevice');

const DEFAULT_STALL_THRESHOLD_MS = 2000;
const WATCHDOG_INTERVAL_MS       = 500;

function cancelledError() {
    const err = new Error('Connection attempt cancelled');
    err.name = 'ConnectionCancelledError';
    return err;
}

function statsDelta(current, baseline) {
    if (!current) return null;
    const out = {};
    for (const [key, value] of Object.entries(current)) {
        out[key] = typeof value === 'number' ? value - (baseline?.[key] ?? 0) : value;
    }
    return out;
}

export class FNIRSDevice {
    constructor({
        now              = () => performance.now(),
        stallThresholdMs = DEFAULT_STALL_THRESHOLD_MS,
        watchdogMs       = WATCHDOG_INTERVAL_MS,
    } = {}) {
        this._serialAdapter      = new FNIRSAdapter();
        this._cortivisionAdapter = new CortivisionAdapter();
        this._activeAdapter      = this._cortivisionAdapter;
        this._mode               = 'cortivision';

        this._recorder           = new FNIRSRecorder();
        this._connected          = false;
        this._connecting         = false;
        this._connectPromise     = null;
        this._attemptId          = 0;

        this._now                = now;
        this._stallThresholdMs   = stallThresholdMs;
        this._watchdogMs         = watchdogMs;
        this._watchdogTimer      = null;
        this._lastDataAt         = null;
        this._connectedAt        = null;
        this._stalled            = false;
        this._statsAtStart       = null;
    }

    get recorder()    { return this._recorder; }
    get isConnected() { return this._connected; }
    get isSimulated() { return this._mode === 'simulator' || Boolean(this._activeAdapter.isSimulated); }
    get activeMode()  { return this._mode; }
    get deviceUrl()   { return this._activeAdapter.deviceUrl ?? null; }
    get isStalled()   { return this._stalled; }

    setMode(mode) {
        if (this._connected || this._connecting) {
            throw new Error('Cannot switch fNIRS protocol while a connection is active or connecting.');
        }

        if (mode === 'cortivision') {
            this._mode          = 'cortivision';
            this._activeAdapter = this._cortivisionAdapter;
        } else if (mode === 'simulator') {
            this._mode          = 'simulator';
            this._activeAdapter = this._serialAdapter;
        } else if (mode === 'serial') {
            this._mode          = 'serial';
            this._activeAdapter = this._serialAdapter;
        } else {
            throw new Error(`Unsupported fNIRS acquisition mode: "${mode}"`);
        }

        stateManager.setState({ fnirsMode: this._mode });
        log.info(`Configured fNIRS transport: ${this._mode}`);
    }

    getSignalHealth() {
        const ageMs = this._lastDataAt === null ? null : this._now() - this._lastDataAt;
        return {
            connected:     this._connected,
            simulated:     this.isSimulated,
            streaming:     this._connected && ageMs !== null && ageMs <= this._stallThresholdMs,
            stalled:       this._stalled,
            lastDataAgeMs: ageMs,
            adapterStats:  this._activeAdapter.stats ?? null,
        };
    }

    connect(options = {}) {
        if (this._connecting) {
            log.warn('Connection attempt already in progress - returning pending attempt');
            return this._connectPromise;
        }
        if (this._connected) {
            log.info('fNIRS device already connected');
            return Promise.resolve({ simulated: this.isSimulated, mode: this._mode, url: this.deviceUrl });
        }

        this._connectPromise = this._doConnect(options).finally(() => {
            this._connectPromise = null;
        });
        return this._connectPromise;
    }

    async _doConnect(options) {
        const state    = stateManager.getState();
        const url      = options.url ?? state.fnirsUrl ?? 'ws://127.0.0.1:5732';
        const simulate = options.simulate ?? (this._mode === 'simulator');

        if (this._mode === 'cortivision') {
            stateManager.setState({ fnirsUrl: url });
        }

        const attempt    = ++this._attemptId;
        this._connecting = true;
        stateManager.setState({ fnirsStatus: 'connecting' });
        log.info(`Connecting via [${this._mode}] protocol...`);

        try {
            const result = await this._activeAdapter.connect({
                ...options,
                url,
                simulate,
                onData:  (samples) => this._onData(samples),
                onError: (err)     => this._onError(err),
                onClose: (event)   => this._onClose(event),
            });

            if (attempt !== this._attemptId) {
                await this._activeAdapter.disconnect();
                throw cancelledError();
            }

            this._connecting  = false;
            this._connected   = true;
            this._stalled     = false;
            this._lastDataAt  = null;
            this._connectedAt = this._now();
            this._startWatchdog();

            if (this._recorder.isActive) {
                this._recorder.addManualMarker('STREAM_RECONNECTED');
                stateManager.setState({ fnirsStatus: 'recording' });
            } else {
                stateManager.setState({ fnirsStatus: 'connected' });
            }

            eventBus.emit(EVENTS.FNIRS_CONNECTED, {
                simulated: this.isSimulated,
                mode:      this._mode,
                url:       this.deviceUrl,
            });

            log.info(`fNIRS device connected (${this._mode})`, result);
            return result;
        } catch (err) {
            if (attempt !== this._attemptId) throw cancelledError();

            this._connecting = false;
            this._connected  = false;
            stateManager.setState({ fnirsStatus: 'error' });
            eventBus.emit(EVENTS.FNIRS_ERROR, err);
            log.error(`fNIRS connection failed (${this._mode})`, err);
            throw err;
        }
    }

    async disconnect() {
        this._attemptId++;
        this._connecting = false;
        const wasConnected = this._connected;
        this._connected = false;
        this._stopWatchdog();

        try {
            await this._activeAdapter.disconnect();
        } finally {
            if (wasConnected && this._recorder.isActive) {
                this._recorder.addManualMarker('STREAM_DISCONNECTED');
            }
            this._stalled = false;
            stateManager.setState({ fnirsStatus: 'disconnected' });
            eventBus.emit(EVENTS.FNIRS_DISCONNECTED, { unexpected: false });
            log.info('fNIRS device disconnected');
        }
    }

    _sourceSnapshot() {
        const d = this._activeAdapter.descriptor ?? {};
        return {
            mode:      this._mode,
            transport: d.transport ?? null,
            url:       d.url ?? null,
            baudRate:  d.baudRate ?? null,
            simulated: this.isSimulated || Boolean(d.simulated),
        };
    }

    startRecording() {
        this._statsAtStart = this._activeAdapter.stats ? { ...this._activeAdapter.stats } : null;
        this._recorder.start({
            ...this._sourceSnapshot(),
            connectedAtStart: this._connected,
        });

        if (this._connected) {
            stateManager.setState({ fnirsStatus: 'recording' });
        }
        eventBus.emit(EVENTS.FNIRS_RECORDING_START);
    }

    stopRecording() {
        this._recorder.updateSource(this._sourceSnapshot());
        this._recorder.setAdapterStats(statsDelta(this._activeAdapter.stats, this._statsAtStart));
        this._recorder.stop();
        stateManager.setState({ fnirsStatus: this._connected ? 'connected' : 'disconnected' });
        eventBus.emit(EVENTS.FNIRS_RECORDING_STOP);
        return this._recorder.getRecording();
    }

    _startWatchdog() {
        this._stopWatchdog();
        this._watchdogTimer = setInterval(() => this._checkSignal(), this._watchdogMs);
    }

    _stopWatchdog() {
        if (this._watchdogTimer) {
            clearInterval(this._watchdogTimer);
            this._watchdogTimer = null;
        }
    }

    _checkSignal() {
        if (!this._connected || this._stalled) return;

        const reference = this._lastDataAt ?? this._connectedAt ?? this._now();
        const silentMs  = this._now() - reference;
        if (silentMs <= this._stallThresholdMs) return;

        this._stalled = true;
        this._recorder.addManualMarker('SIGNAL_LOST', { silentMs: Math.round(silentMs) });
        eventBus.emit(EVENTS.FNIRS_SIGNAL_LOST, { silentMs: Math.round(silentMs) });
        log.warn(`fNIRS signal lost: no samples for ${Math.round(silentMs)} ms`);
    }

    _onData(samples) {
        this._lastDataAt = this._now();

        if (this._stalled) {
            this._stalled = false;
            this._recorder.addManualMarker('SIGNAL_RESTORED');
            eventBus.emit(EVENTS.FNIRS_SIGNAL_RESTORED, {});
            log.info('fNIRS signal restored');
        }

        if (this._activeAdapter.isSimulated) {
            this._recorder.markSimulated();
        }

        this._recorder.ingest(samples);
        eventBus.emit(EVENTS.FNIRS_DATA, samples);
    }

    _onError(err) {
        log.error('fNIRS stream error', err);
        eventBus.emit(EVENTS.FNIRS_ERROR, err);
    }

    _onClose(event) {
        if (!this._connected && !this._connecting) return;

        this._connecting = false;
        this._connected  = false;
        this._stopWatchdog();
        this._stalled    = false;
        const unexpected = Boolean(event && event.code !== 1000);

        if (this._recorder.isActive) {
            this._recorder.addManualMarker('STREAM_INTERRUPTED', { code: event?.code ?? null });
            eventBus.emit(EVENTS.FNIRS_STREAM_INTERRUPTED, { code: event?.code });
            log.warn('fNIRS stream interrupted during active recording; recorder remains armed');
        }

        stateManager.setState({ fnirsStatus: unexpected ? 'error' : 'disconnected' });
        eventBus.emit(EVENTS.FNIRS_DISCONNECTED, { unexpected, code: event?.code });
        log.warn('fNIRS connection closed', { unexpected, code: event?.code });
    }
}

export const fnirsDevice = new FNIRSDevice();