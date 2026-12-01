import { eventBus, EVENTS } from '../core/EventBus.js';
import { stateManager }     from '../core/StateManager.js';
import { fnirsDevice }      from '../fnirs/FNIRSDevice.js';
import { createLogger }     from '../core/Logger.js';

const log                = createLogger('SessionManager');
const STORAGE_KEY        = 'cognirs:last_session';
const SCHEMA_VERSION     = 2;
const MAX_SESSION_AGE_MS = 60 * 60 * 1000;

export function redactParticipant(participant) {
    if (!participant || typeof participant !== 'object') return { id: '' };
    return { id: String(participant.id ?? '') };
}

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

function captureEnvironment() {
    if (typeof window === 'undefined') return null;
    return {
        userAgent: navigator.userAgent,
        language:  navigator.language,
        timezone:  Intl.DateTimeFormat().resolvedOptions().timeZone,
        screen: {
            width:            window.screen?.width ?? null,
            height:           window.screen?.height ?? null,
            devicePixelRatio: window.devicePixelRatio ?? null,
        },
    };
}

function lightweightCopy(session) {
    return {
        ...session,
        participant:         redactParticipant(session.participant),
        participantRedacted: true,
        persistedAt:         Date.now(),
        fnirs: session.fnirs
            ? { ...session.fnirs, samples: [], markers: [], truncatedOnReload: true }
            : null,
    };
}

function persistSession(session) {
    if (!session || typeof sessionStorage === 'undefined') return;
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(lightweightCopy(session)));
    } catch {
        // ignore storage quota restrictions
    }
}

function loadPersistedSession() {
    if (typeof sessionStorage === 'undefined') return null;
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tests)) return null;

        const age = typeof parsed.persistedAt === 'number'
            ? Date.now() - parsed.persistedAt
            : Infinity;
        if (age < 0 || age > MAX_SESSION_AGE_MS) {
            sessionStorage.removeItem(STORAGE_KEY);
            return null;
        }

        parsed.participant         = redactParticipant(parsed.participant);
        parsed.participantRedacted = true;

        if (!parsed.endTime) {
            parsed.endTime         = new Date().toISOString();
            parsed.abortedOnReload = true;
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
                ...parsed,
                persistedAt: Date.now(),
            }));
        }
        return parsed;
    } catch {
        try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
        return null;
    }
}

class SessionManager {
    constructor() {
        this._session       = loadPersistedSession();
        this._testQueue     = [];
        this._currentTest   = null;
        this._container     = null;
        this._unsubTest     = null;
        this._nextTestTimer = null;
        this._guardCleanups = [];
        this._startPerf     = null;
        this._lastAborted   = null;

        if (this._session) {
            stateManager.setState({
                participant: this._session.participant ?? null,
                session:     this._session,
            });
            log.info('Restored previous session from storage', this._session.id);
        }
    }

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

        const health = fnirsDevice.getSignalHealth();

        this._startPerf = performance.now();
        this._session = {
            schemaVersion:  SCHEMA_VERSION,
            id:             generateSessionId(),
            startTime:      new Date().toISOString(),
            endTime:        null,
            participant,
            environment:    captureEnvironment(),
            battery:        tests.map((t) => ({ id: t.id, name: t.name, config: { ...t.config } })),
            fnirsPreflight: {
                connected:     health.connected,
                simulated:     health.simulated,
                streaming:     health.streaming,
                lastDataAgeMs: health.lastDataAgeMs,
            },
            events:         [],
            tests:          [],
            fnirs:          null,
        };

        this._testQueue = [...tests];
        this._container = container;

        this._attachGuards();
        persistSession(this._session);
        stateManager.setState({ participant, session: this._session, currentTest: null });
        fnirsDevice.startRecording();
        eventBus.emit(EVENTS.SESSION_STARTED, this._session);
        log.info('Session started', this._session.id);

        if (!health.streaming) {
            this._recordEvent('NO_FNIRS_SIGNAL_AT_START');
            eventBus.emit(EVENTS.TOAST, {
                message:  'No fNIRS samples are streaming. This session will contain behavioral data only.',
                type:     'warning',
                duration: 6000,
            });
        } else if (health.simulated) {
            this._recordEvent('SIMULATED_FNIRS_SOURCE');
        }

        this._runNextTest();
    }

    isActive() {
        return Boolean(this._session && !this._session.endTime);
    }

    abort() {
        if (!this.isActive()) return;

        log.warn('Aborting active session', this._session.id);
        this._detachGuards();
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

        let recording = null;
        try {
            recording = fnirsDevice.stopRecording();
        } catch (err) {
            log.error('Error stopping fNIRS recording during abort', err);
        }

        this._lastAborted = {
            ...this._session,
            endTime: new Date().toISOString(),
            aborted: true,
            fnirs:   recording,
        };

        this._testQueue = [];
        this._container = null;
        this._session   = null;
        try {
            sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            // ignore storage restrictions
        }
        stateManager.setState({ session: null, currentTest: null });
        eventBus.emit(EVENTS.SESSION_ABORTED, { session: this._lastAborted });
    }

    clearStoredData() {
        if (this.isActive()) {
            log.warn('Refused to clear stored data while a session is active');
            return false;
        }
        try {
            sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            // ignore storage restrictions
        }
        this._session     = null;
        this._lastAborted = null;
        stateManager.setState({ participant: null, session: null, currentTest: null });
        return true;
    }

    restoreFromStorage() {
        const restored = loadPersistedSession();
        this._session = restored;
        stateManager.setState({
            participant: restored?.participant ?? null,
            session:     restored,
        });
        return restored;
    }

    _recordEvent(type, detail = {}) {
        if (!this._session) return;
        this._session.events.push({
            type,
            atMs:     +(performance.now() - this._startPerf).toFixed(3),
            wallTime: new Date().toISOString(),
            ...detail,
        });
    }

    _attachGuards() {
        this._detachGuards();
        if (typeof window === 'undefined') return;

        const beforeUnload = (e) => {
            if (!this.isActive()) return;
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', beforeUnload);
        this._guardCleanups.push(() => window.removeEventListener('beforeunload', beforeUnload));

        const onVisibility = () => {
            if (!this.isActive()) return;
            const label = document.hidden ? 'TAB_HIDDEN' : 'TAB_VISIBLE';
            this._recordEvent(label);
            fnirsDevice.recorder.addManualMarker(label);
            if (document.hidden) {
                log.warn('Tab hidden during active session; timer precision is not guaranteed');
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        this._guardCleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

        this._guardCleanups.push(
            eventBus.on(EVENTS.FNIRS_SIGNAL_LOST, ({ silentMs }) => {
                this._recordEvent('FNIRS_SIGNAL_LOST', { silentMs });
                eventBus.emit(EVENTS.TOAST, {
                    message:  'fNIRS signal lost. Check the cap and the bridge connection.',
                    type:     'error',
                    duration: 6000,
                });
            }),
            eventBus.on(EVENTS.FNIRS_SIGNAL_RESTORED, () => {
                this._recordEvent('FNIRS_SIGNAL_RESTORED');
                eventBus.emit(EVENTS.TOAST, { message: 'fNIRS signal restored', type: 'success' });
            }),
            eventBus.on(EVENTS.FNIRS_STREAM_INTERRUPTED, ({ code }) => {
                this._recordEvent('FNIRS_STREAM_INTERRUPTED', { code: code ?? null });
                eventBus.emit(EVENTS.TOAST, {
                    message:  'fNIRS stream disconnected. The session continues with behavioral data only.',
                    type:     'error',
                    duration: 8000,
                });
            }),
        );
    }

    _detachGuards() {
        this._guardCleanups.forEach((fn) => fn());
        this._guardCleanups = [];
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
        this._detachGuards();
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

    getAbortedSession() {
        return this._lastAborted;
    }
}

export const sessionManager = new SessionManager();