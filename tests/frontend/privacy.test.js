// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';

const KEY = 'cognirs:last_session';

function makeDummyTask(id = 'stroop') {
    return {
        id,
        name: 'Stroop',
        config: {},
        mount() {},
        unmount() {},
    };
}

async function freshModules() {
    vi.resetModules();
    const { sessionManager } = await import('../../src/session/SessionManager.js');
    const { stateManager }   = await import('../../src/core/StateManager.js');
    return { sessionManager, stateManager };
}

describe('persisted session privacy', () => {
    beforeEach(() => {
        sessionStorage.clear();
        document.body.innerHTML = '';
    });

    it('never writes demographics or notes to sessionStorage', async () => {
        const { sessionManager } = await freshModules();
        const container = document.createElement('div');
        sessionManager.begin({
            participant: {
                id: 'P042',
                age: 11,
                group: 'adhd',
                sex: 'F',
                notes: 'methylphenidate 20mg at 08:00',
            },
            tests: [makeDummyTask()],
            container,
        });

        const raw = sessionStorage.getItem(KEY);
        expect(raw).toBeTruthy();
        expect(raw).not.toContain('methylphenidate');
        expect(raw).not.toContain('"age"');
        expect(raw).not.toContain('"sex"');
        expect(raw).not.toContain('"group"');
        expect(raw).not.toContain('"notes"');

        const parsed = JSON.parse(raw);
        expect(parsed.participant).toEqual({ id: 'P042' });
        expect(parsed.participantRedacted).toBe(true);
        expect(typeof parsed.persistedAt).toBe('number');

        sessionManager.abort();
    });

    it('restores a fresh redacted session and flags it as ended on reload', async () => {
        sessionStorage.setItem(KEY, JSON.stringify({
            id: 's-1',
            participant: { id: 'P042', age: 11, group: 'adhd', notes: 'leftover' },
            endTime: null,
            tests: [],
            events: [],
            fnirs: null,
            persistedAt: Date.now() - 5000,
        }));

        const { sessionManager } = await freshModules();
        const restored = sessionManager.getSession();
        expect(restored.participant).toEqual({ id: 'P042' });
        expect(restored.abortedOnReload).toBe(true);
        expect(typeof restored.endTime).toBe('string');
        expect(sessionStorage.getItem(KEY)).not.toContain('leftover');
    });

    it('discards stored sessions older than one hour or without a timestamp', async () => {
        sessionStorage.setItem(KEY, JSON.stringify({
            id: 'old',
            participant: { id: 'P1' },
            endTime: new Date().toISOString(),
            tests: [],
            persistedAt: Date.now() - (61 * 60 * 1000),
        }));
        let modules = await freshModules();
        expect(modules.sessionManager.getSession()).toBeNull();
        expect(sessionStorage.getItem(KEY)).toBeNull();

        sessionStorage.setItem(KEY, JSON.stringify({
            id: 'legacy',
            participant: { id: 'P2' },
            endTime: new Date().toISOString(),
            tests: [],
        }));
        modules = await freshModules();
        expect(modules.sessionManager.getSession()).toBeNull();
    });

    it('clearStoredData wipes memory and storage but refuses while a session is active', async () => {
        let modules = await freshModules();
        const container = document.createElement('div');
        modules.sessionManager.begin({
            participant: { id: 'P-active', age: 10, group: 'control' },
            tests: [makeDummyTask()],
            container,
        });
        expect(modules.sessionManager.clearStoredData()).toBe(false);
        modules.sessionManager.abort();

        sessionStorage.setItem(KEY, JSON.stringify({
            id: 'done',
            participant: { id: 'P3' },
            endTime: new Date().toISOString(),
            tests: [],
            persistedAt: Date.now(),
        }));
        modules = await freshModules();
        expect(modules.sessionManager.getSession()).not.toBeNull();
        expect(modules.sessionManager.clearStoredData()).toBe(true);
        expect(sessionStorage.getItem(KEY)).toBeNull();
        expect(modules.stateManager.getState().session).toBeNull();
    });

    it('no longer exposes an unused restoreFromStorage method', async () => {
        const { sessionManager } = await freshModules();
        expect(sessionManager.restoreFromStorage).toBeUndefined();
    });

    it('keeps the setup draft in memory only', async () => {
        vi.resetModules();
        const { renderSetupPage } = await import('../../src/ui/pages/SetupPage.js');
        const mount = document.createElement('div');
        document.body.appendChild(mount);
        const cleanup = renderSetupPage(mount);
        const id = mount.querySelector('#p-id');
        id.value = 'P77';
        mount.querySelector('#p-notes').value = 'confidential';
        id.dispatchEvent(new Event('input', { bubbles: true }));
        expect(JSON.stringify({ ...sessionStorage })).not.toContain('P77');
        expect(JSON.stringify({ ...sessionStorage })).not.toContain('confidential');
        cleanup();
    });

    it('warns before reload while demographics are unexported, and renders a restored redacted session cleanly', async () => {
        vi.resetModules();
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { renderResultsPage } = await import('../../src/ui/pages/ResultsPage.js');

        stateManager.setState({
            session: {
                id: 'fresh-1',
                participant: { id: 'P9', age: 12, group: 'control' },
                endTime: new Date().toISOString(),
                tests: [{ testId: 'go-no-go', name: 'Go', results: [] }],
                events: [],
                fnirs: null,
            },
        });
        const mount = document.createElement('div');
        document.body.appendChild(mount);
        const cleanup = renderResultsPage(mount);

        const ev = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);
        cleanup();

        sessionStorage.setItem(KEY, JSON.stringify({
            id: 'r-1',
            participant: { id: 'P9' },
            participantRedacted: true,
            endTime: new Date().toISOString(),
            tests: [{ testId: 'go-no-go', name: 'Go', results: [] }],
            events: [],
            fnirs: null,
            persistedAt: Date.now(),
        }));
        const modules = await freshModules();
        const { renderResultsPage: renderRestored } = await import('../../src/ui/pages/ResultsPage.js');
        const restoredMount = document.createElement('div');
        document.body.appendChild(restoredMount);
        const restoredCleanup = renderRestored(restoredMount);
        expect(modules.stateManager.getState().session.participantRedacted).toBe(true);
        expect(restoredMount.textContent).toContain('ID: P9');
        expect(restoredMount.textContent).not.toContain('Age:');
        expect(restoredMount.textContent).not.toContain('Unspecified');

        const restoredEvent = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(restoredEvent);
        expect(restoredEvent.defaultPrevented).toBe(false);
        restoredCleanup();
    });
});
