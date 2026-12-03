// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GoNoGoTask } from '../../src/tasks/GoNoGoTask.js';
import { ContinuousPerformanceTask } from '../../src/tasks/ContinuousPerformanceTask.js';
import { NBackTask } from '../../src/tasks/NBackTask.js';
import { eventBus, EVENTS } from '../../src/core/EventBus.js';

function runToCompletion(task, box, { respond } = {}) {
    let ended = null;
    const off = eventBus.on(EVENTS.TEST_ENDED, (payload) => { ended = payload; });
    task.mount(box);
    task.setup();
    for (let i = 0; i < 20000 && !ended; i++) {
        vi.advanceTimersByTime(50);
        if (respond && respond(task)) {
            document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        }
    }
    off();
    return ended;
}

function expectContiguous(results, expectedLength, offset = 0) {
    expect(results).toHaveLength(expectedLength);
    expect(results.map((r) => r.trialIndex)).toEqual(
        Array.from({ length: expectedLength }, (_, i) => i + offset)
    );
}

describe('trial accounting invariants', () => {
    let box;

    beforeEach(() => {
        vi.useFakeTimers();
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        vi.useRealTimers();
        box.remove();
    });

    it('go/no-go records every configured trial when the participant never responds', () => {
        const ended = runToCompletion(new GoNoGoTask({ trials: 20 }), box);
        expectContiguous(ended.results, 20);
    });

    it('go/no-go records every configured trial when the participant responds to every stimulus', () => {
        const task = new GoNoGoTask({ trials: 20 });
        const ended = runToCompletion(task, box, { respond: (t) => t._phase === 'stim' });
        expectContiguous(ended.results, 20);
        expect(ended.results.filter((r) => r.isGo).length).toBe(16);
        expect(ended.results.filter((r) => !r.isGo).length).toBe(4);
    });

    it('cpt records every configured trial', () => {
        const ended = runToCompletion(new ContinuousPerformanceTask({ trials: 20 }), box);
        expectContiguous(ended.results, 20);
    });

    it('n-back records every configured non-prime trial', () => {
        const ended = runToCompletion(new NBackTask({ n: 2, trials: 12 }), box);
        expectContiguous(ended.results, 12, 2);
    });
});

describe('BaseTask response semantics', () => {
    let box;

    beforeEach(() => {
        vi.useFakeTimers();
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        vi.useRealTimers();
        box.remove();
    });

    it('stores null reaction time for omissions and correct rejections', () => {
        const ended = runToCompletion(new GoNoGoTask({ trials: 20 }), box);
        ended.results.forEach((r) => expect(r.reactionTime).toBeNull());
    });

    it('stores null reaction time for unanswered n-back and cpt trials', () => {
        const nback = runToCompletion(new NBackTask({ n: 1, trials: 10 }), box);
        nback.results.forEach((r) => expect(r.reactionTime).toBeNull());
        const cpt = runToCompletion(new ContinuousPerformanceTask({ trials: 10 }), box);
        cpt.results.forEach((r) => expect(r.reactionTime).toBeNull());
    });

    it('keeps a numeric reaction time for answered trials', () => {
        const task = new NBackTask({ n: 1, trials: 10 });
        const ended = runToCompletion(task, box, { respond: (t) => t._phase === 'stim' && !t._responded });
        const answered = ended.results.filter((r) => r.hit || r.falseAlarm);
        expect(answered.length).toBeGreaterThan(0);
        answered.forEach((r) => expect(typeof r.reactionTime).toBe('number'));
    });

    it('ignores auto-repeated keydown events', () => {
        const task = new NBackTask({ n: 1, trials: 4, stimDurationMs: 5000, isiMs: 5000 });
        task.mount(box);
        task._sequence = [
            { letter: 'K', isTarget: false, isPrime: true },
            { letter: 'K', isTarget: true,  isPrime: false },
            { letter: 'B', isTarget: false, isPrime: false },
        ];
        task._trialIndex = 1;
        task._nextStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', repeat: true }));
        expect(task.results).toHaveLength(0);
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results).toHaveLength(1);
        task.unmount();
    });

    it('does not alias the results array in the TEST_ENDED payload', () => {
        const task  = new GoNoGoTask({ trials: 10 });
        const ended = runToCompletion(task, box);
        ended.results.push({ injected: true });
        ended.results[0].tampered = true;
        expect(task.results).toHaveLength(10);
        expect(task.results[0].tampered).toBeUndefined();
    });
});
