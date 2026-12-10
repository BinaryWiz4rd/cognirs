// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHeader } from '../../src/ui/components/Header.js';
import { renderSetupPage } from '../../src/ui/pages/SetupPage.js';
import { stateManager } from '../../src/core/StateManager.js';
import { eventBus, EVENTS } from '../../src/core/EventBus.js';
import { SETUP_BATTERY } from '../../src/tasks/taskRegistry.js';

describe('UI Navigation Guard & Setup Draft Persistence', () => {
    let mount;

    beforeEach(() => {
        mount = document.createElement('div');
        document.body.appendChild(mount);
        sessionStorage.clear();
        stateManager.setState({ currentPage: 'home', fnirsStatus: 'disconnected', fnirsMode: 'cortivision' });
    });

    afterEach(() => {
        mount.remove();
        sessionStorage.clear();
        vi.restoreAllMocks();
    });

    it('prompts for confirmation before navigating away during an active test session', () => {
        renderHeader(mount);
        stateManager.setState({ currentPage: 'test', fnirsStatus: 'recording' });

        const navSpy = vi.fn();
        const unsub = eventBus.on(EVENTS.NAVIGATE, navSpy);

        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
        mount.querySelector('[data-page="home"]').click();
        expect(confirmSpy).toHaveBeenCalledTimes(1);
        expect(navSpy).not.toHaveBeenCalled();

        confirmSpy.mockReturnValueOnce(true);
        mount.querySelector('[data-page="home"]').click();
        expect(navSpy).toHaveBeenCalledWith('home');

        unsub();
    });

    it('preserves participant draft fields and selected tests across SetupPage re-renders', () => {
        const cleanup1 = renderSetupPage(mount);

        const idInput = mount.querySelector('#p-id');
        idInput.value = 'P042';
        idInput.dispatchEvent(new Event('input', { bubbles: true }));

        const firstCheckbox = mount.querySelector('.test-checkbox');
        firstCheckbox.checked = true;
        firstCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

        cleanup1();

        const cleanup2 = renderSetupPage(mount);
        expect(mount.querySelector('#p-id').value).toBe('P042');
        expect(mount.querySelector('.test-checkbox').checked).toBe(true);
        expect(mount.querySelector('#battery-count').textContent).toContain('1 of');

        cleanup2();
    });

    it('shows every battery task as a tile with a preview, size, duration and one-word construct', () => {
        const cleanup = renderSetupPage(mount);

        const tiles = [...mount.querySelectorAll('.setup-tile')];
        expect(tiles).toHaveLength(SETUP_BATTERY.length);

        SETUP_BATTERY.forEach((task) => {
            const tile = tiles.find((t) => t.querySelector('.test-checkbox').value === task.id);
            expect(tile, task.id).toBeTruthy();
            expect(tile.querySelector('.setup-tile__title').textContent).toBe(task.label);
            expect(tile.querySelector('.setup-tile__meta').textContent).toBe(`${task.size} · ${task.duration}`);
            expect(tile.querySelector('.setup-tile__skill').textContent).toBe(task.skill);
            expect(task.skill).toMatch(/^\S+$/);
            expect(tile.querySelector('.setup-tile__preview svg.pv'), task.id).not.toBeNull();
        });

        expect(mount.querySelectorAll('.setup-group')).toHaveLength(3);
        cleanup();
    });
});
