// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { eventBus } from '../../src/core/EventBus.js';
import { stateManager } from '../../src/core/StateManager.js';
import { createLogger } from '../../src/core/Logger.js';
import { initToasts, toast } from '../../src/ui/components/Toast.js';

describe('EventBus', () => {
    it('removes a once() listener when off() is called with the original callback', () => {
        const cb = vi.fn();
        eventBus.once('t:once', cb);
        eventBus.off('t:once', cb);
        eventBus.emit('t:once', 1);
        expect(cb).not.toHaveBeenCalled();
        expect(eventBus.listenerCount('t:once')).toBe(0);
    });

    it('does not call a listener that was removed during the same emit', () => {
        const second = vi.fn();
        let off2;
        eventBus.on('t:mid', () => off2());
        off2 = eventBus.on('t:mid', second);
        eventBus.emit('t:mid');
        expect(second).not.toHaveBeenCalled();
    });
});

describe('StateManager', () => {
    it('skips notification for a no-op patch and supports unsubscribe()', () => {
        stateManager.reset();
        const cb = vi.fn();
        stateManager.subscribe(cb);
        stateManager.setState({ currentPage: 'home' });
        expect(cb).not.toHaveBeenCalled();
        stateManager.setState({ currentPage: 'setup' });
        expect(cb).toHaveBeenCalledTimes(1);
        expect(stateManager.unsubscribe(cb)).toBe(true);
        stateManager.setState({ currentPage: 'home' });
        expect(cb).toHaveBeenCalledTimes(1);
    });
});

describe('Logger', () => {
    it('keeps a bounded number of entries', () => {
        const log = createLogger('cap');
        for (let i = 0; i < 1200; i++) log.debug('x', { i });
        expect(log.getEntries().length).toBeLessThanOrEqual(500);
    });
});

describe('Toast', () => {
    it('does not duplicate listeners when initialised twice', () => {
        const mount = document.createElement('div');
        document.body.appendChild(mount);
        const before = eventBus.listenerCount('ui:toast');
        initToasts(mount);
        initToasts(mount);
        expect(eventBus.listenerCount('ui:toast')).toBe(before + 1);
        toast('hello');
        expect(mount.querySelectorAll('.toast').length).toBe(1);
    });
});
