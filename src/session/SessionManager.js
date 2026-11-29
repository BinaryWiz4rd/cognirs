/**
 * Handles the full session lifecycle.
 * Stores raw results per test (not pre-summarised),
 * so ResultsPage can compute any metrics it needs.
 */

import { eventBus, EVENTS } from '../core/EventBus.js';
import { stateManager }     from '../core/StateManager.js';
import { fnirsDevice }      from '../fnirs/FNIRSDevice.js';
import { createLogger }     from '../core/Logger.js';

const log         = createLogger('SessionManager');
const STORAGE_KEY = 'cognirs:last_session';

function generateSessionId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

function persistSession(session) {
    if (!session || typeof sessionStorage === 'undefined') return;
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
        try {
            const lightweight = {
                ...session,
                fnirs: session.fnirs
                    ? { ...session.fnirs, samples: [], truncatedOnReload: true }
                    : null,
            };
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(lightweight));
        } catch {
            // Ignore storage quota restrictions
        }
    }
}

function loadPersistedSession() {
    if (typeof sessionStorage === 'undefined') return null;
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tests)) return null;
        if (!parsed.endTime) {
            parsed.endTime         = new Date().toISOString();
            parsed.abortedOnReload = true;
        }
        return parsed;
    } catch {
        return null;
    }
}

class SessionManager {
    constructor() {
        this._session             = loadPersistedSession();
        this._testQueue           = [];
        this._currentTest         = null;
        this._container           = null;
        this._unsubTest           = null;
        this._nextTestTimer       = null;
        this._beforeUnloadHandler = null;

        if (this._session) {
            stateManager.setState({
                participant: this._session.participant ?? null,
                session:     this._session,
            });
            log.info('Restored previous session from storage', this._session.id);
        }

        eventBus.on(EVENTS.NAVIGATE, (page) => {
            if (page !== 'test' && this.isActive()) {
                log.warn(`Navigated to "${page}" during active session — aborting running session`);
                this.abort();
            }
        });
    }

    /**
     * Begin a session.
     * @param {Object} opts
     * @param {Object}      opts.participant — participant metadata
     * @param {BaseTest[]}  opts.tests       — ordered array of test instances
     * @param {HTMLElement} opts.container   — DOM element to mount tests into
     */
    begin({ participant, tests, container }) {
        if (!Array.isArray(tests) || !tests.length) {
            log.warn('Attempted to start session with an empty test battery');
            return;
        }

        if (this.isActive()) {
            this.abort();
        }

        clearTimeout(this._nextTestTimer);
        this._nextTestTimer = null;

        this._session = {
            id:          generateSessionId(),
            startTime:   new Date().toISOString(),
            endTime:     null,
            participant,
            tests:       [],   // { testId, name, config, results }[]
            fnirs:       null,
        };

        this._testQueue = [...tests];
        this._container = container;

        this._attachBeforeUnloadGuard();
        persistSession(this._session);
        stateManager.setState({ participant, session: this._session, currentTest: null });
        fnirsDevice.startRecording();
        eventBus.emit(EVENTS.SESSION_STARTED, this._session);
        log.info('Session started', this._session.id);

        this._runNextTest();
    }

    isActive() {
        return Boolean(this._session && !this._session.endTime);
    }

    abort() {
        if (!this.isActive()) return;

        log.warn('Aborting active session', this._session.id);
        this._detachBeforeUnloadGuard();
        clearTimeout(this._nextTestTimer);
        this._nextTestTimer = null;

        if (this._unsubTest) {
            this._unsubTest();
            this._unsubTest = null;
        }

        if (this._currentTest) {
            try {
                this._currentTest.unmount();
            } catch (err) {
                log.error('Error unmounting test during abort', err);
            }
            this._currentTest = null;
        }

        try {
            fnirsDevice.stopRecording();
        } catch (err) {
            log.error('Error stopping fNIRS recording during abort', err);
        }

        this._testQueue = [];
        this._container = null;
        this._session   = null;
        try {
            sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            // Ignore storage restrictions
        }
        stateManager.setState({ session: null, currentTest: null });
    }

    _attachBeforeUnloadGuard() {
        this._detachBeforeUnloadGuard();
        if (typeof window === 'undefined') return;
        this._beforeUnloadHandler = (e) => {
            if (!this.isActive()) return;
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', this._beforeUnloadHandler);
    }

    _detachBeforeUnloadGuard() {
        if (this._beforeUnloadHandler && typeof window !== 'undefined') {
            window.removeEventListener('beforeunload', this._beforeUnloadHandler);
        }
        this._beforeUnloadHandler = null;
    }

    _runNextTest() {
        if (!this._session) return;

        if (this._unsubTest) {
            this._unsubTest();
            this._unsubTest = null;
        }

        if (!this._testQueue.length) {
            this._end();
            return;
        }

        if (!this._container) {
            log.error('Test runner container missing — aborting session');
            this.abort();
            return;
        }

        this._currentTest = this._testQueue.shift();
        stateManager.setState({ currentTest: this._currentTest.id });

        this._unsubTest = eventBus.on(EVENTS.TEST_ENDED, ({ testId, results }) => {
            if (!this._currentTest || testId !== this._currentTest.id) return;

            if (this._unsubTest) {
                this._unsubTest();
                this._unsubTest = null;
            }

            this._session.tests.push({
                testId,
                name:    this._currentTest.name,
                config:  { ...this._currentTest.config },
                results: results ?? [],
            });

            persistSession(this._session);
            stateManager.setState({ session: { ...this._session }, currentTest: null });
            log.info(`Test "${testId}" complete — ${results?.length ?? 0} trials`);

            this._currentTest = null;
            this._nextTestTimer = setTimeout(() => this._runNextTest(), 1200);
        });

        try {
            this._container.innerHTML = '';
            this._currentTest.mount(this._container);
            eventBus.emit(EVENTS.TEST_STARTED, { testId: this._currentTest.id, name: this._currentTest.name });
            log.info(`Mounting test: ${this._currentTest.id}`);
        } catch (err) {
            log.error(`Failed to mount test "${this._currentTest?.id}"`, err);
            this.abort();
        }
    }

    _end() {
        this._detachBeforeUnloadGuard();
        clearTimeout(this._nextTestTimer);
        this._nextTestTimer = null;
        if (this._unsubTest) {
            this._unsubTest();
            this._unsubTest = null;
        }

        const recording = fnirsDevice.stopRecording();
        this._session.fnirs   = recording;
        this._session.endTime = new Date().toISOString();
        this._container       = null;

        persistSession(this._session);
        stateManager.setState({ session: { ...this._session }, currentTest: null });
        eventBus.emit(EVENTS.SESSION_ENDED, this._session);
        log.info('Session ended', this._session.id);
    }

    getSession() {
        return this._session;
    }
}

export const sessionManager = new SessionManager();