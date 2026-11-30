class EventBus {
    constructor() {
        this._listeners = new Map();
    }

    on(event, callback) {
        if (!this._listeners.has(event)) {
            this._listeners.set(event, new Set());
        }
        this._listeners.get(event).add(callback);

        return () => this.off(event, callback);
    }

    once(event, callback) {
        const wrapper = (...args) => {
            this.off(event, wrapper);
            callback(...args);
        };
        wrapper.original = callback;
        return this.on(event, wrapper);
    }

    off(event, callback) {
        const set = this._listeners.get(event);
        if (!set) return;
        if (set.delete(callback)) return;
        for (const listener of set) {
            if (listener.original === callback) {
                set.delete(listener);
                return;
            }
        }
    }

    emit(event, payload) {
        const set = this._listeners.get(event);
        if (!set || set.size === 0) return;

        [...set].forEach(cb => {
            if (!set.has(cb)) return;
            try {
                cb(payload);
            } catch (err) {
                console.error(`[EventBus] Error in listener for "${event}":`, err);
            }
        });
    }

    listenerCount(event) {
        return this._listeners.get(event)?.size ?? 0;
    }

    clear(event) {
        if (event) {
            this._listeners.delete(event);
        } else {
            this._listeners.clear();
        }
    }
}

export const eventBus = new EventBus();

export const EVENTS = Object.freeze({
    FNIRS_CONNECTED:          'fnirs:connected',
    FNIRS_DISCONNECTED:       'fnirs:disconnected',
    FNIRS_STREAM_INTERRUPTED: 'fnirs:stream:interrupted',
    FNIRS_SIGNAL_LOST:        'fnirs:signal:lost',
    FNIRS_SIGNAL_RESTORED:    'fnirs:signal:restored',
    FNIRS_DATA:               'fnirs:data',
    FNIRS_ERROR:              'fnirs:error',
    FNIRS_RECORDING_START:    'fnirs:recording:start',
    FNIRS_RECORDING_STOP:     'fnirs:recording:stop',

    SESSION_STARTED:          'session:started',
    SESSION_ENDED:            'session:ended',
    SESSION_ABORTED:          'session:aborted',
    SESSION_PAUSED:           'session:paused',

    TEST_STARTED:             'test:started',
    TEST_ENDED:               'test:ended',
    TEST_TRIAL_START:         'test:trial:start',
    TEST_TRIAL_END:           'test:trial:end',
    TEST_RESPONSE:            'test:response',

    NAVIGATE:                 'navigate',

    TOAST:                    'ui:toast',
    MODAL_OPEN:               'ui:modal:open',
    MODAL_CLOSE:              'ui:modal:close',
});