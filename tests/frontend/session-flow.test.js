// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sessionManager } from '../../src/session/SessionManager.js';
import { fnirsDevice } from '../../src/fnirs/FNIRSDevice.js';
import { initRouter } from '../../src/router.js';
import { requestNavigation } from '../../src/core/navigation.js';
import { eventBus, EVENTS } from '../../src/core/EventBus.js';
import { stateManager } from '../../src/core/StateManager.js';
import { GoNoGoTask } from '../../src/tasks/GoNoGoTask.js';
import { ReactionTimeTask } from '../../src/tasks/ReactionTimeTask.js';

describe('session ownership and navigation', () => {
    let mount;
    let teardown;

    beforeEach(() => {
        vi.useFakeTimers();
        stateManager.reset();
        sessionStorage.clear();
        mount = document.createElement('div');
        document.body.appendChild(mount);
        teardown = initRouter(mount);
    });

    afterEach(() => {
        if (sessionManager.isActive()) sessionManager.abort();
        teardown();
        mount.remove();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function startSession() {
        eventBus.emit(EVENTS.NAVIGATE, 'test');
        const container = mount.querySelector('.test-runner');
        sessionManager.begin({
            participant: { id: 'P1', age: 20, group: 'control', sex: 'F', notes: '' },
            tests: [new GoNoGoTask({ trials: 4 })],
            container,
        });
        return container;
    }

    it('asks exactly once and keeps the session when the user declines', () => {
        startSession();
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
        expect(requestNavigation('home')).toBe(false);
        expect(confirmSpy).toHaveBeenCalledTimes(1);
        expect(sessionManager.isActive()).toBe(true);
    });

    it('aborts exactly once after the user confirms and emits SESSION_ABORTED with partial data', () => {
        startSession();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        const aborted = vi.fn();
        const off = eventBus.on(EVENTS.SESSION_ABORTED, aborted);
        expect(requestNavigation('home')).toBe(true);
        expect(sessionManager.isActive()).toBe(false);
        expect(aborted).toHaveBeenCalledTimes(1);
        expect(sessionManager.getAbortedSession()).toMatchObject({ aborted: true });
        expect(stateManager.getState().currentPage).toBe('home');
        off();
    });

    it('does not register a second NAVIGATE listener when initRouter is called twice', () => {
        const before = eventBus.listenerCount(EVENTS.NAVIGATE);
        const second = initRouter(mount);
        expect(eventBus.listenerCount(EVENTS.NAVIGATE)).toBe(before);
        teardown = second;
    });

    it('stamps schema version, battery, environment and fNIRS preflight on the session', () => {
        const warn = vi.fn();
        const off = eventBus.on(EVENTS.TOAST, warn);
        startSession();
        const s = sessionManager.getSession();
        expect(s.schemaVersion).toBe(2);
        expect(s.battery).toHaveLength(1);
        expect(s.environment.userAgent).toBeTruthy();
        expect(s.fnirsPreflight.streaming).toBe(false);
        expect(s.events.map((e) => e.type)).toContain('NO_FNIRS_SIGNAL_AT_START');
        expect(warn).toHaveBeenCalled();
        off();
    });

    it('records tab visibility changes in the session timeline and fNIRS markers', () => {
        startSession();
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        const types = sessionManager.getSession().events.map((e) => e.type);
        expect(types).toEqual(expect.arrayContaining(['TAB_HIDDEN', 'TAB_VISIBLE']));
        const labels = fnirsDevice.recorder.getRecording().markers.map((m) => m.payload.label);
        expect(labels).toEqual(expect.arrayContaining(['TAB_HIDDEN', 'TAB_VISIBLE']));
    });

    it('persists only a lightweight session copy (no raw fNIRS samples) after the session ends', () => {
        const container = startSession();
        container.querySelector('#instr-demo-btn').click();
        container.querySelector('#demo-begin-btn').click();
        let ended = false;
        const off = eventBus.on(EVENTS.SESSION_ENDED, () => { ended = true; });
        fnirsDevice.recorder.ingest([{ channel: 0, hbo: 1, hbr: 1, receivedAt: performance.now() }]);
        for (let i = 0; i < 400 && !ended; i++) vi.advanceTimersByTime(500);
        expect(ended).toBe(true);
        const live = stateManager.getState().session;
        expect(live.fnirs.samples.length).toBe(1);
        const raw = JSON.parse(sessionStorage.getItem('cognirs:last_session'));
        expect(raw.fnirs.samples).toEqual([]);
        expect(raw.fnirs.truncatedOnReload).toBe(true);
        expect(raw.fnirs.source).toBeDefined();
        off();
    });

    it('removes visibility and beforeunload guards after abort', () => {
        startSession();
        const removeSpy = vi.spyOn(document, 'removeEventListener');
        sessionManager.abort();
        expect(removeSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    });
});

describe('fNIRS stream loss during a session', () => {
    class FakeWS {
        static last = null;
        constructor(url) { this.url = url; FakeWS.last = this; }
        close() {}
    }

    it('alerts the experimenter and records the interruption when the bridge socket closes', async () => {
        vi.useFakeTimers();
        globalThis.WebSocket = FakeWS;
        stateManager.reset();
        fnirsDevice.setMode('cortivision');
        const connecting = fnirsDevice.connect({ url: 'ws://x' });
        FakeWS.last.onopen();
        await connecting;
        FakeWS.last.onmessage({ data: JSON.stringify([{ timestamp: 1, channel: 0, hbo: 1, hbr: 1 }]) });

        const box = document.createElement('div');
        document.body.appendChild(box);
        sessionManager.begin({
            participant: { id: 'P', age: 20, group: 'control', sex: 'F', notes: '' },
            tests: [new GoNoGoTask({ trials: 4 })],
            container: box,
        });

        const toasts = [];
        const off = eventBus.on(EVENTS.TOAST, (t) => toasts.push(t));
        FakeWS.last.onclose({ code: 1006 });

        expect(toasts.some((t) => t.type === 'error' && /disconnected/i.test(t.message))).toBe(true);
        expect(sessionManager.getSession().events.map((e) => e.type)).toContain('FNIRS_STREAM_INTERRUPTED');
        expect(fnirsDevice.recorder.getRecording().markers.map((m) => m.payload.label)).toContain('STREAM_INTERRUPTED');

        off();
        sessionManager.abort();
        vi.useRealTimers();
        box.remove();
    });
});
