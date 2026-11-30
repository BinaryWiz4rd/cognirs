const initialState = {
    participant: null,
    session:     null,
    fnirsStatus: 'disconnected',
    fnirsMode:   'cortivision',
    fnirsUrl:    'ws://127.0.0.1:5732',
    currentTest: null,
    currentPage: 'home',
};

class StateManager {
    constructor() {
        this._state = { ...initialState };
        this._subscribers = new Set();
    }

    getState() {
        return Object.freeze({ ...this._state });
    }

    setState(patch) {
        const keys = Object.keys(patch ?? {});
        if (keys.every((key) => Object.is(this._state[key], patch[key]))) return;

        const prev = { ...this._state };
        this._state = { ...this._state, ...patch };
        this._notify(prev, this._state);
    }

    subscribe(callback) {
        this._subscribers.add(callback);
        return () => this.unsubscribe(callback);
    }

    unsubscribe(callback) {
        return this._subscribers.delete(callback);
    }

    reset() {
        const prev = { ...this._state };
        this._state = { ...initialState };
        this._notify(prev, this._state);
    }

    _notify(prev, next) {
        [...this._subscribers].forEach(cb => {
            if (!this._subscribers.has(cb)) return;
            try { cb(next, prev); } catch (e) { console.error('[StateManager]', e); }
        });
    }
}

export const stateManager = new StateManager();