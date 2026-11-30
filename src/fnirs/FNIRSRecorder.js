import { createLogger }     from '../core/Logger.js';
import { eventBus, EVENTS } from '../core/EventBus.js';

const log = createLogger('FNIRSRecorder');

const GAP_THRESHOLD_MS = 500;
const MAX_RECORDED_GAPS = 200;

function primitives(obj) {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const [key, value] of Object.entries(obj)) {
        if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
            out[key] = value;
        }
    }
    return out;
}

function sanitizePayload(type, payload) {
    switch (type) {
        case 'TEST_START':
            return { testId: payload?.testId ?? null, name: payload?.name ?? null };
        case 'TEST_END':
            return {
                testId:     payload?.testId ?? null,
                trialCount: Array.isArray(payload?.results) ? payload.results.length : null,
            };
        case 'TRIAL_START':
            return { testId: payload?.testId ?? null, ...primitives(payload?.trial) };
        case 'TRIAL_END':
            return { testId: payload?.testId ?? null, ...primitives(payload?.result) };
        default:
            return primitives(payload);
    }
}

function emptySource() {
    return {
        mode:             null,
        transport:        null,
        url:              null,
        baudRate:         null,
        simulated:        false,
        connectedAtStart: false,
    };
}

export class FNIRSRecorder {
    constructor() {
        this._samples        = [];
        this._markers        = [];
        this._isActive       = false;
        this._startWallTime  = null;
        this._startPerfTime  = null;
        this._stopPerfTime   = null;
        this._unsub          = [];
        this._source         = emptySource();
        this._channelCounts  = {};
        this._gaps           = [];
        this._gapCount       = 0;
        this._maxGapMs       = 0;
        this._lastSampleRel  = null;
        this._adapterStats   = null;
    }

    start(source = {}) {
        if (this._isActive) return;

        this._samples        = [];
        this._markers        = [];
        this._isActive       = true;
        this._startWallTime  = Date.now();
        this._startPerfTime  = performance.now();
        this._stopPerfTime   = null;
        this._source         = { ...emptySource(), ...source };
        this._channelCounts  = {};
        this._gaps           = [];
        this._gapCount       = 0;
        this._maxGapMs       = 0;
        this._lastSampleRel  = null;
        this._adapterStats   = null;

        this._unsub.push(
            eventBus.on(EVENTS.TEST_STARTED,     p => this._addMarker('TEST_START',  p)),
            eventBus.on(EVENTS.TEST_ENDED,       p => this._addMarker('TEST_END',    p)),
            eventBus.on(EVENTS.TEST_TRIAL_START, p => this._addMarker('TRIAL_START', p)),
            eventBus.on(EVENTS.TEST_TRIAL_END,   p => this._addMarker('TRIAL_END',   p)),
        );

        log.info('Recording started');
    }

    stop() {
        if (!this._isActive) return;

        this._isActive     = false;
        this._stopPerfTime = performance.now();
        this._unsub.forEach(fn => fn());
        this._unsub = [];

        log.info(`Recording stopped — ${this._samples.length} samples, ${this._markers.length} markers`);
    }

    updateSource(patch = {}) {
        const simulated = this._source.simulated || Boolean(patch.simulated);
        this._source = { ...this._source, ...patch, simulated };
    }

    markSimulated() {
        this._source.simulated = true;
    }

    setAdapterStats(stats) {
        this._adapterStats = stats ? { ...stats } : null;
    }

    ingest(samples) {
        if (!this._isActive || !samples?.length) return;

        const fallbackNow = performance.now();
        let firstRel = null;
        let lastRel  = null;

        for (const sample of samples) {
            const samplePerf   = sample.receivedAt ?? fallbackNow;
            const relativeTime = +(samplePerf - this._startPerfTime).toFixed(3);

            this._samples.push({
                ...sample,
                deviceTimestamp: sample.timestamp ?? null,
                relativeTime,
            });

            const ch = sample.channel;
            this._channelCounts[ch] = (this._channelCounts[ch] ?? 0) + 1;

            if (firstRel === null) firstRel = relativeTime;
            lastRel = relativeTime;
        }

        if (this._lastSampleRel !== null && firstRel !== null) {
            const gap = firstRel - this._lastSampleRel;
            if (gap > GAP_THRESHOLD_MS) {
                this._gapCount++;
                if (gap > this._maxGapMs) this._maxGapMs = gap;
                if (this._gaps.length < MAX_RECORDED_GAPS) {
                    this._gaps.push({ startMs: this._lastSampleRel, endMs: firstRel });
                }
            }
        }
        if (lastRel !== null) this._lastSampleRel = lastRel;
    }

    _addMarker(type, payload) {
        if (!this._isActive) return;

        this._markers.push({
            type,
            relativeTime: +(performance.now() - this._startPerfTime).toFixed(3),
            payload:      sanitizePayload(type, payload),
        });

        log.debug(`Marker: ${type}`);
    }

    addManualMarker(label, extra = {}) {
        this._addMarker('MANUAL', { label, ...extra });
    }

    getQuality() {
        const durationMs = this._startPerfTime !== null
            ? (this._stopPerfTime ?? performance.now()) - this._startPerfTime
            : 0;

        return {
            sampleCount:     this._samples.length,
            channelCounts:   { ...this._channelCounts },
            gapThresholdMs:  GAP_THRESHOLD_MS,
            gapCount:        this._gapCount,
            maxGapMs:        +this._maxGapMs.toFixed(3),
            gaps:            this._gaps.map((g) => ({ ...g })),
            effectiveRateHz: durationMs > 0
                ? +((this._samples.length / Math.max(1, Object.keys(this._channelCounts).length)) / (durationMs / 1000)).toFixed(3)
                : 0,
            adapter:         this._adapterStats ? { ...this._adapterStats } : null,
        };
    }

    getRecording() {
        const endPerf  = this._stopPerfTime ?? performance.now();
        const duration = this._startPerfTime !== null
            ? +(endPerf - this._startPerfTime).toFixed(3)
            : 0;
        const frozen = !this._isActive;

        return {
            source:        { ...this._source },
            quality:       this.getQuality(),
            startWallTime: this._startWallTime,
            startPerfTime: this._startPerfTime,
            samples:       frozen ? this._samples : [...this._samples],
            markers:       frozen ? this._markers : [...this._markers],
            duration,
        };
    }

    get source()      { return { ...this._source }; }
    get sampleCount() { return this._samples.length; }
    get isActive()    { return this._isActive; }
}