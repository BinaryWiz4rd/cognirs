// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NBackTask } from '../../src/tasks/NBackTask.js';
import { DigitSpanTask } from '../../src/tasks/DigitSpanTask.js';

describe('Working memory tasks (DOM & trial logic)', () => {
    let box;

    beforeEach(() => {
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        box.remove();
    });

    it('2-Back rejects 2nd consecutive identical letter (1-back lure) and accepts 3rd (2-back target) even in blank ISI', () => {
        const task = new NBackTask({ n: 2, trials: 2, stimDurationMs: 5000, isiMs: 5000 });
        task.mount(box);
        task._sequence = [
            { letter: 'K', isTarget: false, isPrime: true },
            { letter: 'G', isTarget: false, isPrime: true },
            { letter: 'G', isTarget: false, isPrime: false },
            { letter: 'G', isTarget: true,  isPrime: false },
        ];

        task._trialIndex = 2;
        task._nextStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(box.querySelector('#nback-card').classList.contains('nback-card--miss')).toBe(true);
        expect(task.results[0].falseAlarm).toBe(true);

        task._trialIndex = 3;
        task._nextStimulus();
        task._onStimulusHide();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(box.querySelector('#nback-card').classList.contains('nback-card--hit')).toBe(true);
        expect(task.results[1].hit).toBe(true);

        task.unmount();
    });

    it('Digit Span reverses digits in backward mode and steps up after 2 hits', () => {
        const task = new DigitSpanTask({ variant: 'backward', startSpan: 3, maxTrials: 3 });
        task.mount(box);
        for (let t = 0; t < 2; t++) {
            task._sequence = [1, 5, 9];
            task._phase = 'presentation';
            task._startResponsePhase();
            ['9', '5', '1'].forEach((k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k })));
            document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
        }
        expect(task.results.every((r) => r.correct)).toBe(true);
        expect(task._span).toBe(4);
        task.unmount();
    });
});
