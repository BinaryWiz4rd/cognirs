// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const KEY = 'cognirs:last_session';

function finishedSession(overrides = {}) {
    return {
        id: 'abcdef12-0000',
        participant: { id: 'P1', age: 20, group: 'control', sex: 'F' },
        endTime: new Date().toISOString(),
        tests: [{ testId: 'go-no-go', name: 'Go', config: {}, results: [] }],
        events: [],
        fnirs: null,
        ...overrides,
    };
}

function beforeUnloadActive(spies) {
    return spies.added.filter((fn) => !spies.removed.includes(fn)).length;
}

describe('ResultsPage lifecycle and clear-data action', () => {
    let spies;
    let originalAdd;
    let originalRemove;
    let mount;

    beforeEach(() => {
        vi.resetModules();
        sessionStorage.clear();
        document.body.innerHTML = '';
        spies = { added: [], removed: [] };
        originalAdd = window.addEventListener;
        originalRemove = window.removeEventListener;
        window.addEventListener = function (type, fn, opts) {
            if (type === 'beforeunload') spies.added.push(fn);
            return originalAdd.call(this, type, fn, opts);
        };
        window.removeEventListener = function (type, fn, opts) {
            if (type === 'beforeunload') spies.removed.push(fn);
            return originalRemove.call(this, type, fn, opts);
        };
        mount = document.createElement('div');
        document.body.appendChild(mount);
    });

    afterEach(() => {
        window.addEventListener = originalAdd;
        window.removeEventListener = originalRemove;
        vi.restoreAllMocks();
    });

    it('returns a cleanup function that removes the unload guard and the navigation listener', async () => {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { eventBus, EVENTS } = await import('../../src/core/EventBus.js');
        const { renderResultsPage } = await import('../../src/ui/pages/ResultsPage.js');
        stateManager.setState({ session: finishedSession() });

        const navigationListeners = eventBus.listenerCount(EVENTS.NAVIGATE);
        const cleanup = renderResultsPage(mount);
        expect(typeof cleanup).toBe('function');
        expect(beforeUnloadActive(spies)).toBe(1);
        expect(eventBus.listenerCount(EVENTS.NAVIGATE)).toBe(navigationListeners + 1);

        cleanup();
        expect(beforeUnloadActive(spies)).toBe(0);
        expect(eventBus.listenerCount(EVENTS.NAVIGATE)).toBe(navigationListeners);

        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });

    it('does not stack unload guards when the router re-renders the results page without a NAVIGATE', async () => {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { eventBus, EVENTS } = await import('../../src/core/EventBus.js');
        const { initRouter } = await import('../../src/router.js');
        stateManager.setState({ session: finishedSession() });
        const teardown = initRouter(mount);

        eventBus.emit(EVENTS.SESSION_ENDED, {});
        eventBus.emit(EVENTS.SESSION_ENDED, {});
        eventBus.emit(EVENTS.SESSION_ENDED, {});
        expect(beforeUnloadActive(spies)).toBe(1);

        eventBus.emit(EVENTS.NAVIGATE, 'home');
        expect(beforeUnloadActive(spies)).toBe(0);
        teardown();
        expect(beforeUnloadActive(spies)).toBe(0);
    });

    it('Clear data wipes memory and storage, removes the unload guard and returns home after confirmation', async () => {
        const { sessionManager } = await import('../../src/session/SessionManager.js');
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { initRouter } = await import('../../src/router.js');
        const { eventBus, EVENTS } = await import('../../src/core/EventBus.js');
        sessionStorage.setItem(KEY, JSON.stringify({ id: 'x', participant: { id: 'P1' }, tests: [], persistedAt: Date.now() }));
        stateManager.setState({ session: finishedSession() });
        const teardown = initRouter(mount);
        eventBus.emit(EVENTS.SESSION_ENDED, {});

        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
        mount.querySelector('#exp-clear').click();

        expect(confirmSpy).toHaveBeenCalledTimes(1);
        expect(sessionStorage.getItem(KEY)).toBeNull();
        expect(stateManager.getState().session).toBeNull();
        expect(sessionManager.getSession()).toBeNull();
        expect(stateManager.getState().currentPage).toBe('home');
        expect(beforeUnloadActive(spies)).toBe(0);
        teardown();
    });

    it('Clear data does nothing when the confirmation is declined', async () => {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { initRouter } = await import('../../src/router.js');
        const { eventBus, EVENTS } = await import('../../src/core/EventBus.js');
        sessionStorage.setItem(KEY, JSON.stringify({ id: 'x', participant: { id: 'P1' }, tests: [], persistedAt: Date.now() }));
        stateManager.setState({ session: finishedSession() });
        const teardown = initRouter(mount);
        eventBus.emit(EVENTS.SESSION_ENDED, {});

        vi.spyOn(window, 'confirm').mockReturnValue(false);
        mount.querySelector('#exp-clear').click();

        expect(sessionStorage.getItem(KEY)).not.toBeNull();
        expect(stateManager.getState().session).not.toBeNull();
        expect(stateManager.getState().currentPage).toBe('results');
        expect(beforeUnloadActive(spies)).toBe(1);
        teardown();
    });
});

describe('ResultsPage export buttons', () => {
    let blobs;
    let downloads;
    let mount;

    beforeEach(() => {
        vi.resetModules();
        sessionStorage.clear();
        document.body.innerHTML = '';
        blobs = [];
        downloads = [];
        URL.createObjectURL = (blob) => { blobs.push(blob); return 'blob:test'; };
        URL.revokeObjectURL = () => {};
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
            downloads.push(this.download);
        });
        mount = document.createElement('div');
        document.body.appendChild(mount);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('every export button produces its file when clicked', async () => {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { renderResultsPage } = await import('../../src/ui/pages/ResultsPage.js');
        stateManager.setState({
            session: finishedSession({
                tests: [{
                    testId: 'go-no-go', name: 'Go', config: {},
                    results: [{ trialIndex: 0, correct: true, reactionTime: 300, isGo: true }],
                }],
                events: [{ type: 'TAB_HIDDEN', atMs: 5, wallTime: 'now' }],
                fnirs: {
                    source: { simulated: false },
                    samples: [{ relativeTime: 1, deviceTimestamp: 1, channel: 0, hbo: 0.1, hbr: 0.2 }],
                    markers: [{ type: 'MANUAL', relativeTime: 2, payload: { label: 'SIGNAL_LOST' } }],
                    duration: 10,
                },
            }),
        });
        const cleanup = renderResultsPage(mount);

        ['#exp-json', '#exp-csv', '#exp-fnirs', '#exp-events'].forEach((selector) => {
            const button = mount.querySelector(selector);
            expect(button, `${selector} must exist`).not.toBeNull();
            expect(button.disabled).toBe(false);
            button.click();
        });

        expect(downloads).toHaveLength(4);
        expect(downloads.some((name) => /^cognirs_session_.*\.json$/.test(name))).toBe(true);
        expect(downloads.some((name) => /^cognirs_behavioral_.*\.csv$/.test(name))).toBe(true);
        expect(downloads.some((name) => /^cognirs_fnirs_.*\.csv$/.test(name))).toBe(true);
        expect(downloads.some((name) => /^cognirs_events_.*\.csv$/.test(name))).toBe(true);
        cleanup();
    });
});
