// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { sessionManager } from '../../src/session/SessionManager.js';
import { stateManager } from '../../src/core/StateManager.js';
import { renderSetupPage } from '../../src/ui/pages/SetupPage.js';
import { renderResultsPage } from '../../src/ui/pages/ResultsPage.js';

function makeDummyTask(id = 'stroop') {
    return {
        id,
        name: 'Stroop',
        config: {},
        mount() {},
        unmount() {},
    };
}

describe('persisted session privacy', () => {
    beforeEach(() => {
        if (sessionManager.isActive()) sessionManager.abort();
        sessionStorage.clear();
        document.body.innerHTML = '';
        stateManager.setState({ participant: null, session: null, currentTest: null });
    });

    it('never writes demographics or notes to sessionStorage', () => {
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

        const raw = sessionStorage.getItem('cognirs:last_session');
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

    it('restores a fresh redacted session and flags it as ended on reload', () => {
        sessionStorage.setItem('cognirs:last_session', JSON.stringify({
            id: 's-1',
            participant: { id: 'P042', age: 11, group: 'adhd', notes: 'leftover' },
            endTime: null,
            tests: [],
            events: [],
            fnirs: null,
            persistedAt: Date.now() - 5000,
        }));

        const restored = sessionManager.restoreFromStorage();
        expect(restored.participant).toEqual({ id: 'P042' });
        expect(restored.abortedOnReload).toBe(true);
        expect(typeof restored.endTime).toBe('string');
        expect(sessionStorage.getItem('cognirs:last_session')).not.toContain('leftover');
    });

    it('discards stored sessions older than one hour or without a timestamp', () => {
        sessionStorage.setItem('cognirs:last_session', JSON.stringify({
            id: 'old',
            participant: { id: 'P1' },
            endTime: new Date().toISOString(),
            tests: [],
            persistedAt: Date.now() - (61 * 60 * 1000),
        }));
        expect(sessionManager.restoreFromStorage()).toBeNull();
        expect(sessionStorage.getItem('cognirs:last_session')).toBeNull();

        sessionStorage.setItem('cognirs:last_session', JSON.stringify({
            id: 'legacy',
            participant: { id: 'P2' },
            endTime: new Date().toISOString(),
            tests: [],
        }));
        expect(sessionManager.restoreFromStorage()).toBeNull();
    });

    it('clearStoredData wipes memory and storage but refuses while a session is active', () => {
        const container = document.createElement('div');
        sessionManager.begin({
            participant: { id: 'P-active', age: 10, group: 'control' },
            tests: [makeDummyTask()],
            container,
        });
        expect(sessionManager.clearStoredData()).toBe(false);
        sessionManager.abort();

        sessionStorage.setItem('cognirs:last_session', JSON.stringify({
            id: 'done',
            participant: { id: 'P3' },
            endTime: new Date().toISOString(),
            tests: [],
            persistedAt: Date.now(),
        }));
        sessionManager.restoreFromStorage();
        expect(sessionManager.clearStoredData()).toBe(true);
        expect(sessionStorage.getItem('cognirs:last_session')).toBeNull();
        expect(stateManager.getState().session).toBeNull();
    });

    it('keeps the setup draft in memory only', () => {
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

    it('renders a redacted restored session cleanly and warns before reload when unexported', () => {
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
        renderResultsPage(mount);

        const ev = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);

        sessionStorage.setItem('cognirs:last_session', JSON.stringify({
            id: 'r-1',
            participant: { id: 'P9' },
            participantRedacted: true,
            endTime: new Date().toISOString(),
            tests: [{ testId: 'go-no-go', name: 'Go', results: [] }],
            events: [],
            fnirs: null,
            persistedAt: Date.now(),
        }));
        sessionManager.restoreFromStorage();
        renderResultsPage(mount);
        expect(mount.textContent).toContain('ID: P9');
        expect(mount.textContent).not.toContain('Age:');
        expect(mount.textContent).not.toContain('Unspecified');
    });
});