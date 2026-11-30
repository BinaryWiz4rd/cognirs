const DEFAULT_WINDOW_SIZE        = 64;
const DEFAULT_RESET_THRESHOLD_MS = 1000;
const DEFAULT_STABLE_BATCHES     = 5;

export class ClockMapper {
    constructor({
        windowSize       = DEFAULT_WINDOW_SIZE,
        resetThresholdMs = DEFAULT_RESET_THRESHOLD_MS,
        stableBatches    = DEFAULT_STABLE_BATCHES,
    } = {}) {
        this._windowSize       = windowSize;
        this._resetThresholdMs = resetThresholdMs;
        this._stableBatches    = stableBatches;
        this.reset();
    }

    reset() {
        this._window      = [];
        this._offset      = null;
        this._divergent   = 0;
        this._lastMapped  = -Infinity;
    }

    get offset() {
        return this._offset;
    }

    observe(deviceTimestamp, arrivalMs) {
        if (!Number.isFinite(deviceTimestamp) || !Number.isFinite(arrivalMs)) return;

        const candidate = arrivalMs - deviceTimestamp;

        if (this._offset === null) {
            this._window    = [candidate];
            this._divergent = 0;
        } else {
            const delta = candidate - this._offset;

            if (delta < -this._resetThresholdMs) {
                this._window    = [candidate];
                this._divergent = 0;
            } else if (delta > this._resetThresholdMs) {
                this._divergent++;
                if (this._divergent >= this._stableBatches) {
                    this._window    = [candidate];
                    this._divergent = 0;
                }
            } else {
                this._divergent = 0;
                this._window.push(candidate);
                if (this._window.length > this._windowSize) this._window.shift();
            }
        }

        this._offset = Math.min(...this._window);
    }

    map(deviceTimestamp, fallbackArrivalMs) {
        if (this._offset === null || !Number.isFinite(deviceTimestamp)) {
            const fallback = Math.max(fallbackArrivalMs, this._lastMapped);
            this._lastMapped = fallback;
            return fallback;
        }

        const estimated = Math.min(deviceTimestamp + this._offset, fallbackArrivalMs);
        const mapped    = Math.max(estimated, this._lastMapped);
        this._lastMapped = mapped;
        return mapped;
    }
}