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

describe('ResultsPage lifecycle', () => {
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

    it('does not offer a clear-data or new-session control on the page', async () => {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { renderResultsPage } = await import('../../src/ui/pages/ResultsPage.js');
        stateManager.setState({ session: finishedSession() });
        const cleanup = renderResultsPage(mount);

        expect(mount.querySelector('#exp-clear')).toBeNull();
        const labels = [...mount.querySelectorAll('button')].map((b) => b.textContent.trim());
        expect(labels.some((t) => /clear|new session/i.test(t))).toBe(false);
        cleanup();
    });

    it('keeps the unexported-demographics notice and hides it for a redacted session', async () => {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { renderResultsPage } = await import('../../src/ui/pages/ResultsPage.js');

        stateManager.setState({ session: finishedSession() });
        let cleanup = renderResultsPage(mount);
        expect(mount.textContent).toContain('Demographics and raw fNIRS samples stay available in this tab');
        cleanup();

        stateManager.setState({ session: finishedSession({ participantRedacted: true }) });
        cleanup = renderResultsPage(mount);
        expect(mount.textContent).not.toContain('Demographics and raw fNIRS samples stay available');
        cleanup();
    });
});

describe('ResultsPage export menu', () => {
    let blobs;
    let downloads;
    let mount;

    const fullSession = () => finishedSession({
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
    });

    async function renderWith(session) {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { renderResultsPage } = await import('../../src/ui/pages/ResultsPage.js');
        stateManager.setState({ session });
        return renderResultsPage(mount);
    }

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

    it('shows a single Export button and nests all four export options inside its menu', async () => {
        const cleanup = await renderWith(fullSession());

        const triggers = [...mount.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Export');
        expect(triggers).toHaveLength(1);
        expect(triggers[0].id).toBe('exp-trigger');
        expect(triggers[0].getAttribute('aria-haspopup')).toBe('menu');

        const menu = mount.querySelector('#export-menu-list');
        expect(menu).not.toBeNull();
        expect(menu.getAttribute('role')).toBe('menu');
        ['#exp-json', '#exp-csv', '#exp-fnirs', '#exp-events'].forEach((selector) => {
            const item = menu.querySelector(selector);
            expect(item, `${selector} must live inside the export menu`).not.toBeNull();
            expect(item.getAttribute('role')).toBe('menuitem');
        });
        expect(menu.querySelectorAll('button')).toHaveLength(4);
        // nothing export-related is left outside the menu
        expect(mount.querySelectorAll('[id^="exp-"]:not(#exp-trigger)')).toHaveLength(4);
        cleanup();
    });

    it('every export option produces its file when clicked', async () => {
        const cleanup = await renderWith(fullSession());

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

    it('disables the fNIRS and Events options when the session has no such data, and exports nothing for them', async () => {
        const cleanup = await renderWith(finishedSession());

        expect(mount.querySelector('#exp-json').disabled).toBe(false);
        expect(mount.querySelector('#exp-csv').disabled).toBe(false);
        expect(mount.querySelector('#exp-fnirs').disabled).toBe(true);
        expect(mount.querySelector('#exp-events').disabled).toBe(true);

        mount.querySelector('#exp-fnirs').click();
        mount.querySelector('#exp-events').click();
        expect(downloads).toHaveLength(0);
        cleanup();
    });

    it('the Export button toggles the menu open state (touch and keyboard path alongside CSS hover)', async () => {
        const cleanup = await renderWith(fullSession());
        const menu = mount.querySelector('#export-menu');
        const trigger = mount.querySelector('#exp-trigger');

        expect(menu.classList.contains('is-open')).toBe(false);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');

        trigger.click();
        expect(menu.classList.contains('is-open')).toBe(true);
        expect(trigger.getAttribute('aria-expanded')).toBe('true');

        trigger.click();
        expect(menu.classList.contains('is-open')).toBe(false);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        cleanup();
    });

    it('closes the menu after choosing an option, on Escape and on an outside click', async () => {
        const cleanup = await renderWith(fullSession());
        const menu = mount.querySelector('#export-menu');
        const trigger = mount.querySelector('#exp-trigger');

        trigger.click();
        mount.querySelector('#exp-json').click();
        expect(downloads).toHaveLength(1);
        expect(menu.classList.contains('is-open')).toBe(false);

        trigger.click();
        mount.querySelector('#exp-csv').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(menu.classList.contains('is-open')).toBe(false);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');

        trigger.click();
        expect(menu.classList.contains('is-open')).toBe(true);
        document.body.click();
        expect(menu.classList.contains('is-open')).toBe(false);
        cleanup();
    });

    it('cleanup removes the outside-click listener from the document', async () => {
        const addSpy = vi.spyOn(document, 'addEventListener');
        const removeSpy = vi.spyOn(document, 'removeEventListener');
        const cleanup = await renderWith(fullSession());

        const added = addSpy.mock.calls.find(([type]) => type === 'click');
        expect(added, 'outside-click listener should be registered').toBeTruthy();

        cleanup();
        expect(removeSpy.mock.calls.some(([type, fn]) => type === 'click' && fn === added[1])).toBe(true);
    });
});