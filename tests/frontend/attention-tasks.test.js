// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { StroopTask } from '../../src/tasks/StroopTask.js';
import { GoNoGoTask } from '../../src/tasks/GoNoGoTask.js';
import { ContinuousPerformanceTask } from '../../src/tasks/ContinuousPerformanceTask.js';

describe('Attention & inhibition tasks (DOM & trial logic)', () => {
    let box;

    beforeEach(() => {
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        box.remove();
    });

    it('Stroop scores ink color and ignores duplicate clicks', () => {
        const task = new StroopTask({ trials: 2, displayMs: 5000, itiMs: 5000 });
        task.mount(box);
        task.setup();
        const trial = task._trials[0];
        const btns = [...box.querySelectorAll('.stroop-choice-btn')];
        btns.find((b) => b.dataset.color === trial.inkColor.name).click();
        btns.find((b) => b.dataset.color !== trial.inkColor.name).click();
        expect(task.results).toHaveLength(1);
        expect(task.results[0].correct).toBe(true);
        task.unmount();
    });

    it('Go / No-Go records Go hit and No-Go commission error', () => {
        const task = new GoNoGoTask({ trials: 2, stimMs: 5000, responseMs: 5000 });
        task.mount(box);
        task._sequence = [{ isGo: true }, { isGo: false }];

        task._phase = 'iti';
        task._showStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[0]).toMatchObject({ correct: true, commission: false });

        task._trialIndex = 1;
        task._responded = false;
        task._phase = 'iti';
        task._showStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[1]).toMatchObject({ correct: false, commission: true });

        task.unmount();
    });

    it('CPT-AX never generates accidental A->X lure pairs and scores target hits', () => {
        const task = new ContinuousPerformanceTask({ trials: 100, stimMs: 5000, isiMs: 5000 });
        const seq = task._generateSequence();
        for (let i = 1; i < seq.length; i++) {
            if (seq[i - 1].letter === 'A' && seq[i].letter === 'X') {
                expect(seq[i].isTarget).toBe(true);
            }
        }
        task.mount(box);
        task._sequence = [{ letter: 'A', isTarget: false }, { letter: 'X', isTarget: true }];
        task._trialIndex = 1;
        task._nextStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[0]).toMatchObject({ hit: true, correct: true });
        task.unmount();
    });
});
