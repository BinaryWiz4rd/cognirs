// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CuedTaskSwitchingTask, buildStimulusPool, resolveMapping, summarizeTaskSwitching } from '../../src/tasks/CuedTaskSwitchingTask.js';
import { TASK_REGISTRY } from '../../src/tasks/taskRegistry.js';
import { eventBus, EVENTS } from '../../src/core/EventBus.js';
import { metricMap } from './helpers.js';

describe('Cued Task Switching task (DOM & trial logic)', () => {
    let box;

    beforeEach(() => {
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        box.remove();
    });

    it('Cued Task Switching builds a balanced, correctly keyed trial list', () => {
        const task = new CuedTaskSwitchingTask({ trials: 60, practiceTrials: 0 });
        const trials = task._generateTrials();
        expect(trials).toHaveLength(60);
        expect(trials.filter((t) => t.congruent)).toHaveLength(45);
        expect(trials[0].isSwitch).toBeNull();
        const switches = trials.filter((t) => t.isSwitch === true).length;
        expect(switches).toBe(29);
        const letters = trials.filter((t) => t.rule === 'letter').length;
        expect(Math.abs(letters - (60 - letters))).toBeLessThanOrEqual(2);
        const map = resolveMapping(task.config.mapping);
        trials.forEach((t) => {
            const letter = t.stimulus.match(/[A-Z]/)[0];
            const digit  = parseInt(t.stimulus.match(/\d/)[0], 10);
            const letterKey = ['A', 'E'].includes(letter) ? map.vowel : (map.vowel === 'left' ? 'right' : 'left');
            const numberKey = digit % 2 ? map.odd : (map.odd === 'left' ? 'right' : 'left');
            expect(t.correctKey).toBe(t.rule === 'letter' ? letterKey : numberKey);
            expect(t.congruent).toBe(letterKey === numberKey);
        });
    });

    it('Cued Task Switching stimulus pool matches the 16 article stimuli (8 congruent / 8 incongruent for every mapping)', () => {
        for (let m = 0; m < 4; m++) {
            const pool = buildStimulusPool(resolveMapping(m));
            expect(pool).toHaveLength(16);
            expect(pool.filter((s) => s.congruent)).toHaveLength(8);
        }
        const texts = buildStimulusPool(resolveMapping(0)).map((s) => s.text).sort();
        expect(texts).toEqual(['1A', '1B', '2A', '2B', '3D', '3E', '4D', '4E', 'A1', 'A2', 'B1', 'B2', 'D3', 'D4', 'E3', 'E4'].sort());
        const congruent0 = buildStimulusPool(resolveMapping(0)).filter((s) => s.congruent).map((s) => s.text);
        expect(congruent0).toEqual(expect.arrayContaining(['1A', 'D4']));
        expect(congruent0).not.toContain('2A');
    });

    it('Cued Task Switching renders instructions with the key mapping and a live preview, then cleans up', () => {
        vi.useFakeTimers();
        const task = new CuedTaskSwitchingTask();
        task.mount(box);
        expect(box.textContent).toContain('Cued Task Switching');
        expect(box.textContent).toContain('6 practice trials come first');
        expect(box.textContent).toContain('vowel');
        box.querySelector('#instr-demo-btn').click();
        expect(box.querySelector('#demo-ts-frame')).not.toBeNull();
        expect(box.querySelector('#demo-begin-btn').textContent).toBe('Begin practice');
        expect(box.textContent).toContain('Next: 6 practice trials');
        vi.advanceTimersByTime(2300);
        expect(box.querySelector('#demo-ts-stim').textContent).not.toBe('');
        task.unmount();
        expect(vi.getTimerCount()).toBe(0);
        vi.useRealTimers();
    });

    it('Cued Task Switching shows no key legend during trials; practice is unrecorded and reminds the rules after an error', () => {
        vi.useFakeTimers();
        const events = [];
        const off = eventBus.on(EVENTS.TEST_TRIAL_END, (p) => events.push(p));
        const task = new CuedTaskSwitchingTask({ trials: 4, practiceTrials: 2 });
        task.mount(box);
        task.setup();
        expect(box.querySelector('.ts-keys, .ts-key')).toBeNull();
        expect(box.textContent).toContain('Practice');
        expect(box.querySelector('.progress-bar__fill').style.width).toBe('0%');
        vi.advanceTimersByTime(300 + 500 + 1500 + 10);
        expect(task._phase).toBe('stimulus');
        const wrong = task._current.correctKey === 'left' ? 'ArrowRight' : 'ArrowLeft';
        document.dispatchEvent(new KeyboardEvent('keydown', { code: wrong }));
        expect(box.querySelector('#ts-reminder').textContent).toContain('Remember the rules');
        expect(box.querySelector('#ts-reminder svg')).not.toBeNull();
        expect(task.results).toHaveLength(0);
        expect(events).toHaveLength(0);
        task.unmount();
        off();
        vi.useRealTimers();
    });

    it('Cued Task Switching practice and test have separate progress bars (the test bar restarts from 0)', () => {
        vi.useFakeTimers();
        const task = new CuedTaskSwitchingTask({ trials: 4, practiceTrials: 2 });
        task.mount(box);
        task.setup();
        const width = () => parseFloat(box.querySelector('.progress-bar__fill').style.width);
        expect(width()).toBe(0);
        const answer = () => document.dispatchEvent(new KeyboardEvent('keydown', { code: task._current.correctKey === 'left' ? 'ArrowLeft' : 'ArrowRight' }));
        vi.advanceTimersByTime(2400); answer();
        vi.advanceTimersByTime(700);
        expect(width()).toBeCloseTo(50, 1);
        vi.advanceTimersByTime(2400); answer();
        vi.advanceTimersByTime(700);
        expect(task._phase).toBe('transition');
        expect(width()).toBeCloseTo(100, 1);
        vi.advanceTimersByTime(2500);
        expect(width()).toBe(0);
        expect(box.querySelector('.ts-progress--practice')).toBeNull();
        task.unmount();
        vi.useRealTimers();
    });

    it('Cued Task Switching validates ArrowLeft vs ArrowRight and ignores early presses', () => {
        const task = new CuedTaskSwitchingTask({ trials: 1, practiceTrials: 0 });
        task.mount(box);
        task.setup();
        task._trials[0].correctKey = 'left';
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }));
        expect(task.results).toHaveLength(0);
        task._phase = 'csi';
        task._showStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
        expect(task.results).toHaveLength(1);
        expect(task.results[0].correct).toBe(false);
        expect(task.results[0].key).toBe('right');
        task.unmount();
    });

    it('Cued Task Switching metrics use only clean trials (article exclusion rules)', () => {
        const ts = metricMap(TASK_REGISTRY['task-switching'].buildMetrics([
            { correct: true,  timedOut: false, congruent: true,  isSwitch: false, reactionTime: 600, previousCorrect: null },
            { correct: true,  timedOut: false, congruent: true,  isSwitch: true,  reactionTime: 700, previousCorrect: true },
            { correct: true,  timedOut: false, congruent: false, isSwitch: false, reactionTime: 800, previousCorrect: true },
            { correct: true,  timedOut: false, congruent: false, isSwitch: true,  reactionTime: 900, previousCorrect: true },
            { correct: false, timedOut: true,  congruent: false, isSwitch: true,  reactionTime: null, previousCorrect: true },
        ]));
        expect(ts['Overall accuracy']).toBe('80%');
        expect(ts['Mean RT (congruent)']).toBe('650 ms');
        expect(ts['Mean RT (incongruent)']).toBe('850 ms');
        expect(ts['Task rule congruency effect']).toBe('200 ms');
        expect(ts['Switch cost']).toBe('100 ms');
        expect(ts['Timeouts']).toBe(1);

        const excl = summarizeTaskSwitching([
            { correct: true, congruent: true,  isSwitch: false, reactionTime: 500, previousCorrect: true },
            { correct: true, congruent: false, isSwitch: false, reactionTime: 900, previousCorrect: false },
            { correct: true, congruent: false, isSwitch: false, reactionTime: 150, previousCorrect: true },
        ]);
        expect(excl.cleanTrials).toBe(1);
        expect(excl.trce).toBeNull();
    });
});
